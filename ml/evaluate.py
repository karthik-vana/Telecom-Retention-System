"""Freeze a transparent release, check serving parity, then evaluate the sealed split."""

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

from .train import SEED, SHA, URL, create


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


def publish(plan, rows, records, X, y, dev, test, out):
    if plan["best"]["family"] != "Logistic regression":
        raise ValueError(
            "A different winner requires a reviewed exporter and SHAP parity checks."
        )
    fit = create(plan["best"]["family"], plan["best"]["parameters"]).fit(X[dev], y[dev])
    slope, offset = plan["calibration"]
    weights = fit.coef_[0] * slope
    intercept = float(fit.intercept_[0] * slope + offset)
    t = plan["threshold"]
    model = {
        "columns": COLUMNS,
        "weights": weights.tolist(),
        "intercept": intercept,
        "means": X[dev].mean(axis=0).tolist(),
        "threshold": t,
        "schema": 1,
    }
    version = fingerprint(model)
    # SHAP's background includes every development example, with no subsampling.
    masker = shap.maskers.Independent(X[dev], max_samples=len(dev))
    ref = shap.LinearExplainer((weights, intercept), masker)(X[test])
    group_phi = np.array(
        [ref.values[:, np.array(COLUMNS) == k].sum(axis=1) for k in FIELDS]
    ).T
    actual = [explain(model, rows[i]) for i in test]
    effects = np.array([list(a["effects"].values()) for a in actual])
    np.testing.assert_allclose(group_phi, effects, atol=1e-10)
    np.testing.assert_allclose(
        ref.base_values, [a["base_log_odds"] for a in actual], atol=1e-10
    )
    expected = expit(slope * fit.decision_function(X[test]) + offset)
    p = np.array([score(model, rows[i]) for i in test])
    np.testing.assert_allclose(p, expected, atol=1e-12, rtol=0)
    np.testing.assert_allclose(
        expit(ref.base_values + effects.sum(axis=1)), p, atol=1e-10
    )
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
    out = Path(out)
    out.mkdir(exist_ok=True, parents=True)

    def save(name, data):
        (out / name).write_text(json.dumps(data, indent=2, allow_nan=False) + "\n")

    save("release.json", state)
    save("validation.json", plan["cv"])
    # De-identified development subset, never labeled as live business traffic.
    demo = np.random.default_rng(SEED).choice(dev, 180, replace=False)
    save("sample.json", [[rows[i][f] for f in FIELDS] for i in demo])
    print(version, result, fairness)
