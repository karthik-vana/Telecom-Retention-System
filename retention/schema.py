"""One input contract for training, REST and CSV. No inferred category codes."""

import re
from math import isfinite, log1p

BINARY = ("No", "Yes")
ADDONS = (
    "OnlineSecurity",
    "OnlineBackup",
    "DeviceProtection",
    "TechSupport",
    "StreamingTV",
    "StreamingMovies",
)
CHOICES = {
    "Contract": ("Month-to-month", "One year", "Two year"),
    "PaymentMethod": (
        "Electronic check",
        "Mailed check",
        "Bank transfer (automatic)",
        "Credit card (automatic)",
    ),
    "PaperlessBilling": BINARY,
    "Partner": BINARY,
    "Dependents": BINARY,
    "PhoneService": BINARY,
    "MultipleLines": (*BINARY, "No phone service"),
    "InternetService": ("DSL", "Fiber optic", "No"),
    **{f: (*BINARY, "No internet service") for f in ADDONS},
}
RANGES = {
    "tenure": (0, 72),
    "MonthlyCharges": (18.25, 118.75),
    "TotalCharges": (0, 8684.8),
}
FIELDS = [*RANGES, *CHOICES]
HEADERS = ["customerID", *FIELDS]
# These legacy request fields are validated and dropped. They never enter the encoder.
LEGACY = {"gender": ("Female", "Male"), "SeniorCitizen": ("0", "1")}
IDENTIFIER = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}")
COLUMNS = [
    *RANGES,
    "tenure",
    "TotalCharges",
    *[key for key, options in CHOICES.items() for _ in options],
]


class Invalid(ValueError):
    def __init__(self, fields):
        self.fields = fields
        super().__init__("Check the highlighted fields.")


def validate(data, *, require_id=False):
    if type(data) is not dict:
        raise Invalid({"record": "Expected one customer object."})
    errors = {}
    if set(data).difference(HEADERS, LEGACY):
        errors["record"] = (
            "Remove unknown fields. Use the CSV template for column names."
        )
    result = {}
    if require_id or "customerID" in data:
        key = data.get("customerID")
        if not isinstance(key, str) or not IDENTIFIER.fullmatch(key):
            errors["customerID"] = (
                "Use 1–40 letters, digits, hyphens or underscores. Start with a letter or digit."
            )
        else:
            result["customerID"] = key
    for key, (lo, hi) in RANGES.items():
        value = data.get(key)
        if (
            isinstance(value, str)
            and len(value) <= 14
            and re.fullmatch(r"[0-9]+(?:\.[0-9]{1,2})?", value)
        ):
            value = float(value)
        if (
            type(value) not in (float, int)
            or not lo <= value <= hi
            or not isfinite(value)
            or round(value, 2) != value
            or (key == "tenure" and int(value) != value)
        ):
            errors[key] = f"Enter {lo}–{hi}" + (
                " whole months." if key == "tenure" else " USD, up to two decimals."
            )
        else:
            result[key] = int(value) if key == "tenure" else float(value)
    for key, options in CHOICES.items():
        if data.get(key) not in options:
            errors[key] = "Choose " + " / ".join(options) + "."
        else:
            result[key] = data[key]
    for key, options in LEGACY.items():
        if key in data and str(data[key]) not in options:
            errors[key] = "Remove this unused field or supply a valid legacy value."
    for service, fields, missing in (
        ("InternetService", ADDONS, "No internet service"),
        ("PhoneService", ("MultipleLines",), "No phone service"),
    ):
        for f in fields:
            if (
                f in result
                and service in result
                and (result[service] == "No") != (result[f] == missing)
            ):
                errors[f] = (
                    f"Use {missing}."
                    if result[service] == "No"
                    else "Choose Yes or No for an active service."
                )
    # The verified IBM training population has exactly four voice/internet pairs.
    if result.get("PhoneService") == "No" and result.get("InternetService") in (
        "No",
        "Fiber optic",
    ):
        errors["InternetService"] = (
            "The sample only covers DSL for customers without phone service. "
            "This combination cannot be scored. Keep the real service details."
        )
    if (
        "tenure" in result
        and "TotalCharges" in result
        and (result["tenure"] == 0) != (result["TotalCharges"] == 0)
    ):
        errors["TotalCharges"] = (
            "Use zero only for an account with zero months of tenure."
        )
    if errors:
        raise Invalid(errors)
    return result


def encode(row):
    # Fixed units and indicator vocabulary, with no statistics fitted on any split.
    return [
        row["tenure"] / 12,
        row["MonthlyCharges"] / 50,
        row["TotalCharges"] / 1000,
        log1p(row["tenure"]),
        log1p(row["TotalCharges"]),
        *[float(row[key] == v) for key, opts in CHOICES.items() for v in opts],
    ]
