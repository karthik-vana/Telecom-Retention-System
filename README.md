# RetainIQ · Telecom Retention System

Created by [Karthik Vana](https://github.com/karthik-vana) · [Portfolio](https://portfolio-v-smoky.vercel.app/) · [LinkedIn](https://linkedin.com/in/karthik-vana)

[Open the dashboard](https://customer-retention-prediction-alpha.vercel.app/) · [Model report](https://customer-retention-prediction-alpha.vercel.app/about) · [Audit and benchmarks](docs/VALIDATION.md) · [Deployment and rollback](docs/OPERATIONS.md)

This personal, non-commercial application estimates churn risk for profiles like those in IBM’s telecom sample. Use it with non-sensitive examples for prioritization and model review. There is no carrier integration, verified future horizon, or measured intervention effect. A gap in false-positive rates across senior status requires investigation before operational use.

## Explore the workspace

1. Select a tenure, contract or service segment on **Overview**. Open a customer reference to see calibrated risk, exact linear SHAP contributions and rule-based retention suggestions.
2. Try **Predict churn → Load example**. The example from the original project should return **43.01%**. Try another plan with the what-if simulator. Changing an input shows a model response and cannot establish the effect of a real offer.
3. In **Import CSV**, download a blank template or five sample records. Use UTF-8, unique aliases and the supplied headers. Review validation errors before scoring up to 2,000 rows or 1 MiB, whichever comes first.
4. Filter and sort the customer queue. Compare two profiles or export the matching records to CSV and PDF. Adjust billing months, outreach cost, margin and assumed save rate under **Cost settings**.
5. **Monitoring** shows readiness, recent browser scoring times, latest preview quality and portfolio shift. Download the score sheet for an imported cohort. Keep it privately and enter actual outcomes as 1 for churn or 0 for retention after a consistent observation period. Upload the completed sheet to evaluate the same version later.

The overview starts with 180 de-identified development profiles, explicitly labeled as sample data. Their generated aliases have no predictive role. This public demonstration has no accounts or customer database. Use fictional aliases. Data goes to the server for validation and inference. The workspace is ephemeral and reload clears it. Downloaded reports remain on your device.

## Run locally

Use Python 3.12 and a dedicated virtual environment. Runtime needs no API key or external inference service.

```sh
git clone https://github.com/karthik-vana/Telecom-Retention-System.git
cd Telecom-Retention-System
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python app.py
```

On Windows PowerShell use `.\.venv\Scripts\Activate.ps1` in place of the activation line. Open [localhost](http://127.0.0.1:5000). Flask's built-in server is for local development. The production WSGI entry point is `app:app`.

## API

| Request | Contract |
| --- | --- |
| GET /health | 200 with ready state and model version, or 503 |
| GET /api/model | Input ranges, choices, version and evaluation |
| GET /api/sample | Development examples with generated IDs and current scores |
| GET /api/template.csv | Header-only UTF-8 template |
| POST /api/predict | One application/json object. Provide every feature from /api/model. Alias is optional. |
| POST /api/preview | Raw text/csv. First five valid rows, counts and structured row errors |
| POST /api/batch | Raw text/csv. Validates all rows, then scores and returns distribution diagnostics |
| POST /api/outcomes | Raw text/csv with customerID, version, probability and actual. Current version only |

Successful JSON uses `ok: true`. Prediction returns `probability` in [0, 1], `risk`, `review`, `threshold`, `version`, `shap` and `recommendations`. Replace the legacy `churn_probability` and `suggestion` response reads accordingly. Failures use `ok: false` and `error.message`, `error.fields`, `error.rows`. Use the status code to distinguish malformed JSON (400), excessive size (413), unsupported media (415), input corrections (422), rate limiting (429) and unavailable model (503).

```sh
curl -s http://127.0.0.1:5000/api/sample | python -c "import json,sys; print(json.dumps(json.load(sys.stdin)['rows'][0]['input']))" > /tmp/profile.json
curl -s -H 'Content-Type: application/json' --data-binary @/tmp/profile.json http://127.0.0.1:5000/api/predict
```

## Reproduce the model

Use a separate Python 3.12 Linux environment for training. The runner downloads the pinned IBM file and checks its SHA-256 before parsing. An identical local copy works with `--data path/to/file.csv`.

```sh
python -m pip install -r ml/requirements.txt
python -m ml.train --output /tmp/retention-reproduction
diff retention/release.json /tmp/retention-reproduction/release.json
```

The training command fits 30 configurations in five grouped folds, calibrates out-of-fold margins, selects a cost threshold, refits the winner and checks inference plus SHAP parity on every held-out profile. Omitting `--output` regenerates the local release in `retention/`. Review all changes before committing. Numerical library and hardware differences can affect final digits. A different model family requires a reviewed exporter before release.

**Model lr-2d35e022402c** uses a 30% review threshold. Held-out accuracy is **79.05%** with **80.48%** recall and **57.55%** precision. See [the release](retention/release.json) for unrounded metrics and [all validation trials](retention/validation.json) for the selection evidence.

## Test

```sh
python -m pip install -r tests/requirements.txt
python -m pytest -q
python -m tests.benchmark
npm install --no-save --ignore-scripts axe-core@4.14.1
python -m playwright install --with-deps chromium firefox webkit
python -m tests.browser
```

Browser tests use independent ephemeral local servers by default. Set `BROWSERS` and `WIDTHS` to space-separated lists. For held-out latency, also install the training requirements and supply `python -m tests.benchmark --data path/to/file.csv`.

## Credits

The [IBM Labs repository](https://github.com/IBM-Labs/telco-customer-churn-on-icp4d/tree/d5371f5d83a446ad5673cbcca3b814b926491f8a) distributes the telecom sample under its [Apache 2.0 license](docs/IBM-LICENSE.txt). The included subset was reordered, normalized and stripped of original identifiers, demographics and labels. Training data is fetched only when retraining. Inter by the Inter Project Authors and the Lucide icon subset are self-hosted with their [font](public/assets/Inter-LICENSE.txt) and [icon](public/assets/Lucide-LICENSE.txt) licenses.
