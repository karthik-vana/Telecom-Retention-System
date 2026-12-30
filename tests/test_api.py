import csv
import json
import math
import os
import subprocess
import sys
from io import StringIO
from pathlib import Path

import pytest

import app
from retention.batch import LIMIT
from retention.metrics import distribution, drift, metrics
from retention.schema import ADDONS, CHOICES, FIELDS, HEADERS, validate
from retention.scoring import load_release, predict

EXAMPLE = {
    "customerID": "CUST-001-2025",
    "Partner": "Yes",
    "Dependents": "No",
    "PhoneService": "Yes",
    "MultipleLines": "No",
    "InternetService": "Fiber optic",
    "OnlineSecurity": "No",
    "OnlineBackup": "Yes",
    "DeviceProtection": "No",
    "TechSupport": "No",
    "StreamingTV": "No",
    "StreamingMovies": "No",
    "Contract": "Month-to-month",
    "PaperlessBilling": "Yes",
    "PaymentMethod": "Electronic check",
    "tenure": "24",
    "MonthlyCharges": "65.50",
    "TotalCharges": "1570.00",
}


@pytest.fixture
def client():
    return app.create_app().test_client()


def make_csv(n=1, changes=None):
    out = StringIO()
    w = csv.DictWriter(out, fieldnames=HEADERS)
    w.writeheader()
    for i in range(n):
        w.writerow({**EXAMPLE, "customerID": f"A-{i}", **(changes or {}).get(i, {})})
    return out.getvalue()


def upload(c, data, mode="batch"):
    return c.post("/api/" + mode, data=data, content_type="text/csv")


@pytest.mark.parametrize("key", FIELDS)
def test_required(client, key):
    r = EXAMPLE.copy()
    del r[key]
    response = client.post("/api/predict", json=r)
    assert response.status_code == 422 and key in response.json["error"]["fields"]


@pytest.mark.parametrize(
    "patch",
    [
        {"tenure": -1},
        {"tenure": 73},
        {"tenure": 1.5},
        {"tenure": True},
        {"tenure": []},
        {"tenure": 0},
        {"TotalCharges": -10},
        {"TotalCharges": "100.005"},
        {"TotalCharges": "NaN"},
        {"TotalCharges": None},
        {"MonthlyCharges": 1e120},
        {"MonthlyCharges": "bad"},
        {"MonthlyCharges": 0},
        {"MonthlyCharges": False},
        {"customerID": "=1"},
        {"customerID": "<b>alias</b>"},
        {"customerID": "a" * 41},
        {"PhoneService": "No"},
        {"InternetService": "No"},
        {"OnlineSecurity": "No internet service"},
        {"PaymentMethod": "Card"},
        {"extra": "test"},
        {"gender": {}},
        {"Contract": ["One year"]},
        {"PaperlessBilling": 1},
    ],
)
def test_invalid(client, patch):
    r = client.post("/api/predict", json={**EXAMPLE, **patch})
    assert r.status_code == 422 and not r.json["ok"] and "probability" not in r.json


def test_boundary_and_categories(client):
    row = {
        **EXAMPLE,
        "InternetService": "No",
        "PhoneService": "No",
        "MultipleLines": "No phone service",
        **dict.fromkeys(ADDONS, "No internet service"),
        "MonthlyCharges": 18.25,
        "tenure": 0,
        "TotalCharges": 0,
    }
    assert client.post("/api/predict", json=row).status_code == 200
    assert (
        client.post(
            "/api/predict",
            json={
                **EXAMPLE,
                "MonthlyCharges": 118.75,
                "TotalCharges": 8684.8,
                "tenure": 72,
            },
        ).status_code
        == 200
    )
    for k, opts in CHOICES.items():
        for v in opts:
            if (
                v.startswith("No ")
                or k in ["PhoneService", "InternetService"]
                and v == "No"
            ):
                continue
            assert (
                client.post("/api/predict", json={**EXAMPLE, k: v}).status_code == 200
            )


def test_invariance(client):
    score = client.post("/api/predict", json=EXAMPLE).json
    assert score["probability"] == pytest.approx(0.43012478720401576, abs=1e-10)
    for i in (0, 1):
        for gender in ("Male", "Female"):
            data = {
                **EXAMPLE,
                "customerID": f"TEST-{i}",
                "gender": gender,
                "SeniorCitizen": i,
            }
            assert client.post("/api/predict", json=data).json == score
    assert {"gender", "customerID", "SeniorCitizen"}.isdisjoint(
        load_release()["model"]["columns"]
    )
    assert (
        client.post("/api/predict", json={k: EXAMPLE[k] for k in FIELDS}).json == score
    )


def test_restarts():
    code = "from app import app;from tests.test_api import EXAMPLE;print(app.test_client().post('/api/predict', json=EXAMPLE).data)"
    results = [
        subprocess.check_output(
            [sys.executable, "-c", code], env=dict(os.environ, PYTHONHASHSEED=seed)
        )
        for seed in ("0", "1", "2")
    ]
    assert len(set(results)) == 1


def test_version_and_results(client):
    meta = client.get("/api/model").json
    trials = json.loads(Path("retention/validation.json").read_text())
    assert len(meta["leaders"]) == 5 and len(trials) == 30
    assert meta["best"] == max(trials, key=lambda r: (r["mean_ap"], r["mean_auc"]))
    test = meta["test"]
    assert test["n"] + meta["development"] == 7043
    assert test["accuracy"] == (test["tp"] + test["tn"]) / test["n"]
    assert test["max_probability_error"] < 1e-12 and test["max_shap_error"] < 1e-10
    assert meta["version"] == client.get("/health").json["version"]


def test_shap_and_parity(client):
    release = load_release()
    rows = client.get("/api/sample").json["rows"]
    assert len(rows) == 180
    for r in rows:
        a = predict(release, validate(r["input"]))
        assert a["probability"] == r["probability"]
        why = a["shap"]
        assert set(why["effects"]) == set(FIELDS)
        logit = why["base_log_odds"] + sum(why["effects"].values())
        assert abs(1 / (1 + math.exp(-logit)) - a["probability"]) < 1e-12
        assert a["review"] == (r["risk"] != "Low")
    data = upload(client, make_csv(LIMIT)).json
    assert len(data["rows"]) == LIMIT and data["psi"]
    single = client.post("/api/predict", json=EXAMPLE).json
    assert all(r["probability"] == single["probability"] for r in data["rows"])


def test_errors_preview_and_batch(client):
    bad = make_csv(
        5, {1: {"tenure": -3}, 2: {"customerID": "A-0"}, 3: {"customerID": "@formula"}}
    )
    preview = upload(client, bad, "preview").json
    assert preview["valid"] == 2 and [e["row"] for e in preview["errors"]] == [3, 4, 5]
    result = upload(client, bad)
    assert result.status_code == 422 and "rows" not in result.json
    good = make_csv(10)
    assert len(upload(client, good, "preview").json["preview"]) == 5
    assert client.get("/api/template.csv").text.strip() == good.splitlines()[0]
    assert upload(client, "\ufeff" + good).status_code == 200
    assert upload(client, make_csv(LIMIT + 1)).status_code == 422


@pytest.mark.parametrize(
    "file",
    [
        b"\xff",
        b"\0",
        "",
        "a,b,c\n",
        make_csv().splitlines()[0],
        make_csv().replace("Contract", "tenure"),
        make_csv().replace("Yes", '"oops', 1),
        make_csv().replace("No,", "No,extra,", 1),
    ],
)
def test_bad_csv(client, file):
    assert upload(client, file).status_code == 422


def test_labels(client):
    version = load_release()["version"]
    lines = f"customerID,version,probability,actual\na,{version},0.45,1\nb,{version},0.8,0\nc,{version},0.1,0\n"
    r = upload(client, lines, "outcomes").json["metrics"]
    assert (
        r["tp"] == 1
        and r["fp"] == 1
        and r["tn"] == 1
        and r["f1"] == pytest.approx(2 / 3)
    )
    for content in [
        lines.replace(".45", "XYZ"),
        lines.replace(version, "old"),
        lines.replace(",1\n", ",\n"),
        lines.replace("c,", "b,"),
    ]:
        assert upload(client, content, "outcomes").status_code == 422
    assert metrics([0], [0.01], 0.3)["recall"] is None


def test_drift():
    rows = [dict(validate(EXAMPLE), probability=0.43)] * 100
    ref = distribution(rows)
    assert drift(ref, rows[:99]) is None
    assert not any(drift(ref, rows).values())
    assert drift(ref, [dict(r, Contract="One year") for r in rows])["Contract"] > 0.2


def test_transport(client, caplog):
    for path in (
        "/",
        "/overview",
        "/customers",
        "/import",
        "/results",
        "/monitor",
        "/about",
        "/predict",
        "/assets/app.css",
        "/assets/main.js",
    ):
        assert client.get(path).status_code == 200
    for path in ("/debug", "/no-route", "/retention/release.json"):
        assert client.get(path).status_code == 404
    assert client.get("/api/predict").status_code == 405
    assert upload(client, b"x" * (app.MAX_BYTES + 1)).status_code == 413
    assert client.post("/api/predict", data="{}").status_code == 415
    assert (
        client.post(
            "/api/predict", json=EXAMPLE, headers={"Sec-Fetch-Site": "cross-site"}
        ).status_code
        == 403
    )
    for body in ("{", '{"tenure":2,"tenure":3}'):
        assert (
            client.post(
                "/api/predict", data=body, content_type="application/json"
            ).status_code
            == 400
        )
    r = client.post("/api/predict", json=EXAMPLE)
    assert "frame-ancestors 'none'" in r.headers["Content-Security-Policy"]
    assert r.headers["Cache-Control"] == "no-store" and "Set-Cookie" not in r.headers
    assert (
        EXAMPLE["customerID"] not in caplog.text and EXAMPLE["customerID"] not in r.text
    )


def test_throttle():
    lim = app.Limiter()
    assert lim.allow("a", 1) and not lim.allow("a", 1) and lim.allow("b", 1)


def test_unavailable(monkeypatch):
    def failed():
        raise ValueError("private reason")

    monkeypatch.setattr(app, "load_release", failed)
    c = app.create_app().test_client()
    for r in (c.get("/health"), c.post("/api/predict", json=EXAMPLE)):
        assert r.status_code == 503 and "private" not in r.text
