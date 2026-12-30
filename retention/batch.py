"""Bounded, in-memory CSV processing. Reject ambiguous files before scoring."""

import csv
import re
from io import StringIO

from .metrics import drift, metrics
from .schema import HEADERS, IDENTIFIER, Invalid, validate
from .scoring import predict

LIMIT = 2000
OUTCOMES = ["customerID", "version", "probability", "actual"]


def parse(data, *, version=None):
    columns = OUTCOMES if version else HEADERS
    try:
        text = data.decode("utf-8-sig")
    except UnicodeError:
        raise Invalid({"file": "Save the CSV in UTF-8."}) from None
    if not text.strip() or "\0" in text:
        raise Invalid({"file": "Upload a nonempty UTF-8 CSV."})
    rows = []
    errors = []
    seen = set()
    try:
        reader = csv.reader(StringIO(text, newline=""), strict=True)
        names = next(reader, [])
        if len(names) != len(columns) or set(names) != set(columns):
            raise Invalid(
                {
                    "file": "Headers must match the template exactly, without duplicates or extra columns."
                }
            )
        for line, cells in enumerate(reader, 2):
            if line > LIMIT + 1:
                raise Invalid({"file": f"Split into files of at most {LIMIT:,} rows."})
            try:
                if len(cells) != len(names):
                    raise Invalid({"record": "Column count does not match the header."})
                row = dict(zip(names, cells, strict=True))
                if version:
                    if (
                        not IDENTIFIER.fullmatch(row["customerID"])
                        or row["version"] != version
                    ):
                        raise Invalid(
                            {
                                "record": "Use a valid reference and the current model version."
                            }
                        )
                    if row["actual"] not in ("0", "1") or not re.fullmatch(
                        r"(?:0(?:\.[0-9]{1,22})?|1(?:\.0+)?)", row["probability"]
                    ):
                        raise Invalid(
                            {
                                "record": "Supply probability in [0, 1] and actual as 0 or 1."
                            }
                        )
                else:
                    row = validate(row, require_id=True)
                if row["customerID"] in seen:
                    raise Invalid({"customerID": "Duplicate reference in file."})
                seen.add(row["customerID"])
                rows.append(row)
            except Invalid as exc:
                errors.append({"row": line, "fields": exc.fields})
    except csv.Error:
        raise Invalid(
            {"file": "Malformed CSV. Check quoting, line breaks and column lengths."}
        ) from None
    if not rows and not errors:
        raise Invalid({"file": "Add customer rows below the header."})
    return rows, errors


def analyze(release, rows):
    scored = [{"input": r, **predict(release, r, False)} for r in rows]
    stats = drift(
        release["reference"],
        [{**s["input"], "probability": s["probability"]} for s in scored],
    )
    return {"rows": scored, "psi": stats}


def evaluate(release, rows):
    return metrics(
        [int(r["actual"]) for r in rows],
        [float(r["probability"]) for r in rows],
        release["model"]["threshold"],
    )
