"""Convert fitted classifiers into one data-only tree representation."""

import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from retention.schema import COLUMNS

SLUGS = {
    "Logistic regression": "lr",
    "Random forest": "rf",
    "XGBoost": "xgb",
    "LightGBM": "lgbm",
    "CatBoost": "cat",
}


def split(feature, cut, left, right):
    a, n = left
    b, m = right
    return [feature, float(cut), n / (n + m) if n + m else 0.5, a, b], n + m


def sklearn_tree(tree, i=0):
    if tree.children_left[i] < 0:
        return float(tree.value[i, 0, 1]), float(tree.weighted_n_node_samples[i])
    return split(
        int(tree.feature[i]),
        tree.threshold[i],
        sklearn_tree(tree, tree.children_left[i]),
        sklearn_tree(tree, tree.children_right[i]),
    )


def xgb_tree(node):
    if "leaf" in node:
        return node["leaf"], node["cover"]
    children = {c["nodeid"]: xgb_tree(c) for c in node["children"]}
    # XGBoost uses a strict float32 comparison. All other trees use <=.
    cut = math.nextafter(float(np.float32(node["split_condition"])), -math.inf)
    tree, _ = split(
        int(node["split"][1:]), cut, children[node["yes"]], children[node["no"]]
    )
    return tree, node["cover"]


def lgb_tree(node):
    if "leaf_value" in node:
        return node["leaf_value"], node["leaf_count"]
    if node["decision_type"] != "<=":
        raise ValueError("Unexpected native category split")
    return split(
        node["split_feature"],
        node["threshold"],
        lgb_tree(node["left_child"]),
        lgb_tree(node["right_child"]),
    )


def symmetric_tree(tree, level, index=0):
    if level < 0:
        return tree["leaf_values"][index], tree["leaf_weights"][index]
    rule = tree["splits"][level]
    if rule["split_type"] != "FloatFeature":
        raise ValueError("Unexpected category split")
    return split(
        rule["float_feature_index"],
        rule["border"],
        symmetric_tree(tree, level - 1, index),
        symmetric_tree(tree, level - 1, index + (1 << level)),
    )


def convert(plan, fit, Xdev):
    slope, offset = plan["calibration"]
    slug = SLUGS[plan["best"]["family"]]
    common = {"columns": COLUMNS, "threshold": plan["threshold"], "schema": 1}
    if slug == "lr":
        return {
            **common,
            "weights": (fit.coef_[0] * slope).tolist(),
            "intercept": float(fit.intercept_[0] * slope + offset),
            "means": Xdev.mean(axis=0).tolist(),
        }
    if slug == "rf":
        trees = [sklearn_tree(e.tree_)[0] for e in fit.estimators_]
        slope /= len(trees)
    elif slug == "xgb":
        booster = fit.get_booster()
        config = json.loads(booster.save_config())
        prior = float(
            config["learner"]["learner_model_param"]["base_score"].strip("[]")
        )
        offset += slope * math.log(prior / (1 - prior))
        trees = [
            xgb_tree(json.loads(t))[0]
            for t in booster.get_dump(dump_format="json", with_stats=True)
        ]
    elif slug == "lgbm":
        trees = [
            lgb_tree(t["tree_structure"])[0]
            for t in fit.booster_.dump_model()["tree_info"]
        ]
    elif slug == "cat":
        with TemporaryDirectory() as temp:
            path = Path(temp) / "cat.json"
            fit.save_model(str(path), format="json")
            info = json.loads(path.read_text())
        scale, bias = fit.get_scale_and_bias()
        offset += slope * bias
        slope *= scale
        trees = [
            symmetric_tree(t, len(t["splits"] or []) - 1)[0]
            for t in info["oblivious_trees"]
        ]
    return {
        **common,
        "slug": slug,
        "schema": 2,
        "trees": trees,
        "intercept": offset,
        "scale": slope,
        "fp32": slug != "lgbm",
    }
