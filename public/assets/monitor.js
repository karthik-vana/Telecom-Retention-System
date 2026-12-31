import {
  state as S,
  $,
  esc,
  field,
  icon,
  btn,
  link,
  heading,
  pct,
  metric,
  table,
  api,
  issues,
  errorBlock,
  csv,
} from "./shared.js";

export function upload() {
  return (
    heading(
      "Import customers",
      "Check your file first. You can review it before scoring.",
      `<a class="secondary" href="/api/template.csv" download>${icon("download")} Download template</a>`,
    ) +
    `<section class="card padded"><h2>1. Fill in the template</h2>
 <p>One row per customer. Keep all ${S.meta.headers.length} column names exactly as shown. Use a different made-up <strong>customerID</strong> for each row. Omit names, contact details and real IDs.</p>
 <p>Leave out the <strong>Churn</strong> and <strong>actual</strong> columns. For results you already know, use ${link("monitor", "Monitoring", "", "text")}.</p>
 <p class="file-note">Only send non-sensitive examples. The server checks the file and uses ${esc(S.meta.best.family)} to score it.</p>
 <div class="callout">UTF-8 CSV · Up to ${S.meta.max_rows.toLocaleString()} rows · 1 MiB maximum (1,048,576 bytes)</div>
 <details><summary>See all column names and what to enter</summary>${table(
   ["Column", "Allowed values"],
   S.meta.headers.map((k) => [
     k,
     k === "customerID"
       ? "Unique code, e.g. DEMO-001"
       : S.meta.ranges[k]
         ? S.meta.ranges[k].join(" – ") +
           (k === "tenure" ? " whole months" : " USD")
         : S.meta.choices[k].join(" / "),
   ]),
   "Input requirements",
 )}<p>Without phone service, the sample covers DSL only. Set MultipleLines to “No phone service”. With no internet, use “No internet service” for all six add-ons. Otherwise use Yes or No. TotalCharges is zero only at zero months.</p></details>
 <div class="row">${btn("examples", "Download 5 sample rows", "file-spreadsheet", "text")}</div>
 <label class="file">${icon("cloud-upload")} 2. Choose CSV to preview<input type="file" accept=".csv,text/csv" id="file"></label>
 <div id="preview" aria-live="polite">${S.preview ? preview() : ""}</div>
 </section>`
  );
}
function preview() {
  const d = S.preview;
  return `<div class="spread"><h2>${d.valid} valid · ${d.invalid} invalid</h2>${d.invalid ? btn("errors", "Download all errors", "download") : btn("analyze", "Analyze " + d.valid + " customers", "chart-no-axes-combined", "primary")}</div>
 ${d.invalid ? `<p>Correct these rows and choose the updated CSV. Showing up to 30 affected records.</p>${issues(d.errors)}` : "<p>Analysis replaces the active portfolio and clears its selections.</p>"}
 ${
   d.preview.length
     ? `<h3>Preview · First ${d.preview.length} valid rows</h3>${table(
         S.meta.headers,
         d.preview.map((r) => S.meta.headers.map((k) => esc(r[k]))),
         "Import preview",
       )}`
     : ""
 }`;
}
export function errorCSV() {
  csv("validation-errors", [
    ["row", "column", "reason"],
    ...S.preview.errors.flatMap((e) =>
      Object.entries(e.fields).map(([k, m]) => [e.row, k, m]),
    ),
  ]);
}
export async function readFile(file, actual = false) {
  if (!file) return;
  const target = $(actual ? "#outcome-result" : "#preview");
  if (!actual) {
    S.preview = null;
    S.file = null;
  } else S.outcomes = null;
  const seq = ++S.epoch;
  S.processing = true;
  target.textContent = "Validating…";
  try {
    if (
      !file.name.toLowerCase().endsWith(".csv") ||
      !file.size ||
      file.size > S.meta.max_bytes
    )
      throw new Error("Select a nonempty .csv file up to 1 MiB.");
    const data = await api(actual ? "/api/outcomes" : "/api/preview", file);
    if (seq !== S.epoch) return;
    if (actual) {
      S.outcomes = data.metrics;
      target.innerHTML = outcomes();
      return;
    }
    S.preview = data;
    S.file = file;
    S.quality = { valid: data.valid, total: data.valid + data.invalid };
    target.innerHTML = preview();
  } catch (e) {
    if (seq === S.epoch) {
      target.innerHTML = errorBlock(e);
      if (!actual) S.quality = null;
    }
  } finally {
    S.processing = false;
  }
}
function outcomes() {
  const m = S.outcomes;
  if (!m)
    return "<small>Waiting for actual outcomes. No performance is inferred from scores alone.</small>";
  return `<div class="callout">User-supplied labels and scores · ${m.n} rows · Current model only</div>${table(["Accuracy", "Precision", "Recall", "F1", "Brier", "Observed churn"], [[pct(m.accuracy), pct(m.precision), pct(m.recall), pct(m.f1), m.brier.toFixed(4), pct(m.prevalence)]], "Outcomes")}<small>Undefined rates appear as a dash. These inputs are self-reported.</small>`;
}
export function monitor() {
  const lat = [...S.latency].sort((a, b) => a - b);
  const p95 = lat.length
    ? Math.round(lat[Math.ceil(lat.length * 0.95) - 1]) + " ms"
    : "—";
  const q = S.quality;
  return (
    heading(
      "Monitoring",
      "Live health checks and diagnostics for this tab.",
      btn("ping", "Check now", "refresh-cw"),
    ) +
    `<div class="metrics">
 ${metric("API health", S.healthy ? "Ready" : "Unavailable", S.checked || "Checking…", "activity", "green")}
 ${metric("Response time", p95, lat.length + " calls · 95th percentile", "clock-3")}
 ${metric("Valid records", q ? pct(q.valid / q.total) : "—", q ? q.valid + " of " + q.total + " · latest preview" : "No upload checked", "badge-check", "blue")}
 ${metric("Data shift", S.psi ? Math.max(...Object.values(S.psi)).toFixed(3) : "—", "Largest PSI · " + (S.demo ? "sample" : "upload"), "radio", "coral")}
 </div><section class="card padded"><h2>Population stability</h2><p>Compare the ${S.demo ? "IBM sample" : "active upload"} with the development set. A larger PSI means the groups look more different. Consider reviewing values of 0.20 or higher. This alone cannot measure accuracy.</p>
 ${
   S.psi
     ? table(
         ["Distribution", "PSI", "Screen"],
         Object.entries(S.psi).map(([k, v]) => [
           field(k),
           v.toFixed(4),
           v >= 0.2 ? "Review shift" : "Below 0.20",
         ]),
         "Drift by field",
       )
     : "<p>At least 100 profiles are required to show drift.</p>"
 }
 </section>
 <section class="card padded"><h2>Observed outcomes</h2>
 <p>Download the score sheet. After the same follow-up period for everyone, enter <strong>1 if they left</strong> or <strong>0 if they stayed</strong> in <strong>actual</strong>. Leave customerID, version and probability unchanged. Skip customers whose outcome is unknown.</p><p>Upload a UTF-8 CSV up to 1 MiB and 2,000 rows. Select the original model first. Current version · ${esc(S.meta.version)}</p>
 ${S.demo ? "<p>Import your own non-sensitive cohort to download its score sheet. Demo labels are excluded.</p>" + link("import", "Import profiles", "file-up") : btn("labels", "Download score sheet", "download")}
 <label class="file">Upload labeled scores<input type="file" id="outcomes" accept=".csv,text/csv"></label><div id="outcome-result" aria-live="polite">${outcomes()}</div></section>`
  );
}
export function about() {
  const m = S.meta,
    t = m.test;
  return `<section class="story card"><div><div class="eyebrow">${icon("radio")} By Karthik Vana</div><h1>About RetainIQ</h1><p>RetainIQ estimates the chance that a telecom customer will leave. This is called churn. It also shows which details influenced the score, so you can plan a useful conversation.</p>
 <div class="row">${link("predict", "Check a customer", "user-round", "primary")}${btn("models", "Choose model", "layers")}</div></div><img src="/assets/customer.webp" width="900" height="600" alt="A customer on a call near a hillside telecom tower"></section>
 <div class="two"><section class="card padded"><h2>How to use it</h2>
 <ol><li>Choose <strong>Check risk</strong> for one person or <strong>Import CSV</strong> for a group. Use made-up customer codes only.</li>
 <li>Enter the account, bill and service details. Or try <strong>Load example</strong> to see a complete profile.</li>
 <li>Review the reasons behind the score. Try another plan in <strong>What-if simulator</strong> or switch models to compare estimates.</li></ol></section>
 <section class="card padded"><h2>How it was built</h2><p>Karthik Vana built this project using the IBM telecom sample of ${(m.development + t.n).toLocaleString()} customers. The Python pipeline trained five model families on ${m.development.toLocaleString()} records and set aside ${t.n.toLocaleString()} for testing.</p>
 <p>It checks 17 details, including the bill and plan. Customer codes, gender and senior status stay out of the score. Flask serves the models and SHAP shows how each detail affects a prediction.</p></section></div>
 <section class="card padded"><div class="spread"><h2>Model results</h2>${btn("models", "Change model", "layers")}</div>
 <p>Accuracy shows how often the model was right. Recall shows how many customers who left it spotted. Precision shows how many flagged customers actually left.</p>
 ${table(
   ["Model", "Accuracy", "Recall", "Precision", "Review from"],
   m.models.map((r) => [
     r.family + (r.id === m.model ? " · In use" : ""),
     pct(r.accuracy, 2),
     pct(r.recall, 2),
     pct(r.precision, 2),
     pct(r.threshold, 0),
   ]),
   "All five models on the same test customers",
 )}
 <p>Logistic regression ranked first in training checks. The default stays the same even if another model scores higher on this test.</p>
 <div class="callout"><strong>${m.best.family}</strong> flagged ${t.tp} of the ${t.tp + t.fn} customers who left. It missed ${t.fn} and flagged ${t.fp} who stayed.</div>
 <p>This personal study cannot guarantee what a person will do. We have no verified prediction period or independent results from a local carrier.</p>
 </section>
 <details class="card padded technical"><summary>Detailed tests for ${m.best.family} · ${m.version}</summary><div class="stack"><div class="metrics">${metric("ROC-AUC", t.roc_auc.toFixed(3), "Held-out ranking", "chart-no-axes-combined")}
 ${metric("PR-AUC", t.pr_auc.toFixed(3), "Trapezoidal area", "activity", "blue")}
 ${metric("Recall", pct(t.recall), t.tp + " churners flagged", "target", "green")}
 ${metric("Precision", pct(t.precision), t.fp + " false alarms", "scan-line", "coral")}</div>
 <section class="card padded"><h2>What this model measures</h2>

 <p>${m.development.toLocaleString()} development records · ${t.n.toLocaleString()} held out · ${pct(t.prevalence)} observed churn. Five grouped folds kept identical input profiles together. A missed churn was assumed to cost ${m.cost.false_negative} times a false alarm.</p>
 ${table(
   ["Threshold", "Accuracy", "Precision", "Recall", "F1", "FP", "FN"],
   [t, m.half_threshold].map((v, i) => [
     pct(i ? 0.5 : m.threshold, 0),
     pct(v.accuracy),
     pct(v.precision),
     pct(v.recall),
     v.f1.toFixed(3),
     v.fp,
     v.fn,
   ]),
   "Operating points",
 )}
 <p>Always predicting retention scores ${pct(m.majority_accuracy)} accuracy with zero churn recall. The review threshold is ${pct(m.threshold, 0)}. High risk begins at 60% as a display convention.</p>
 <details><summary>Probability calibration</summary><p>Brier score ${t.brier.toFixed(4)} · Expected calibration error ${pct(t.ece)}. Sparse bins can be unstable.</p>
 ${table(
   ["Risk range", "Count", "Mean score", "Actual"],
   t.bins.map((b) => [
     b.decile * 10 + "–" + (b.decile + 1) * 10 + "%",
     b.n,
     pct(b.predicted),
     pct(b.observed),
   ]),
   "Calibration by decile",
 )}</details></section>
 <section class="card padded"><h2>Fairness review</h2>
 <p>The model excludes gender, senior status and customer IDs. The difference in false positives for seniors warrants review before any use in customer decisions.</p>
 ${table(
   ["Group", "Count", "Recall", "False positive rate", "Flagged"],
   Object.entries(m.fairness).map(([k, v]) => [
     k
       .replace("SeniorCitizen=1", "Senior")
       .replace("SeniorCitizen=0", "Non-senior")
       .replace("gender=", ""),
     v.n,
     pct(v.recall),
     pct(v.fpr),
     pct(v.flag_rate),
   ]),
   "Group evaluation",
 )}
 </section><section class="card padded"><h2>Cross-validation</h2><p>Best of six settings per family, ranked by mean average precision. These are development results.</p>
 ${table(
   ["Model", "Mean AP", "AP standard deviation", "ROC-AUC"],
   m.leaders.map((r) => [
     r.family,
     r.mean_ap.toFixed(4),
     r.std_ap.toFixed(4),
     r.mean_auc.toFixed(4),
   ]),
   "Validation leaderboard",
 )}

 </section></div></details><div class="row resources"><a href="https://github.com/IBM-Labs/telco-customer-churn-on-icp4d" rel="noreferrer">IBM Labs data and license</a> · <a href="https://github.com/karthik-vana/Telecom-Retention-System" rel="noreferrer">Source on GitHub</a> · <a href="https://github.com/karthik-vana" rel="noreferrer">Karthik Vana</a></div>`;
}
