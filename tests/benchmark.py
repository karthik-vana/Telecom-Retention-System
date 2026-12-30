"""Local timings. Run separately from load tests and browser automation."""

import argparse
import json
import logging
import statistics
import time

from app import create_app
from retention.scoring import load_release, predict
from tests.test_api import EXAMPLE, make_csv, upload


def summary(values):
    return {
        "n": len(values),
        "median_ms": statistics.median(values),
        "p95_ms": statistics.quantiles(values, n=100, method="inclusive")[94],
    }


def elapsed(fn):
    start = time.perf_counter_ns()
    result = fn()
    duration = (time.perf_counter_ns() - start) / 1e6
    if hasattr(result, "status_code"):
        assert result.status_code == 200
    return duration


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--data",
        help="Pinned IBM CSV to measure inference on the held-out set. Requires ml/requirements.txt.",
    )
    args = parser.parse_args()
    logging.getLogger("retention").disabled = True
    client = create_app().test_client()

    def request():
        return client.post(
            "/api/predict", json={**EXAMPLE, "gender": "Male", "SeniorCitizen": "0"}
        )

    request()
    batch = make_csv(2000)
    print(
        json.dumps(
            {
                "flask_example": summary([elapsed(request) for _ in range(120)]),
                "flask_2000": summary(
                    [elapsed(lambda: upload(client, batch)) for _ in range(10)]
                ),
            }
        )
    )
    if args.data:
        from ml.train import load, split

        rows, _, X, y, groups = load(args.data)
        _, test = split(X, y, groups)
        release = load_release()
        print(
            json.dumps(
                {
                    "holdout_explained": summary(
                        [
                            elapsed(lambda row=rows[i]: predict(release, row))
                            for i in test
                        ]
                    )
                }
            )
        )
