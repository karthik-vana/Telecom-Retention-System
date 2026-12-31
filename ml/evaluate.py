"""Freeze a transparent release, check serving parity, then evaluate the sealed split."""

import gzip
import json
from pathlib import Path

import numpy as np
import shap
from scipy.special import expit
from sklearn.metrics import (
    auc,
    average_precision_score,
    log_loss,
    precision_recall_curve,
    roc_auc_score,
)

from retention.metrics import distribution, metrics
from retention.schema import COLUMNS, FIELDS
from retention.scoring import explain, fingerprint, score
from retention.trees import paths

from .export import SLUGS, convert
from .train import SEED, SHA, URL, create, raw


def reliability(y, p):
    bins = []
    for i in range(10):
        idx = np.minimum((p * 10).astype(int), 9) == i
        if idx.any():
            bins.append(
                {
                    "decile": i,
                    "n": int(idx.sum()),
                    "predicted": float(p[idx].mean()),
                    "observed": float(y[idx].mean()),
                }
            )
    ece = sum(b["n"] * abs(b["observed"] - b["predicted"]) for b in bins) / len(y)
    return bins, ece


def evaluate(plan, rows, records, X, y, dev, test):
    family = plan["best"]["family"]
    fit = create(family, plan["best"]["parameters"]).fit(X[dev], y[dev])
    slope, offset = plan["calibration"]
    t = plan["threshold"]
    model = convert(plan, fit, X[dev])
    version = fingerprint(model)
    if "trees" in model:
        model["_leaves"] = paths(model)
        ref = shap.TreeExplainer(fit)(X[test], check_additivity=False)
        values, base = ref.values, ref.base_values
        if values.ndim == 3:
            values, base = values[:, :, 1], base[:, 1]
        values = values * slope
        base = base * slope + offset
    else:
        masker = shap.maskers.Independent(X[dev], max_samples=len(dev))
        ref = shap.LinearExplainer(
            (np.array(model["weights"]), model["intercept"]), masker
        )(X[test])
        values, base = ref.values, ref.base_values
    # XGBoost accumulates float32 leaf margins. The portable scorer sums in float64.
    tolerance = 3e-6 if family == "XGBoost" else 1e-10
    expected = expit(slope * raw(fit, X[test]).astype(float) + offset)
    p = np.array([score(model, rows[i]) for i in test])
    np.testing.assert_allclose(p, expected, atol=tolerance, rtol=0)
    np.testing.assert_array_equal(p >= t, expected >= t)
    np.testing.assert_array_equal(p >= 0.60, expected >= 0.60)
    print("Verified scores", family, version, flush=True)
    group_phi = np.array(
        [values[:, np.array(COLUMNS) == k].sum(axis=1) for k in FIELDS]
    ).T
    actual = [explain(model, rows[i]) for i in test]
    effects = np.array([list(a["effects"].values()) for a in actual])
    np.testing.assert_allclose(group_phi, effects, atol=tolerance, rtol=0)
    np.testing.assert_allclose(
        base, [r["base_log_odds"] for r in actual], atol=tolerance, rtol=0
    )
    np.testing.assert_allclose(
        expit([r["base_log_odds"] + sum(r["effects"].values()) for r in actual]),
        p,
        atol=1e-10,
        rtol=0,
    )
    model.pop("_leaves", None)
    actual_y = y[test]
    precision, recall, _ = precision_recall_curve(actual_y, p)
    bins, ece = reliability(actual_y, p)
    result = metrics(actual_y.tolist(), p.tolist(), t)
    result.update(
        roc_auc=roc_auc_score(actual_y, p),
        average_precision=average_precision_score(actual_y, p),
        pr_auc=auc(recall, precision),
        log_loss=log_loss(actual_y, p),
        ece=ece,
        bins=bins,
        max_probability_error=float(abs(p - expected).max()),
        max_shap_error=float(abs(group_phi - effects).max()),
    )
    fairness = {}
    for group in ["gender", "SeniorCitizen"]:
        values = np.array([records[i][group] for i in test])
        for v in np.unique(values):
            idx = values == v
            fairness[group + "=" + v] = metrics(
                actual_y[idx].tolist(), p[idx].tolist(), t
            )
    ref_rows = [{**rows[i], "probability": score(model, rows[i])} for i in dev]
    state = dict(
        version=version,
        model=model,
        test=result,
        fairness=fairness,
        half_threshold=metrics(actual_y.tolist(), p.tolist(), 0.5),
        majority_accuracy=1 - result["prevalence"],
        reference=distribution(ref_rows),
        development=len(dev),
        source=URL,
        checksum=SHA,
        seed=SEED,
        **{k: v for k, v in plan.items() if k not in ("cv", "threshold")},
    )
    print(
        "Verified SHAP",
        family,
        result["accuracy"],
        result["max_shap_error"],
        flush=True,
    )
    return state


def publish(tuning, rows, records, X, y, dev, test, out):
    out = Path(out)
    out.mkdir(exist_ok=True, parents=True)

    def save(name, data):
        (out / name).write_text(json.dumps(data, indent=2, allow_nan=False) + "\n")

    for plan in tuning["plans"]:
        state = evaluate(plan, rows, records, X, y, dev, test)
        slug = SLUGS[plan["best"]["family"]]
        if slug == "lr":
            save("release.json", state)
        else:
            payload = json.dumps(state, separators=(",", ":"), allow_nan=False).encode(
                "utf8"
            )
            (out / f"{slug}.json.gz").write_bytes(gzip.compress(payload, mtime=0))
    save("validation.json", tuning["cv"])
    # De-identified development subset, never labeled as live business traffic.
    demo = np.random.default_rng(SEED).choice(dev, 180, replace=False)
    save("sample.json", [[rows[i][f] for f in FIELDS] for i in demo])
