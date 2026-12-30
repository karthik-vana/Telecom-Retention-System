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
      "Validate a portfolio before replacing the current one.",
      `<a class="secondary" href="/api/template.csv" download>${icon("download")} CSV template</a>`,
    ) +
    `<section class="card padded"><h2>1. Prepare customer data</h2>
 <p>Use unique aliases. Remove names, contact details and sensitive identifiers. The file goes to this service for validation and scoring. Use only non-sensitive demo data here.</p>
 <div class="callout">UTF-8 CSV · Up to ${S.meta.max_rows.toLocaleString()} rows · 1 MiB · All columns required</div>
 <details><summary>Required fields and allowed values</summary>${table(
   ["Column", "Allowed values"],
   S.meta.headers.map((k) => [
     k,
     k === "customerID"
       ? "Unique alias, up to 40 characters"
       : S.meta.ranges[k]?.join(" – ") || S.meta.choices[k].join(" / "),
   ]),
   "Input requirements",
 )}</details>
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
 ${metric("Scoring p95", p95, lat.length + " recent calls · network included", "clock-3")}
 ${metric("Valid records", q ? pct(q.valid / q.total) : "—", q ? q.valid + " of " + q.total + " · latest preview" : "No upload checked", "badge-check", "blue")}
 ${metric("Model drift", S.psi ? Math.max(...Object.values(S.psi)).toFixed(3) : "—", "Largest PSI · " + (S.demo ? "sample" : "upload"), "radio", "coral")}
 </div><section class="card padded"><h2>Population stability</h2><p>Compare the ${S.demo ? "IBM sample" : "active upload"} with the development set. PSI measures a distribution shift, not an accuracy drop. Treat 0.20 as a review prompt.</p>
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
 <p>Download the current scores and later fill in <strong>actual</strong> with 1 for churn or 0 for retained. Keep only matured observations with comparable follow-up. Upload the completed file here, even after a reload. Scores must be from this version.</p>
 ${S.demo ? "<p>Import your own non-sensitive cohort to download its score sheet. Demo labels are excluded.</p>" + link("import", "Import profiles", "file-up") : btn("labels", "Download score sheet", "download")}
 <label class="file">Upload labeled scores<input type="file" id="outcomes" accept=".csv,text/csv"></label><div id="outcome-result" aria-live="polite">${outcomes()}</div></section>`
  );
}
export function about() {
  const m = S.meta,
    t = m.test;
  return (
    heading(
      "Model report",
      "Telecom Retention System by Karthik Vana · " + m.version,
      link("predict", "New prediction", "plus", "primary"),
    ) +
    `<div class="metrics">${metric("ROC-AUC", t.roc_auc.toFixed(3), "Held-out ranking", "chart-no-axes-combined")}
 ${metric("PR-AUC", t.pr_auc.toFixed(3), "Trapezoidal area", "activity", "blue")}
 ${metric("Recall", pct(t.recall), t.tp + " churners flagged", "target", "green")}
 ${metric("Precision", pct(t.precision), t.fp + " false alarms", "scan-line", "coral")}</div>
 <section class="card padded"><h2>What this model measures</h2>
 <p>Calibrated ${m.best.family.toLowerCase()} estimates the churn label in the IBM telecom sample. There is no verified future time horizon or local carrier validation. Use this personal project for exploration and human review.</p>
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
 <p><a href="https://github.com/IBM-Labs/telco-customer-churn-on-icp4d" rel="noreferrer">IBM Labs data and license</a> · <a href="https://github.com/karthik-vana/Telecom-Retention-System" rel="noreferrer">Source on GitHub</a> · <a href="https://github.com/karthik-vana" rel="noreferrer">Karthik Vana</a></p>
 </section>`
  );
}
