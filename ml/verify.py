"""Verify a local reproduction against this checkout, with no model deserialization."""

import argparse
import gzip
import json
import math
from pathlib import Path

from retention.scoring import FAMILIES, ROOT, fingerprint


def read(path):
    content = path.read_bytes()
    if path.suffix == ".gz":
        content = gzip.decompress(content)
    return json.loads(content)


def verify(directory):
    for name in ("sample.json", "validation.json"):
        if read(ROOT / name) != read(directory / name):
            raise ValueError(f"Reproduction differs in {name}")
    for slug in FAMILIES:
        name = "release.json" if slug == "lr" else f"{slug}.json.gz"
        reference, replica = read(ROOT / name), read(directory / name)
        for release in (reference, replica):
            if fingerprint(release["model"]) != release["version"]:
                raise ValueError(f"Unexpected model parameters for {slug}")
            for metric in ("max_probability_error", "max_shap_error"):
                limit = 3e-6 if slug == "xgb" else 1e-10
                error = release["test"].pop(metric)
                if not math.isfinite(error) or not 0 <= error <= limit:
                    raise ValueError(f"{slug} exceeds {metric} limit")
        if reference != replica:
            raise ValueError(f"Reproduction differs in {name}")
        print("Verified", replica["version"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    verify(parser.parse_args().directory)
