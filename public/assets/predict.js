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
  money,
  tip,
  options,
  empty,
  badge,
  modal,
  api,
  errorBlock,
} from "./shared.js";

const example = {
  customerID: "CUST-001-2025",
  Partner: "Yes",
  Dependents: "No",
  PhoneService: "Yes",
  MultipleLines: "No",
  InternetService: "Fiber optic",
  OnlineSecurity: "No",
  OnlineBackup: "Yes",
  DeviceProtection: "No",
  TechSupport: "No",
  StreamingTV: "No",
  StreamingMovies: "No",
  Contract: "Month-to-month",
  PaperlessBilling: "Yes",
  PaymentMethod: "Electronic check",
  tenure: 24,
  MonthlyCharges: 65.5,
  TotalCharges: 1570,
};
const addons = [
  "OnlineSecurity",
  "OnlineBackup",
  "DeviceProtection",
  "TechSupport",
  "StreamingTV",
  "StreamingMovies",
];
function control(k, row) {
  const v = row[k] ?? "";
  const name = `name="${k}" id="f-${k}"`;
  if (k === "customerID")
    return `<label>Reference (optional)<input ${name} maxlength="40" pattern="[a-zA-Z0-9][a-zA-Z0-9_\\-]{0,39}" placeholder="Alias only" value="${esc(v)}"></label>`;
  if (S.meta.ranges[k]) {
    const [min, max] = S.meta.ranges[k];
    return `<label>${field(k)} ${k === "tenure" ? "(mo)" : "($)"}<input ${name} type="number" min="${min}" max="${max}" step="${k === "tenure" ? 1 : 0.01}" placeholder="${min} – ${max}" value="${v}" required></label>`;
  }
  return `<label>${field(k)}<select ${name} required><option value="">Select</option>${options(S.meta.choices[k], v)}</select></label>`;
}
export function prediction() {
  const row = S.last?.input || {};
  const group = (title, keys) =>
    `<fieldset><legend>${title}</legend><div class="inputs">${keys.map((k) => control(k, row)).join("")}</div></fieldset>`;
  return (
    heading(
      "New prediction",
      "Use an alias and complete all service details. All amounts are in USD.",
      btn("example", "Load example", "wand-sparkles"),
    ) +
    `<form id="profile" class="card" autocomplete="off">
 ${group("Account", ["customerID", "tenure", "Partner", "Dependents"])}
 ${group("Plan & billing", ["Contract", "MonthlyCharges", "TotalCharges", "PaymentMethod", "PaperlessBilling"])}
 ${group("Services", ["PhoneService", "MultipleLines", "InternetService", ...addons])}
 <div id="form-error"></div><div class="spread"><small>No names, phone numbers or billing identifiers.</small><div class="row">${btn("clear", "Clear form")}<button class="primary" id="score">${icon("scan-line")} Predict churn</button></div></div></form>`
  );
}
export function dependencies(form) {
  for (const [name, keys] of [
    ["PhoneService", ["MultipleLines"]],
    ["InternetService", addons],
  ]) {
    const active = form.elements[name].value !== "No";
    for (const key of keys) {
      const el = form.elements[key];
      for (const opt of el.options)
        opt.disabled = opt.index === 3 ? active : !active;
      if (!active) el.selectedIndex = 3;
      else if (el.selectedIndex === 3) el.selectedIndex = 0;
    }
  }
}
export function fill(row = example) {
  const form = $("#profile");
  for (const el of form.elements) if (el.name) el.value = row?.[el.name] ?? "";
  dependencies(form);
  changed();
  form.querySelector("input").focus();
}
export function changed() {
  S.last = null;
  S.epoch++;
  $("#form-error").replaceChildren();
  $("#score").disabled = false;
  $("#score").innerHTML = icon("scan-line") + " Predict churn";
}
export async function inspect(input, navigate, source = "Individual") {
  const current = ++S.epoch;
  const button = $("#score");
  if (button) {
    button.disabled = true;
    button.textContent = "Scoring…";
  }
  try {
    const data = await api("/api/predict", input);
    if (current !== S.epoch) return;
    if (data.version !== S.meta.version)
      throw new Error("A newer model is active. Reload before scoring.");
    S.last = { ...data, input, source };
    navigate("results");
  } catch (e) {
    if (current !== S.epoch) return;
    if (!button) throw e;
    $("#form-error").innerHTML = errorBlock(e);
    const fieldName = Object.keys(e.fields || {})[0];
    $("#profile").elements.namedItem(fieldName)?.focus();
    button.disabled = false;
    button.textContent = "Predict churn";
  }
}
export function detail() {
  const r = S.last;
  if (!r)
    return (
      heading(
        "Prediction results",
        "Results are kept only while this tab is open.",
      ) +
      empty(
        "No active prediction",
        "Score a profile or open a customer from your portfolio.",
        link("predict", "New prediction", "plus", "primary"),
      )
    );
  const effects = Object.entries(r.shap.effects).sort(
    (a, b) => Math.abs(b[1]) - Math.abs(a[1]),
  );
  const max = Math.max(...effects.map(([k, v]) => Math.abs(v))) || 1;
  const bars = effects.map(
    ([
      k,
      v,
    ]) => `<div class="effect"><div>${field(k)}<small>${esc(r.input[k])}</small></div>
 <svg viewBox="0 0 200 12" preserveAspectRatio="none" aria-hidden="true"><rect x="${100 + (Math.min(0, v) * 98) / max}" y="2" width="${(Math.abs(v) * 98) / max}" height="8" rx="3" class="${v > 0 ? "High" : "Low"}"/><line x1="100" x2="100" y1="0" y2="12"/></svg>
 <strong class="${v > 0 ? "increase" : "decrease"}">${v > 0 ? "+" : ""}${v.toFixed(3)}</strong></div>`,
  );
  return (
    heading(
      esc(r.input.customerID || "Individual prediction"),
      esc(r.source) + " · " + esc(r.version),
      link("predict", "Edit profile", "settings-2") +
        btn("whatif", "What-if simulator", "sliders-horizontal", "primary"),
    ) +
    `<div class="split"><div class="stack"><section class="card emphasis"><div class="spread"><h2>Churn probability</h2>${badge(r)}</div>
 <strong class="jumbo">${pct(r.probability)}</strong><p>${r.review ? "Flagged for human review" : "Below the review threshold"} · ${pct(r.threshold, 0)} cutoff</p>
 <div class="rule"></div><div class="spread"><small>Monthly bill</small><strong>${money(r.input.MonthlyCharges, 2)}</strong></div>
 <div class="spread"><small>Tenure</small><strong>${r.input.tenure} months</strong></div><div class="spread"><small>Contract</small><strong>${r.input.Contract}</strong></div>
 </section>
 <section class="card padded"><h2>Retention suggestions</h2><ol>${r.recommendations.map((v) => `<li>${esc(v)}</li>`).join("")}</ol><small>Rule-based prompts for a conversation. Outcomes depend on the customer.</small></section>
 <div class="row">${btn("exportOne", "Export", "download")}${btn("forget", "Clear result", "trash-2")}</div></div>
 <section class="card padded"><h2>What influenced this score? ${tip("SHAP units", "The baseline plus all contributions gives the calibrated log odds. Positive terms raise the score. These are associations, not evidence of cause.")}</h2><p>Linear SHAP contributions in log odds, relative to the development sample.</p>
 <div class="axis"><span>← Lower risk</span><span>Higher risk →</span></div>${bars.slice(0, 6).join("")}
 <details><summary>All remaining factors</summary>${bars.slice(6).join("")}</details>
 <small>Baseline · ${r.shap.base_log_odds.toFixed(3)} log odds</small>
 </section></div>`
  );
}
export function simulate() {
  const r = S.last;
  modal(
    "What-if simulator",
    `<p>Change a plan or service to compare model scores. Historical charges and tenure stay fixed.</p>
 <form id="scenario"><div class="two">${["Contract", "MonthlyCharges", "PaperlessBilling", "PaymentMethod", ...(r.input.InternetService === "No" ? [] : ["TechSupport", "OnlineSecurity"])].map((k) => control(k, r.input)).join("")}</div>
 <button class="primary">Run simulation</button><div id="sim-result" role="status"></div></form>
 <p>This scenario cannot estimate the causal impact of an offer. The original prediction stays unchanged.</p>`,
  );
  const form = $("#scenario");
  form.querySelectorAll("option").forEach((o) => {
    if (o.value === "No internet service") o.remove();
  });
  let serial = 0;
  const output = $("#sim-result");
  form.oninput = () => {
    serial++;
    output.replaceChildren();
    $("button", form).disabled = false;
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const token = ++serial;
    $("button", form).disabled = true;
    output.textContent = "Scoring scenario…";
    try {
      const changed = { ...r.input, ...Object.fromEntries(new FormData(form)) };
      const data = await api("/api/predict", changed);
      if (token !== serial) return;
      if (data.version !== r.version)
        throw new Error("Model changed. Reload before comparing.");
      const delta = 100 * (data.probability - r.probability);
      output.innerHTML = `<div class="callout"><strong>${pct(r.probability)} → ${pct(data.probability)}</strong><div>${delta > 0 ? "+" : ""}${delta.toFixed(2)} percentage points</div></div>`;
    } catch (e) {
      if (token === serial) output.innerHTML = errorBlock(e);
    } finally {
      if (token === serial) $("button", form).disabled = false;
    }
  };
}
