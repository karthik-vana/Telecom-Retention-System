"""Run as python -m ml.train. Freeze model and threshold before evaluation."""

import os

for env in (
    "OPENBLAS_NUM_THREADS",
    "OMP_NUM_THREADS",
    "MKL_NUM_THREADS",
    "NUMEXPR_NUM_THREADS",
):
    os.environ[env] = "1"
import argparse
import csv
import hashlib
import io
import json
import urllib.request
from pathlib import Path

import numpy as np
from catboost import CatBoostClassifier
from lightgbm import LGBMClassifier
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score
from sklearn.model_selection import StratifiedGroupKFold
from xgboost import XGBClassifier

from retention.schema import FIELDS, encode, validate

REV = "d5371f5d83a446ad5673cbcca3b814b926491f8a"
URL = f"https://raw.githubusercontent.com/IBM-Labs/telco-customer-churn-on-icp4d/{REV}/data/Telco-Customer-Churn.csv"
SHA = "16320c9c1ec72448db59aa0a26a0b95401046bef5d02fd3aeb906448e3055e91"
SEED = 42
COST = {"false_positive": 1, "false_negative": 2.5}


def load(path):
    content = (
        Path(path).read_bytes()
        if path
        else urllib.request.urlopen(URL, timeout=40).read()
    )
    if hashlib.sha256(content).hexdigest() != SHA:
        raise ValueError("Dataset checksum mismatch")
    records = list(csv.DictReader(io.StringIO(content.decode("utf8"))))
    assert len({r["customerID"] for r in records}) == len(records) == 7043
    rows = []
    for r in records:
        row = {f: r[f] for f in FIELDS}
        if not row["TotalCharges"].strip() and row["tenure"] == "0":
            row["TotalCharges"] = "0"
        rows.append(validate(row))
    X = np.array([encode(r) for r in rows])
    y = np.array([int(r["Churn"] == "Yes") for r in records])
    groups = np.unique(X, axis=0, return_inverse=True)[1].ravel()
    return rows, records, X, y, groups


def split(X, y, groups):
    cv = StratifiedGroupKFold(5, shuffle=True, random_state=SEED)
    development, test = next(cv.split(X, y, groups))
    assert not set(groups[development]) & set(groups[test])
    return development, test


def candidates():
    for weighted in (False, True):
        cw = "balanced" if weighted else None
        for c in (0.05, 0.5, 5.0):
            yield "Logistic regression", {"C": c, "class_weight": cw}
        for depth, leaf in [(8, 12), (14, 4), (None, 2)]:
            yield (
                "Random forest",
                {
                    "n_estimators": 180,
                    "max_depth": depth,
                    "min_samples_leaf": leaf,
                    "class_weight": cw,
                },
            )
        for depth, n in [(3, 100), (4, 140), (6, 100)]:
            yield (
                "XGBoost",
                {
                    "n_estimators": n,
                    "max_depth": depth,
                    "learning_rate": 0.06,
                    "scale_pos_weight": 2.5 if weighted else 1,
                },
            )
            yield (
                "LightGBM",
                {
                    "n_estimators": n,
                    "num_leaves": 2**depth - 1,
                    "learning_rate": 0.05,
                    "class_weight": cw,
                },
            )
            yield (
                "CatBoost",
                {
                    "iterations": n,
                    "depth": depth,
                    "learning_rate": 0.07,
                    "auto_class_weights": "Balanced" if weighted else "None",
                },
            )


def create(name, params):
    return {
        "Logistic regression": lambda: LogisticRegression(
            max_iter=1500, random_state=SEED, **params
        ),
        "Random forest": lambda: RandomForestClassifier(
            n_jobs=1, random_state=SEED, **params
        ),
        "XGBoost": lambda: XGBClassifier(
            n_jobs=1, random_state=SEED, tree_method="hist", **params
        ),
        "LightGBM": lambda: LGBMClassifier(
            n_jobs=1,
            random_state=SEED,
            verbosity=-1,
            deterministic=True,
            force_col_wise=True,
            **params,
        ),
        "CatBoost": lambda: CatBoostClassifier(
            random_seed=SEED,
            thread_count=1,
            verbose=False,
            allow_writing_files=False,
            **params,
        ),
    }[name]()


def raw(model, X):
    if isinstance(model, LGBMClassifier):
        return model.booster_.predict(X, raw_score=True, num_threads=1)
    if isinstance(model, XGBClassifier):
        return model.predict(X, output_margin=True)
    if isinstance(model, CatBoostClassifier):
        return model.predict(X, prediction_type="RawFormulaVal", thread_count=1)
    if isinstance(model, RandomForestClassifier):
        return model.predict_proba(X)[:, 1]
    return model.decision_function(X)


def tune(X, y, groups):
    folds = list(
        StratifiedGroupKFold(5, shuffle=True, random_state=SEED + 1).split(X, y, groups)
    )
    results = []
    families = {}
    for name, params in candidates():
        scores = np.empty(len(y))
        ap = []
        auc = []
        for tr, va in folds:
            assert not set(groups[tr]) & set(groups[va])
            model = create(name, params).fit(X[tr], y[tr])
            scores[va] = raw(model, X[va])
            ap.append(average_precision_score(y[va], scores[va]))
            auc.append(roc_auc_score(y[va], scores[va]))
        row = {
            "family": name,
            "parameters": params,
            "mean_ap": np.mean(ap),
            "std_ap": np.std(ap),
            "mean_auc": np.mean(auc),
            "fold_ap": ap,
        }
        results.append(row)
        print(len(results), name, row["mean_ap"], flush=True)
        previous = families.get(name)
        if previous is None or (row["mean_ap"], row["mean_auc"]) > (
            previous[0]["mean_ap"],
            previous[0]["mean_auc"],
        ):
            families[name] = (row, scores)
    plans = [calibrate(row, scores, y) for row, scores in families.values()]
    plans.sort(
        key=lambda p: (p["best"]["mean_ap"], p["best"]["mean_auc"]), reverse=True
    )
    return {"plans": plans, "cv": results}


def calibrate(best, winner, y):
    # Fit Platt calibration on out-of-fold scores. Test features and labels stay out.
    platt = LogisticRegression(C=1e4).fit(winner[:, None], y)
    p = platt.predict_proba(winner[:, None])[:, 1]

    def loss(t):
        return ((p >= t) & (y == 0)).sum() * COST["false_positive"] + (
            (p < t) & (y == 1)
        ).sum() * COST["false_negative"]

    thresholds = np.arange(5, 96) / 100
    threshold = float(min(thresholds, key=loss))
    plan = {
        "best": best,
        "cost": COST,
        "threshold": threshold,
        "calibration": [platt.coef_[0, 0], platt.intercept_[0]],
        "oof_brier": brier_score_loss(y, p),
        "oof_cost": float(loss(threshold)),
        "oof_cost_half": float(loss(0.5)),
    }
    print("Selected", best, threshold, flush=True)
    return plan


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data")
    parser.add_argument("--select-only", type=Path)
    parser.add_argument("--output", type=Path, default=Path("retention"))
    args = parser.parse_args()
    rows, records, X, y, groups = load(args.data)
    dev, test = split(X, y, groups)
    plan = tune(X[dev], y[dev], groups[dev])
    if args.select_only:
        args.select_only.write_text(json.dumps(plan, indent=2))
        return
    from ml.evaluate import publish

    publish(plan, rows, records, X, y, dev, test, args.output)


if __name__ == "__main__":
    main()
