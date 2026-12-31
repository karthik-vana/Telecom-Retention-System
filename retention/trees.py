"""Portable tree inference. Only trusted, versioned numeric data is loaded."""

import math
from array import array

from .schema import COLUMNS, FIELDS, encode


def inputs(model, row):
    values = encode(row)
    return array("f", values) if model["fp32"] else values


def margin(model, row):
    x = inputs(model, row)
    total = 0.0
    for tree in model["trees"]:
        node = tree
        while isinstance(node, list):
            feature, cut, _, left, right = node
            node = left if x[feature] <= cut else right
        total += node
    return model["intercept"] + total * model["scale"]


# Four-point Gauss-Legendre quadrature on [0,1]. Exact for polynomials
# up to degree seven. Export refuses trees deeper than eight splits.
QUAD = (
    (0.06943184420297371, 0.1739274225687269),
    (0.33000947820757187, 0.3260725774312731),
    (0.6699905217924281, 0.3260725774312731),
    (0.9305681557970262, 0.1739274225687269),
)


def paths(model):
    """Compile leaf gates once. Merge repeated splits of the same input."""
    leaves = []

    def visit(node, gates, depth):
        if depth > 8:
            raise ValueError("Tree too deep for exact quadrature")
        if not isinstance(node, list):
            if node:
                leaves.append(
                    (node * model["scale"], tuple((k, *v) for k, v in gates.items()))
                )
            return
        key, cut, share, left, right = node
        if not (0 <= key < len(COLUMNS) and 0 <= share <= 1 and math.isfinite(cut)):
            raise ValueError("Invalid split")
        lo, hi, w = gates.get(key, (-math.inf, math.inf, 1.0))
        visit(left, {**gates, key: (lo, min(hi, cut), share * w)}, depth + 1)
        visit(right, {**gates, key: (max(lo, cut), hi, (1 - share) * w)}, depth + 1)

    for tree in model["trees"]:
        visit(tree, {}, 0)
    return leaves


def contributions(model, row):
    """Tree-path-dependent SHAP with a calibrated log-odds link.

    On one leaf, each feature is a gate. When absent its weight is the
    training branch fraction, when present it is 0 or 1 for this input.
    Integrate each partial derivative of that multilinear expectation
    over coalition inclusion probability to recover the Shapley value.
    """
    x = inputs(model, row)
    effects = [0.0] * len(COLUMNS)
    base = model["intercept"]
    for value, gates in model["_leaves"]:
        factors = []
        zero = value
        for key, lo, hi, weight in gates:
            one = float(lo < x[key] <= hi)
            zero *= weight
            if one != weight:
                factors.append((key, weight, one - weight))
            elif not weight:
                break
        else:
            base += zero
            for t, coefficient in QUAD:
                product = value * coefficient
                for _, w, delta in factors:
                    product *= w + t * delta
                for key, w, delta in factors:
                    effects[key] += product * delta / (w + t * delta)
    grouped = dict.fromkeys(FIELDS, 0.0)
    for key, effect in zip(COLUMNS, effects, strict=True):
        grouped[key] += effect
    return {
        "base_log_odds": base,
        "effects": grouped,
        "units": "log odds",
        "method": "Tree SHAP",
    }
