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

const steps = [
  [
    "Account",
    "Who is on the account?",
    ["customerID", "tenure", "Partner", "Dependents"],
  ],
  [
    "Billing",
    "What does the customer pay?",
    [
      "Contract",
      "PaymentMethod",
      "MonthlyCharges",
      "TotalCharges",
      "PaperlessBilling",
    ],
  ],
  [
    "Services",
    "Which services do they use?",
    ["PhoneService", "MultipleLines", "InternetService", ...addons],
  ],
];
const names = {
  customerID: "Customer code (optional)",
  tenure: "Months with the company",
  Partner: "Does the customer have a partner?",
  Dependents: "Does anyone depend on them?",
  Contract: "Contract length",
  PaymentMethod: "How do they pay?",
  PaperlessBilling: "Do they get a paperless bill?",
  MonthlyCharges: "Monthly bill (USD)",
  TotalCharges: "Total billed so far (USD)",
  PhoneService: "Do they have phone service?",
  MultipleLines: "More than one phone line?",
  InternetService: "Type of internet",
  OnlineSecurity: "Online security",
  OnlineBackup: "Online backup",
  DeviceProtection: "Device protection",
  TechSupport: "Tech support",
  StreamingTV: "TV streaming",
  StreamingMovies: "Movie streaming",
};
const hints = {
  customerID: "Use a made-up code. Leave out names and phone numbers.",
  tenure: "Enter 0 to 72 whole months. Two years is 24 months.",
  Partner: "A spouse or long-term partner.",
  Dependents: "For example, a child or a relative they support.",
  Contract: "Choose how long the current plan lasts.",
  PaymentMethod: "Look for the payment type on the latest bill.",
  MonthlyCharges: "One month of service, from $18.25 to $118.75.",
  TotalCharges:
    "Add all bills since joining, up to $8,684.80. Enter 0 only for a new account with 0 months.",
  PaperlessBilling: "Choose Yes if bills arrive online only.",
  PhoneService: "A phone plan with this provider.",
  MultipleLines: "Count all phone lines on this account.",
  InternetService:
    "Choose No if they have no internet plan with this provider.",
  OnlineSecurity: "Protection from online threats.",
  OnlineBackup: "Copies of files saved online.",
  DeviceProtection: "Cover for damaged devices.",
  TechSupport: "A technical help plan.",
  StreamingTV: "TV shows included in the plan.",
  StreamingMovies: "Movies included in the plan.",
};
function control(k, row, guide = false) {
  const v = row[k] ?? "";
  const name = `name="${k}" id="f-${k}" ${guide ? `aria-describedby="help-${k}"` : ""}`;
  let input;
  if (k === "customerID")
    input = `<input ${name} maxlength="40" pattern="[a-zA-Z0-9][a-zA-Z0-9_\\-]{0,39}" placeholder="e.g. DEMO-12" value="${esc(v)}">`;
  else if (S.meta.ranges[k]) {
    const [min, max] = S.meta.ranges[k];
    input = `<input ${name} type="number" min="${min}" max="${max}" inputmode="${k === "tenure" ? "numeric" : "decimal"}" step="${k === "tenure" ? 1 : 0.01}" placeholder="e.g. ${example[k]}" value="${esc(v)}" required>`;
  } else {
    input = `<select ${name} required><option value="">Choose an answer</option>${options(S.meta.choices[k], v)}</select>`;
  }
  return `<div class="question"><label for="f-${k}">${names[k]}</label>${input}${guide ? `<small id="help-${k}">${hints[k]}</small>` : ""}</div>`;
}
export function prediction() {
  const row = S.last?.input || {};
  return (
    heading(
      "Check a customer",
      "Estimate how likely one customer is to leave.",
      btn("example", "Load example", "wand-sparkles"),
    ) +
    `<div class="guided">
 <form id="profile" class="card" autocomplete="off" novalidate>
 <ol class="steps" aria-label="Prediction steps">${steps.map(([title], i) => `<li ${i === 0 ? 'aria-current="step"' : ""}><b>${i + 1}</b>${title}</li>`).join("")}</ol>
 ${steps.map(([, title, keys], i) => `<fieldset ${i ? "hidden" : ""}><legend tabindex="-1">${title}</legend><div class="inputs">${keys.map((k) => control(k, row, true)).join("")}</div></fieldset>`).join("")}
 <div id="review-inputs" hidden></div><div id="form-error"></div><div class="spread">${btn("clear", "Clear form", "trash-2", "text")}<div class="row">${btn("back", "Back", "", "secondary", "hidden")}<button class="primary" id="continue">Continue ${icon("arrow-right")}</button><button class="primary" id="score" hidden>${icon("scan-line")} Check risk</button></div></div>
 </form>
 <section class="card helper"><img src="/assets/customer.webp" width="900" height="600" alt="">
 <div class="padded"><h2>Prediction model</h2><button class="text" data-act="models" aria-haspopup="dialog"><span id="form-model">${esc(S.meta.best.family)}</span>${icon("chevron-down")}</button>
 <p>Use a sample account and its bills. If you’re unsure, load the example to see how it works.</p>
 <small>${icon("lock-keyhole")} Use made-up details only. The server processes your answers to estimate risk.</small></div></section></div>`
  );
}

export function dependencies(form) {
  $("#help-InternetService", form).textContent =
    form.elements.PhoneService.value === "No"
      ? "Without phone service, the sample covers DSL only. If your plan is different, we cannot score it reliably."
      : hints.InternetService;
  for (const [name, keys] of [
    ["PhoneService", ["MultipleLines"]],
    ["InternetService", addons],
  ]) {
    const choice = form.elements[name].value;
    for (const key of keys) {
      const el = form.elements[key];
      const unavailable = choice === "No";
      el.closest(".question").hidden = unavailable || !choice;
      for (const opt of el.options)
        opt.hidden = opt.index === 3 ? !unavailable : unavailable;
      if (unavailable) el.selectedIndex = 3;
      else if (el.selectedIndex === 3 || !choice) el.selectedIndex = 0;
    }
  }
}
function showStep(index) {
  const form = $("#profile");
  form.dataset.index = index;
  form
    .querySelectorAll("fieldset")
    .forEach((el, i) => (el.hidden = i !== index));
  form.querySelectorAll(".steps li").forEach((li, i) => {
    if (index === i) li.setAttribute("aria-current", "step");
    else li.removeAttribute("aria-current");
    li.classList.toggle("done", i < index);
  });
  const review = $("#review-inputs");
  review.hidden = index !== 2;
  if (index === 2) {
    const fields = form.elements;
    review.textContent =
      [
        fields.customerID.value || "No code",
        fields.tenure.value + " months",
        fields.Contract.value,
        money(fields.MonthlyCharges.value, 2) + " per month",
        money(fields.TotalCharges.value, 2) + " total",
      ].join(" · ") + ". Use Back to edit.";
  }
  $("#continue").hidden = index === 2;
  $("#score").hidden = index !== 2;
  $('[data-act="back"]', form).hidden = index === 0;
  const legend = $("fieldset:not([hidden]) legend", form);
  legend.focus({ preventScroll: true });
  if (form.getBoundingClientRect().top < 0)
    form.scrollIntoView({ block: "start" });
}
export function step(direction) {
  showStep(Number($("#profile").dataset.index || 0) + direction);
}
export function proceed(form) {
  if ($("#score").disabled) return false;
  const index = Number(form.dataset.index || 0);
  for (const [i, group] of [...form.querySelectorAll("fieldset")].entries()) {
    if (i > index) break;
    const error = [...group.elements].find((el) => !el.validity.valid);
    if (error) {
      if (i !== index) showStep(i);
      error.reportValidity();
      return false;
    }
    if (
      i === 1 &&
      (Number(form.elements.tenure.value) === 0) !==
        (Number(form.elements.TotalCharges.value) === 0)
    ) {
      showStep(i);
      const total = form.elements.TotalCharges;
      total.setCustomValidity(
        "Use 0 for total billed only when months with the company is 0.",
      );
      total.reportValidity();
      total.setCustomValidity("");
      return false;
    }
  }
  if (index < 2) {
    step(1);
    return false;
  }
  return true;
}
export function fill(row = example) {
  const form = $("#profile");
  for (const el of form.elements) if (el.name) el.value = row?.[el.name] ?? "";
  dependencies(form);
  changed();
  showStep(row ? 2 : 0);
}
export function changed() {
  S.last = null;
  S.epoch++;
  $("#form-error").replaceChildren();
  $("#score").disabled = false;
  $("#score").innerHTML = icon("scan-line") + " Check risk";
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
    const el = $("#profile").elements.namedItem(fieldName);
    if (el) {
      showStep(steps.findIndex(([, , keys]) => keys.includes(fieldName)));
      el.focus();
    }
    button.disabled = false;
    button.textContent = "Check risk";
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
      esc(r.source) + " · " + esc(S.meta.best.family),
      link("predict", "Edit profile", "settings-2") +
        btn("whatif", "What-if simulator", "sliders-horizontal", "primary"),
    ) +
    `<div class="split"><div class="stack"><section class="card emphasis"><div class="spread"><h2>Chance of leaving</h2>${badge(r)}</div>
 <strong class="jumbo">${pct(r.probability)}</strong><p>${r.review ? "Worth a follow-up" : "Routine support"} · ${pct(r.threshold, 0)} review point</p>${r.prior ? `<p>Same account with ${esc(r.prior.family)} · ${pct(r.prior.probability)}</p>` : ""}<small>This is an estimate based on similar accounts. A customer can still choose differently.</small>
 <div class="rule"></div><div class="spread"><small>Monthly bill</small><strong>${money(r.input.MonthlyCharges, 2)}</strong></div>
 <div class="spread"><small>Time with company</small><strong>${r.input.tenure} months</strong></div><div class="spread"><small>Contract</small><strong>${r.input.Contract}</strong></div>
 </section>
 <section class="card padded"><h2>What you can do</h2><ol>${r.recommendations.map((v) => `<li>${esc(v)}</li>`).join("")}</ol><small>These ideas follow simple rules. Ask the customer what would help.</small></section>
 <div class="row">${btn("models", "Change model", "layers")}${btn("exportOne", "Export", "download")}${btn("forget", "Clear result", "trash-2")}</div></div>
 <section class="card padded"><h2>What influenced this score? ${tip("SHAP units", "The baseline plus all contributions gives the calibrated log odds. Positive terms raise the score. These are associations, not evidence of cause.")}</h2><p>Longer bars have more influence. Red raises the estimate and green lowers it.</p>
 <div class="axis"><span>← Lower risk</span><span>Higher risk →</span></div>${bars.slice(0, 6).join("")}
 <details><summary>All remaining factors</summary>${bars.slice(6).join("")}</details>
 <small>${esc(r.shap.method)} · Contributions in log odds · Starting value ${r.shap.base_log_odds.toFixed(3)}</small>
 </section></div>`
  );
}
export function simulate() {
  const r = S.last;
  modal(
    "What-if simulator",
    `<p>Try another plan or price. Previous bills and time with the company stay the same.</p>
 <form id="scenario"><div class="two">${["Contract", "MonthlyCharges", "PaperlessBilling", "PaymentMethod", ...(r.input.InternetService === "No" ? [] : ["TechSupport", "OnlineSecurity"])].map((k) => control(k, r.input)).join("")}</div>
 <button class="primary">Run simulation</button><div id="sim-result" role="status"></div></form>
 <p>This compares estimates. It cannot tell you whether an offer would work. Your original result stays the same.</p>`,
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
