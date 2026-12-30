"""Distribution summaries and delayed-label evaluation, without storing rows."""

from bisect import bisect_right
from math import log

from .schema import CHOICES

BINS = {
    "tenure": [6, 12, 24, 36, 48, 60],
    "MonthlyCharges": [30, 50, 70, 90, 110],
    "probability": [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9],
}


def distribution(rows):
    profile = {}
    for name in [*BINS, "Contract", "InternetService", "PaymentMethod"]:
        cuts = BINS.get(name)
        buckets = [0] * (len(cuts) + 1 if cuts else len(CHOICES[name]))
        for row in rows:
            i = (
                bisect_right(cuts, row[name])
                if cuts
                else CHOICES[name].index(row[name])
            )
            buckets[i] += 1
        profile[name] = [(n + 0.5) / (len(rows) + len(buckets) * 0.5) for n in buckets]
    return profile


def drift(reference, rows):
    if len(rows) < 100:
        return None
    current = distribution(rows)
    return {
        k: sum((a - b) * log(a / b) for a, b in zip(reference[k], counts, strict=True))
        for k, counts in current.items()
    }


def metrics(labels, probabilities, threshold):
    n = len(labels)
    pairs = list(zip(labels, probabilities, strict=True))
    tp = sum(int(y == 1 and p >= threshold) for y, p in pairs)
    fp = sum(int(y == 0 and p >= threshold) for y, p in pairs)
    fn = int(sum(labels)) - tp
    tn = n - tp - fp - fn

    def ratio(a, b):
        return a / b if b else None

    return {
        "n": n,
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "tn": tn,
        "accuracy": ratio(tp + tn, n),
        "precision": ratio(tp, tp + fp),
        "recall": ratio(tp, tp + fn),
        "f1": ratio(2 * tp, 2 * tp + fp + fn),
        "fpr": ratio(fp, tn + fp),
        "flag_rate": ratio(tp + fp, n),
        "prevalence": ratio(tp + fn, n),
        "brier": ratio(sum((p - y) ** 2 for y, p in pairs), n),
    }
