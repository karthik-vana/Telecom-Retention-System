"""Calibrated inference with grouped linear or tree SHAP in log odds."""

import gzip
import json
import math
from functools import lru_cache
from hashlib import sha256
from pathlib import Path

from . import trees
from .schema import COLUMNS, FIELDS, encode

ROOT = Path(__file__).resolve().parent


def fingerprint(state):
    return (
        state.get("slug", "lr")
        + "-"
        + sha256(
            json.dumps(
                {k: v for k, v in state.items() if k != "_leaves"},
                sort_keys=True,
                allow_nan=False,
            ).encode()
        ).hexdigest()[:12]
    )


def load_release():
    state = json.loads((ROOT / "release.json").read_text())
    if (
        fingerprint(state["model"]) != state["version"]
        or state["model"]["columns"] != COLUMNS
    ):
        raise ValueError("Incompatible release")
    model = state["model"]
    if len(model["weights"]) != len(COLUMNS) or len(model["means"]) != len(COLUMNS):
        raise ValueError("Incompatible feature dimensions")
    if (
        not all(
            map(math.isfinite, [model["intercept"], *model["weights"], *model["means"]])
        )
        or not 0 < model["threshold"] < 1
    ):
        raise ValueError("Invalid model parameters")
    return state


FAMILIES = ("lr", "rf", "xgb", "lgbm", "cat")


@lru_cache(maxsize=4)
def load_tree(slug):
    if slug not in FAMILIES[1:]:
        raise ValueError("Unknown model")
    with gzip.open(ROOT / f"{slug}.json.gz", "rt", encoding="utf8") as f:
        release = json.load(f)
    m = release["model"]
    if (
        m["columns"] != COLUMNS
        or m["slug"] != slug
        or m["schema"] != 2
        or fingerprint(m) != release["version"]
        or not 0 < m["threshold"] < 0.6
    ):
        raise ValueError("Invalid model")
    m["_leaves"] = trees.paths(m)
    return release


def score(model, row):
    if "trees" in model:
        return 1 / (1 + math.exp(-trees.margin(model, row)))
    margin = model["intercept"] + math.fsum(
        x * w for x, w in zip(encode(row), model["weights"], strict=True)
    )
    return 1 / (1 + math.exp(-margin))


def explain(model, row):
    if "trees" in model:
        return trees.contributions(model, row)
    # For a linear margin, the marginal contribution of each input is the same
    # in every coalition under intervention. Sum indicators back to source fields.
    values = dict.fromkeys(FIELDS, 0.0)
    base = model["intercept"]
    for name, x, w, mean in zip(
        COLUMNS, encode(row), model["weights"], model["means"], strict=True
    ):
        values[name] += w * (x - mean)
        base += w * mean
    return {
        "base_log_odds": base,
        "effects": values,
        "units": "log odds",
        "method": "Linear SHAP",
    }


def suggestions(row, phi, review):
    actions = {
        "Contract": "Compare yearly and monthly plans. Explain the commitment and any cancellation fees.",
        "MonthlyCharges": "Review the bill for unused add-ons and offer a lower-cost plan if it fits usage.",
        "tenure": "Ask if setup went smoothly and offer help getting started."
        if row["tenure"] < 12
        else "Ask what has changed since the last renewal and check service satisfaction.",
        "PaymentMethod": "Ask if paying is easy. Explain other payment options before making any changes.",
        "PaperlessBilling": "Confirm bill reminders reach the preferred channel and offer a walkthrough.",
        "TotalCharges": "Check billing history for unexpected fees or unresolved disputes.",
        "PhoneService": "Review voice service needs and coverage before suggesting a change.",
        "MultipleLines": "Check whether the line count still fits the account.",
    }
    if row["InternetService"] != "No":
        actions.update(
            InternetService="Ask about speed and connection reliability. Offer a line check if there are issues.",
            TechSupport="Offer a guided support session and check for unresolved tickets.",
            OnlineSecurity="Explain available security options and costs. Only enable with consent.",
        )
    ordered = sorted((k for k in actions if phi[k] > 0), key=lambda k: -phi[k])
    first = (
        "Ask if they would like help with their service before offering a discount."
        if review
        else "Continue normal support. Offer help if the customer asks."
    )
    return [first] + [actions[k] for k in ordered[:2]]


def predict(release, row, detail=True):
    model = release["model"]
    p = score(model, row)
    review = p >= model["threshold"]
    risk = "High" if p >= 0.60 else ("Watch" if review else "Low")
    out = {
        "probability": p,
        "risk": risk,
        "review": review,
        "model": model.get("slug", "lr"),
        "version": release["version"],
        "threshold": model["threshold"],
    }
    if detail:
        why = explain(model, row)
        out.update(shap=why, recommendations=suggestions(row, why["effects"], review))
    return out
