# Audit and release evidence

## Original revision

The 32-file snapshot of [8c0380d](https://github.com/karthik-vana/Telecom-Retention-System/tree/8c0380d4ad8a8d7d7f68467286de669b3968efe8) matched upstream Git tree `7feb21a3516ae234c9e86cf22e8f1f5471a68bc3`. The prior public deployment reported a different commit, `2fd3ee2`. The root, prediction, overview, results, about and health pages responded with HTTP 200. Its example API response was 49.02%, with text claiming 87.5% accuracy.

| Area inspected | Finding and disposition |
| --- | --- |
| README and templates | README claimed 96%, landing page 98% and 98.4%, results 98.5%, both APIs 87.5%. Replaced with one versioned release. Removed carrier logos and unsupported integrations. Kept creator and project links. |
| Two saved plots | Random forest plotted accuracy 0.771, ROC-AUC 0.8362 and F1 0.635. XGBoost plotted accuracy 0.786. No trustworthy original holdout or provenance linked the plots to serving. Retired both. |
| Model, feature names, four scalers and cached bytecode | 200-tree forest, 20 fields including identifier. RobustScaler had 20 columns with a suspicious 2,043.69 center for a binary phone flag. StandardScaler and both quantile files had 11 columns. Removed incompatible pickles, machine-specific paths and compiled files. |
| Training entry point and model module | Missing logging, EDA, feature engineering, balancing, tuning, export and prediction modules. Incorrect module name and case, unsupported SVC parameter, unavailable error helper, transforms before splitting and test-based ranking. Replaced training end to end. |
| Flask applications and Vercel settings | Inconsistent errors, failed loads masked as healthy, defaulted invalid values, exposed internal details, hardcoded session keys, wrong root entry point. Replaced both implementations with one application. |
| All eight templates, three scripts and four images | Placeholder mobile alert, stale results, disconnected storage, duplicated handlers, missing Bootstrap runtime, non-interactive placeholders and unsubstantiated claims. Replaced with tested shared navigation and in-memory workflow. |
| Dependencies | Unbounded production versions omitted training requirements. Split and pinned runtime, training and QA dependencies. |

### Baseline and replacement

Warm local Flask test client, Python 3.12, same workspace and original example from the prediction page. Timings include request validation, scoring and JSON handling, excluding network and cold starts. The original forest and scaler were inspected and loaded with an explicit class allowlist for this baseline. Do not load third-party pickle files.

| Measurement | Original | Release |
| --- | ---: | ---: |
| 120 requests, median | 78.973 ms | 0.357 ms |
| 120 requests, p95 | 114.411 ms | 0.764 ms |
| Example risk at Python hash seeds 0 / 1 / 2 | 49.88 / 49.43 / 47.62% | 43.01 / 43.01 / 43.01% |
| Empty JSON | HTTP 200, 54.18% risk | HTTP 422, no score |
| 2,000-row batch, 10 runs | Unavailable | 52.81 ms median, 69.28 ms p95 |
| Scoring with explanations on 1,408 held-out profiles | Unavailable | 0.0154 ms median, 0.0477 ms p95 |

Changing the risk for one example does not demonstrate improved predictive accuracy. No head-to-head accuracy advantage over the former system is established.

## Evaluation protocol

[Immutable IBM input](https://raw.githubusercontent.com/IBM-Labs/telco-customer-churn-on-icp4d/d5371f5d83a446ad5673cbcca3b814b926491f8a/data/Telco-Customer-Churn.csv) · SHA-256 `16320c9c1ec72448db59aa0a26a0b95401046bef5d02fd3aeb906448e3055e91`.

All 7,043 IDs were unique. Eleven blank cumulative charges at zero tenure became zero during source normalization. Serving requires explicit zero in that case. The 17 predictors use fixed categories, fixed numeric units and two log transforms. Identifier, gender, senior status and label never enter the encoder. Repeated encoded profiles share a group across splits. The first stratified group fold at seed 42 provided the sealed 1,408-row holdout. Five grouped folds at seed 43 used the remaining 5,635 rows.

Each family had six configurations including weighted and unweighted fits. Best mean fold average precision (AP) determined selection, with ROC-AUC as the tie breaker. The winning logistic model used C = 5 with unweighted fitting. Small differences do not establish statistical superiority.

| Family | Mean validation AP | Mean validation ROC-AUC |
| --- | ---: | ---: |
| Logistic regression | 0.6598 | 0.8430 |
| CatBoost | 0.6561 | 0.8410 |
| LightGBM | 0.6525 | 0.8403 |
| XGBoost | 0.6520 | 0.8397 |
| Random forest | 0.6507 | 0.8399 |

Platt scaling fitted the winning out-of-fold margins. The review threshold minimized FP + 2.5 × FN over 5–95% in one-point increments on development predictions. These are hypothetical relative costs. Selection, calibration and threshold fitting all reuse development data. Only the locked evaluation describes performance on held-out profiles.

### Test results

| Threshold | Accuracy | Precision | Recall | F1 | TP | FP | FN | TN |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0.30 selected | 79.05% | 57.55% | 80.48% | 0.6711 | 301 | 222 | 73 | 812 |
| 0.50 reference | 82.17% | 70.99% | 55.61% | 0.6237 | 208 | 85 | 166 | 949 |

ROC-AUC 0.8796, trapezoidal PR-AUC 0.7218, average precision 0.7226, Brier 0.1212, log loss 0.3780 and ten-bin expected calibration error 0.0310. Always predicting retention would achieve 73.44% accuracy and zero recall. The lower threshold caught 93 additional churners with 137 additional false alarms. The operating point needs local economics before adoption.

| Group | n | Recall | False-positive rate |
| --- | ---: | ---: | ---: |
| Female | 728 | 84.65% | 21.48% |
| Male | 680 | 75.58% | 21.46% |
| Non-senior | 1,176 | 77.54% | 18.33% |
| Senior | 232 | 88.78% | 42.54% |

The senior false-positive gap is about 24.2 percentage points. Dropping attributes does not remove possible proxy effects. Audit the population, error costs and uncertainty before any targeting. No temporal, external-carrier or causal validation is available.

### Reproduction and checks

Two runs produced identical release, validation and sample JSON files. Independent linear SHAP uses the entire development background. Each encoded contribution is its calibrated coefficient times its difference from the development mean. Contributions are grouped by source column and expressed in log odds. Against `shap.LinearExplainer` on the complete holdout, maximum absolute grouped error was 0. Probability parity with fitted sklearn plus calibration was within 2.23 × 10⁻¹⁶.

Local checks covered API contracts, malformed and oversized data, service dependencies, exact restart invariance, versioning, outcome handling, privacy headers, logging, drift, and browser workflow tests with synthetic outcomes. Automated accessibility checks do not certify WCAG conformity. The desktop navigation contrast issue was corrected before rerunning. The generated report was also parsed using pdfinfo and pdftotext.
