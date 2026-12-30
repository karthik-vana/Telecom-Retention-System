"""Production smoke checks using only demo records and the standard library."""

import json
import math
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

BASE = "https://customer-retention-prediction-alpha.vercel.app"
VERSION = json.loads(Path("retention/release.json").read_text())["version"]


def fetch(path, body=None):
    req = Request(
        BASE + path,
        data=None if body is None else json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "Cache-Control": "no-cache"},
    )
    with urlopen(req, timeout=20) as response:
        assert response.status == 200
        return json.load(response)


if __name__ == "__main__":
    for attempt in range(12):
        try:
            if fetch("/health").get("version") == VERSION:
                break
        except (URLError, TimeoutError, ValueError):
            pass
        time.sleep(10)
    else:
        raise SystemExit("Expected model version unavailable")
    record = fetch("/api/sample")["rows"][0]
    result = fetch("/api/predict", record["input"])
    assert (
        result["version"] == VERSION and result["probability"] == record["probability"]
    )
    why = result["shap"]
    assert math.isclose(
        1 / (1 + math.exp(-why["base_log_odds"] - sum(why["effects"].values()))),
        result["probability"],
    )
    try:
        fetch("/api/predict", {})
    except HTTPError as e:
        assert e.code == 422
    else:
        raise AssertionError("Missing fields accepted")
    print("Production checks passed", VERSION)
