# Operations and release runbook

## Boundaries

This is a public, personal Vercel Hobby deployment. Use non-sensitive sample profiles only. There is no sign-in, storage service, automatic customer contact, billing connection or tracking script. The program keeps no customer table or request bodies on disk. Hosting infrastructure may process IPs and access logs. Do not place sensitive information in URLs or aliases. Reports downloaded to a device are the operator's responsibility.

The application caches only the release and de-identified demonstration analysis. Flask validates all score and upload requests. Only raw, uncompressed UTF-8 CSV is accepted for bulk operations. CSV headers, alias syntax, ranges, category combinations, field lengths and duplicate references are checked. Files stop at 1 MiB or 2,000 records. CSV exports quote fields and guard against spreadsheet formula prefixes. File validation runs again before analysis. Single JSON bodies are limited to 8 KiB. The in-memory fixed window allows 180 general requests and 20 bulk requests per minute per client per running worker. Limits are approximate across workers, cold starts and IP changes.

Use the static assets from the same origin. A restrictive content security policy, anti-framing, nosniff, no-referrer, disabled camera, microphone and geolocation, and no-store responses protect the browser. Structured request logs include endpoint, status and elapsed milliseconds. No session secret is needed. Historic hardcoded keys are retired and must never be reused.

The runtime pip-audit check found no known advisories in the seven pinned packages at audit time. The optional training environment includes LightGBM 4.7.0, flagged by pip-audit for [CVE-2026-92786](https://advisories.gitlab.com/pypi/lightgbm/CVE-2026-92786/). No fixed release was listed. Keep this in isolated offline training after the dataset has been verified. Only fit from the checked CSV. Never import external model files. Production does not install LightGBM or deserialize model objects. Reassess and revalidate before updating training packages.

## Release

1. Use a branch named `release/<topic>` based on the current main head. Run the tests in the README. Include the release JSON, sample and trial results together. Check the release model ID, score fixture and current data license.
2. The GitHub Actions verification workflow runs on release branches, pull requests and main. It lints the code, checks runtime dependencies, runs API and scoring tests, benchmarks and exercises Chromium, Firefox, WebKit and axe. Keep workflow permissions read-only.
3. The connected Vercel project is `customer-retention-prediction`, with the repository root as build root and Flask WSGI entry point `app.py`. Vercel handles Git deployments. Inspect the preview and verification result before fast-forwarding main. A direct main push can begin deployment before CI finishes. Branch protection is a separate account setting.
4. The main workflow checks the public deployment after the tests. Confirm the Vercel source SHA matches main and verify `python tests/live.py` as well as a browser session. The live script uses only a demonstration record. No token is required. Production alias is [customer-retention-prediction-alpha.vercel.app](https://customer-retention-prediction-alpha.vercel.app/).
5. Inspect runtime status codes and latency. Health returns 503 when the release fails to load. A mismatch between metadata and scores requires a reload and version check. A provider outage, quota limit or unresolved security finding should block wider use.

## Monitoring

Readiness refreshes every 30 seconds when the page is visible. The browser reports p95 for the last 100 successful single and bulk scoring requests combined, including network time. Latest preview validity uses accepted rows divided by all attempted rows. Population stability index compares the current portfolio of at least 100 records to development distributions for tenure, monthly bill, contract, internet, payment and model scores. It uses fixed bins and 0.5 pseudocount smoothing. Review values above 0.20 in context. The sample comes from development, so it cannot demonstrate production stability.

Score sheets are user-supplied, unsigned and limited to the current version. Distinguish missing labels from retained accounts. Collect consistent, mature outcomes, measure intervention and selection bias, compare grouped errors over time, and investigate score or feature drift. Session-level metrics are not fleet-wide telemetry. Real customer use requires private access, a data-processing review, durable monitoring, centrally enforced limits and external validation.

## Rollback

In the Vercel project choose Deployments, locate the last verified compatible release, check its commit and use Instant Rollback if available or promote the prior ready deployment. The pre-upgrade deployment ID was `dpl_EUCLVwR9Aw7ANKdkn7Vu7k8pYony`. It contains the old scoring defects. Prefer withdrawing scoring to serving untrusted results. Confirm the alias and health, and validate the expected version using the corresponding revision of the smoke test. Follow with a reviewed revert commit on a fresh branch. Never force-push or rewrite main. There are no database migrations to reverse.
