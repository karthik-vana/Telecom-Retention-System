"""Single local and Vercel WSGI entry point. No sessions or customer persistence."""

import json
import logging
import os
from collections import OrderedDict
from functools import lru_cache
from threading import Lock
from time import monotonic, perf_counter

from flask import Flask, Response, g, jsonify, render_template, request
from werkzeug.exceptions import HTTPException

from retention import batch
from retention.schema import CHOICES, FIELDS, HEADERS, RANGES, Invalid, validate
from retention.scoring import FAMILIES, ROOT, load_release, load_tree, predict

MAX_BYTES = 1024 * 1024


class Limiter:
    def __init__(self):
        self.clients = OrderedDict()
        self.lock = Lock()

    def allow(self, key, limit):
        window = int(monotonic() // 60)
        with self.lock:
            old, count = self.clients.pop(key, (-1, 0))
            count = count + 1 if old == window else 1
            self.clients[key] = (window, count)
            if len(self.clients) > 4096:
                self.clients.popitem(last=False)
        return count <= limit


def reject(message, status, fields=None, errors=None):
    return jsonify(
        ok=False,
        error={"message": message, "fields": fields or {}, "rows": errors or []},
    ), status


def invalid_constant(value):
    raise ValueError("Non-finite number")


def unique_keys(pairs):
    if len(pairs) != len(dict(pairs)):
        raise ValueError("Duplicate key")
    return dict(pairs)


def create_app():
    app = Flask(__name__, static_folder="public/assets", static_url_path="/assets")
    app.config.update(
        MAX_CONTENT_LENGTH=MAX_BYTES, MAX_FORM_PARTS=2, PROPAGATE_EXCEPTIONS=False
    )
    log = logging.getLogger("retention")
    log.setLevel(logging.INFO)
    if not log.handlers:
        log.addHandler(logging.StreamHandler())
    limiter = Limiter()
    try:
        releases = {"lr": load_release(), **{k: load_tree(k) for k in FAMILIES[1:]}}
        models = sorted(
            [
                dict(
                    id=slug,
                    version=r["version"],
                    family=r["best"]["family"],
                    cv_ap=r["best"]["mean_ap"],
                    threshold=r["model"]["threshold"],
                    **{
                        key: r["test"][key]
                        for key in (
                            "accuracy",
                            "precision",
                            "recall",
                            "f1",
                            "roc_auc",
                            "pr_auc",
                            "brier",
                            "ece",
                        )
                    },
                )
                for slug, r in releases.items()
            ],
            key=lambda model: -model["cv_ap"],
        )
        candidates = json.loads((ROOT / "validation.json").read_text())
        board = sorted(candidates, key=lambda r: -r["mean_ap"])
        leaders = list({r["family"]: r for r in reversed(board)}.values())
        sample = [
            validate(dict(zip(FIELDS, record, strict=True)))
            for record in json.loads((ROOT / "sample.json").read_text())
        ]
    except (
        OSError,
        ValueError,
        TypeError,
        KeyError,
        EOFError,
        IndexError,
        ArithmeticError,
    ):
        log.error('{"event":"release_unavailable"}')
        releases = {}

    @lru_cache(maxsize=len(FAMILIES))
    def demo(slug):
        return batch.analyze(
            releases[slug],
            [dict(row, customerID=f"DEMO-{i:04d}") for i, row in enumerate(sample, 1)],
        )

    @app.before_request
    def start():
        g.started = perf_counter()
        if request.endpoint == "static":
            return
        if request.method == "POST":
            if request.headers.get("Sec-Fetch-Site") == "cross-site":
                return reject("Cross-site submission refused.", 403)
            if request.content_length and request.content_length > MAX_BYTES:
                return reject("File exceeds 1 MiB.", 413)
            if request.content_encoding:
                return reject("Send uncompressed input.", 415)
        bulk = request.endpoint == "upload"
        ip = request.remote_addr
        if os.getenv("VERCEL") == "1":
            ip = request.headers.get("x-vercel-forwarded-for", ip)
        if not limiter.allow((hash(ip), bulk), 20 if bulk else 180):
            return reject("Too many requests. Retry in one minute.", 429)
        if request.endpoint in {
            "metadata",
            "health",
            "upload",
            "predict_one",
            "demo_rows",
        }:
            slug = request.args.get("model", "lr")
            if slug not in FAMILIES or len(request.args.getlist("model")) > 1:
                return reject(
                    "Choose one available model.",
                    422,
                    {"model": "Use lr, rf, xgb, lgbm or cat."},
                )
            if slug not in releases:
                return reject("Model unavailable. Retry later.", 503)
            g.slug, g.release = slug, releases[slug]

    @app.after_request
    def finish(response):
        ms = round((perf_counter() - getattr(g, "started", perf_counter())) * 1000, 3)
        h = response.headers
        h["Server-Timing"] = f"app;dur={ms}"
        h["Cache-Control"] = (
            "public, max-age=3600"
            if request.endpoint == "static" and response.status_code == 200
            else "no-store"
        )
        h["Content-Security-Policy"] = (
            "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'"
        )
        h["X-Content-Type-Options"] = "nosniff"
        h["X-Frame-Options"] = "DENY"
        h["Referrer-Policy"] = "no-referrer"
        h["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        if os.getenv("VERCEL") == "1":
            h["Strict-Transport-Security"] = "max-age=31536000"
        if response.status_code == 429:
            h["Retry-After"] = "60"
        if request.endpoint != "static":
            log.info(
                json.dumps(
                    {
                        "route": request.endpoint,
                        "status": response.status_code,
                        "ms": ms,
                    }
                )
            )
        return response

    @app.errorhandler(Invalid)
    def validation_error(error):
        return reject("Correct the input and try again.", 422, error.fields)

    @app.errorhandler(HTTPException)
    def http_error(error):
        message = {
            404: "Page not found.",
            405: "Method not allowed.",
            413: "Input exceeds the size limit.",
        }.get(error.code, "Invalid request.")
        return reject(message, error.code)

    @app.errorhandler(Exception)
    def unexpected(error):
        log.error(
            json.dumps({"event": "request_failed", "class": type(error).__name__})
        )
        return reject("Unable to complete the request. Retry later.", 500)

    @app.get("/")
    @app.get("/overview")
    @app.get("/customers")
    @app.get("/predict")
    @app.get("/results")
    @app.get("/import")
    @app.get("/monitor")
    @app.get("/about")
    def index():
        return render_template("index.html")

    @app.get("/health")
    def health():
        return jsonify(
            ok=True, status="ready", model=g.slug, version=g.release["version"]
        )

    @app.get("/api/model")
    def metadata():
        release = g.release
        public = {
            k: release[k]
            for k in (
                "version",
                "best",
                "test",
                "fairness",
                "development",
                "cost",
                "half_threshold",
                "source",
                "majority_accuracy",
            )
        }
        return jsonify(
            ok=True,
            **public,
            model=g.slug,
            models=models,
            leaders=sorted(leaders, key=lambda r: -r["mean_ap"]),
            threshold=release["model"]["threshold"],
            choices=CHOICES,
            ranges=RANGES,
            fields=FIELDS,
            headers=HEADERS,
            max_rows=batch.LIMIT,
            max_bytes=MAX_BYTES,
        )

    @app.get("/api/sample")
    def demo_rows():
        return jsonify(ok=True, **demo(g.slug))

    @app.get("/api/template.csv")
    def template():
        return Response(
            ",".join(HEADERS) + "\r\n",
            mimetype="text/csv",
            headers={
                "Content-Disposition": "attachment; filename=retention-template.csv"
            },
        )

    @app.post("/api/predict")
    def predict_one():
        if request.mimetype != "application/json":
            return reject("Use application/json.", 415)
        if (request.content_length or 0) > 8192 or len(request.get_data()) > 8192:
            return reject("Keep a single profile under 8 KiB.", 413)
        try:
            data = json.loads(
                request.data.decode("utf8"),
                object_pairs_hook=unique_keys,
                parse_constant=invalid_constant,
            )
        except (ValueError, RecursionError):
            return reject("Malformed JSON or duplicate key.", 400)
        row = validate(data)
        return jsonify(ok=True, **predict(g.release, row))

    @app.post("/api/<any(preview,batch,outcomes):mode>")
    def upload(mode):
        release = g.release
        if request.mimetype != "text/csv":
            return reject("Upload plain UTF-8 CSV as text/csv.", 415)
        rows, errors = batch.parse(
            request.get_data(),
            version=release["version"] if mode == "outcomes" else None,
        )
        if mode == "preview":
            return jsonify(
                ok=True,
                preview=rows[:5],
                valid=len(rows),
                invalid=len(errors),
                errors=errors,
            )
        if errors:
            return reject("Correct all rows before analysis.", 422, errors=errors)
        if mode == "outcomes":
            return jsonify(ok=True, metrics=batch.evaluate(release, rows))
        return jsonify(ok=True, **batch.analyze(release, rows))

    return app


app = create_app()
if __name__ == "__main__":
    app.run(host="127.0.0.1", port=int(os.getenv("PORT", "5000")), debug=False)
