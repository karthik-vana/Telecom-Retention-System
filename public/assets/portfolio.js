import {
  state as S,
  $,
  esc,
  field,
  icon,
  btn,
  link,
  heading,
  metric,
  pct,
  money,
  sum,
  exposure,
  tip,
  bands,
  options,
  empty,
  badge,
  table,
  modal,
} from "./shared.js";
const segments = {
  tenure: ["0–5", "6–11", "12–23", "24–35", "36–47", "48–59", "60–72"],
  Contract: ["Month-to-month", "One year", "Two year"],
  InternetService: ["DSL", "Fiber optic", "No"],
};
const segment = (r) =>
  S.group === "tenure"
    ? segments.tenure[
        [6, 12, 24, 36, 48, 60, 73].findIndex((x) => r.input.tenure < x)
      ]
    : r.input[S.group];
const legend = (risk) =>
  `<span class="key"><i class="${risk}"></i>${risk}</span>`;
const label = {
  tenure: "Months on plan",
  Contract: "Contract",
  InternetService: "Internet service",
};
const counts = (rows) =>
  bands.map((r) => rows.filter((x) => x.risk === r).length);
function columns() {
  const data = segments[S.group].map((name) =>
    counts(S.rows.filter((r) => segment(r) === name)),
  );
  const highest = Math.max(...data.map((c) => sum(c, (n) => n)));
  const step = Math.max(1, Math.ceil(highest / 4));
  const grid = [4, 3, 2, 1, 0]
    .map((i) => `<div class="line"><span>${i * step}</span></div>`)
    .join("");
  const cols = data
    .map((c, i) => {
      let y = 100;
      const desc = bands.map((r, j) => r + " " + c[j]).join(", ");
      const name = segments[S.group][i];
      const rects = c
        .map((n, j) => {
          const h = (n * 100) / (step * 4);
          y -= h;
          return `<rect class="${bands[j]}" x="0" width="100" height="${h}" y="${y}"/>`;
        })
        .join("");
      return `<button class="column" aria-label="${name}, ${desc}. Show customers" data-act="segment" data-i="${i}" ${c.some(Boolean) ? "" : "disabled"}>
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${rects}</svg><span>${name}</span>
    <b class="bubble">${desc}</b></button>`;
    })
    .join("");
  return `<section class="card chart"><div class="spread"><h2>Risk by group</h2><select aria-label="Segment by" id="group">${Object.entries(
    label,
  )
    .map(
      ([k, v]) =>
        `<option value="${k}" ${S.group === k ? "selected" : ""}>${v}</option>`,
    )
    .join("")}</select></div>
 <div class="row legend">${bands.map(legend).join("")}</div>
 <div class="plot"><div class="gridlines">${grid}</div><div class="columns">${cols}</div></div></section>`;
}
function ring() {
  let offset = 0;
  const c = counts(S.rows);
  const rings = c
    .map((n, i) => {
      const amount = (100 * n) / S.rows.length;
      const d = amount === 100 ? 100 : Math.max(amount * 0.8, amount - 1.1);
      const arc = `<circle class="${bands[i]}" cx="90" cy="90" r="75" pathLength="100" stroke-dasharray="${d} ${100 - d}" stroke-dashoffset="${-offset}" />`;
      offset += amount;
      return n ? arc : "";
    })
    .join("");
  return `<section class="card chart"><div class="spread"><h2>Risk distribution ${tip("Risk bands", `Low is below ${pct(S.meta.threshold, 0)}. Watch starts there. High starts at 60%. Select a band to see accounts.`)}</h2></div>
 <div class="distribution"><div class="ring"><svg viewBox="0 0 180 180" aria-hidden="true">${rings}</svg><div><strong>${S.rows.length.toLocaleString()}</strong><small>Customers</small></div></div>
 <div class="ringlegend">${c.map((n, i) => `<button data-act="band" data-risk="${bands[i]}" ${n ? "" : "disabled"}>${legend(bands[i])}<strong>${n}</strong><small>${pct(n / S.rows.length, 0)}</small></button>`).join("")}</div></div></section>`;
}
export function overview() {
  const total = S.rows.length;
  const review = S.rows.filter((r) => r.review);
  const high = review.filter((r) => r.risk === "High").length;
  return (
    `<section class="hero"><div class="eyebrow">${icon("radio")} Telecom retention</div>
    <h1>Who might leave?</h1>
    <p>Spot customers at risk and see how to help.</p>
    <div class="row">${link("predict", "Check a customer", "user-round", "primary")}${link("import", "Import CSV", "upload")}</div></section>` +
    `<section class="metrics" aria-label="Portfolio summary">
 ${metric("Customers", total.toLocaleString(), S.demo ? "IBM sample profiles" : "Imported profiles", "users")}
 ${metric("Average risk", pct(sum(S.rows, (r) => r.probability) / total), "Chance of leaving", "chart-no-axes-combined", "blue")}
 ${metric("Needs review", review.length, `${high} high risk · ${review.length - high} on watch`, "triangle-alert", "coral")}
 ${metric(`Revenue at risk ${tip("Exposure calculation", "Sum of monthly charges multiplied by predicted risk and selected billing months. This is a planning scenario.")}`, money(sum(S.rows, exposure)), `<button class="text" data-act="assumptions">${S.cost.months}-month estimate ${icon("sliders-horizontal")}</button>`, "circle-dollar-sign", "green")}
 </section><div class="charts">${columns()}${ring()}</div>
 <section class="card"><div class="panelhead"><div><h2>Priority customers</h2><p>Customers most likely to leave appear first</p></div>${link("customers", "View all " + icon("arrow-right"), "", "text")}</div>${queue([...S.rows].sort(by.risk).slice(0, 5), false)}</section>`
  );
}
const by = {
  risk: (a, b) => b.probability - a.probability,
  charge: (a, b) => b.input.MonthlyCharges - a.input.MonthlyCharges,
  value: (a, b) => exposure(b) - exposure(a),
  name: (a, b) => a.input.customerID.localeCompare(b.input.customerID),
  tenure: (a, b) => a.input.tenure - b.input.tenure,
  low: (a, b) => a.probability - b.probability,
};
export function visible() {
  const f = S.filter;
  return S.rows
    .filter(
      (r) =>
        (!f.risk || r.risk === f.risk) &&
        (!f.contract || r.input.Contract === f.contract) &&
        (!f.segment || segment(r) === f.segment) &&
        r.input.customerID.toLowerCase().includes(f.query.toLowerCase().trim()),
    )
    .sort(by[f.order]);
}
function queue(rows, checks) {
  const headers = [
    "Customer",
    "Churn risk",
    "Band",
    "Contract",
    "Time on plan",
    "Monthly bill",
    "Exposure",
  ];
  if (checks) headers.unshift("Compare");
  return table(
    headers,
    rows.map((r) => {
      const id = esc(r.input.customerID);
      const cells = [
        btn(
          "profile",
          id + icon("arrow-up-right"),
          "",
          "text customer",
          `data-id="${id}"`,
        ),
        `<span class="risknum">${pct(r.probability)}</span>`,
        badge(r),
        r.input.Contract,
        r.input.tenure + " mo",
        money(r.input.MonthlyCharges, 2),
        money(exposure(r), 2),
      ];
      if (checks)
        cells.unshift(
          `<input type="checkbox" aria-label="Compare ${id}" data-select="${id}" ${S.selected.includes(r) ? "checked" : ""}>`,
        );
      return cells;
    }),
    "Customer risk scores",
  );
}
export function customers() {
  const f = S.filter;
  return (
    heading(
      "Customers",
      "Select a customer code to see why they may leave or try a different plan.",
      btn("export", "Export", "download") +
        btn(
          "compare",
          "Compare (" + S.selected.length + ")",
          "arrow-left-right",
          "primary",
          'id="compare" ' + (S.selected.length === 2 ? "" : "disabled"),
        ),
    ) +
    `<section class="card"><div class="filters">
 <label class="search">${icon("search")}<input type="search" id="query" value="${esc(f.query)}" aria-label="Search customer reference" placeholder="Search reference"></label>
 <select aria-label="Risk band" id="risk"><option value="">All risk levels</option>${options(bands, f.risk)}</select>
 <select aria-label="Contract filter" id="contract"><option value="">All contracts</option>${options(S.meta.choices.Contract, f.contract)}</select>
 <select aria-label="Sort customers" id="order">${Object.entries({
   risk: "Highest risk",
   low: "Lowest risk",
   value: "Highest exposure",
   charge: "Highest bill",
   tenure: "Shortest tenure",
   name: "Reference A–Z",
 })
   .map(
     ([key, text]) =>
       `<option value="${key}" ${f.order === key ? "selected" : ""}>${text}</option>`,
   )
   .join("")}</select>
 ${btn("resetFilters", "Reset", "", "text")}</div>
 ${f.segment ? `<p class="inset">${label[S.group]} · ${f.segment}</p>` : ""}<div id="list">${list()}</div></section>`
  );
}
export function list() {
  const rows = visible(),
    p = S.filter.page,
    start = (p - 1) * 12;
  if (!rows.length)
    return empty(
      "No matches",
      "Try a different reference or clear the filters.",
      btn("resetFilters", "Clear filters"),
    );
  return `<div class="panelnote" role="status">${rows.length} matches · Select two profiles to compare.</div>${queue(rows.slice(start, start + 12), true)}
 <div class="panelhead"><span>${start + 1}–${Math.min(rows.length, start + 12)} of ${rows.length}</span><div class="row">${btn("prev", "Previous", "chevron-left", "secondary", p === 1 ? "disabled" : "")}${btn("next", "Next" + icon("chevron-right"), "", "secondary", start + 12 >= rows.length ? "disabled" : "")}</div></div>`;
}
export function filter(reset = {}, index) {
  S.filter = {
    risk: "",
    contract: "",
    order: "risk",
    query: "",
    page: 1,
    segment: index == null ? "" : segments[S.group][index],
    ...reset,
  };
}
export function compare() {
  const [a, b] = S.selected;
  modal(
    "Customer comparison",
    table(
      ["Measure", esc(a.input.customerID), esc(b.input.customerID)],
      [
        ["Churn risk", pct(a.probability), pct(b.probability)],
        ["Exposure", money(exposure(a), 2), money(exposure(b), 2)],
        ...S.meta.fields.map((k) => [
          field(k),
          esc(a.input[k]),
          esc(b.input[k]),
        ]),
      ],
      "Profile comparison",
    ),
    true,
  );
}
export function assumptions() {
  const fields = [
    ["months", "Billing months", 1, 12],
    ["contact", "Cost per contact ($)", 0, 10000],
    ["success", "Assumed save rate (%)", 0, 100],
    ["margin", "Gross margin (%)", 0, 100],
  ];
  modal(
    "Retention economics",
    `<p>These assumptions apply to this tab. Review includes Watch and High profiles.</p>
 <form id="settings"><div class="two">${fields.map(([k, l, min, max]) => `<label>${l}<input type="number" required name="${k}" min="${min}" max="${max}" step="${k === "months" ? 1 : 0.01}" value="${S.cost[k]}"></label>`).join("")}</div>
 <div id="estimate" aria-live="polite"></div><p>Exposure is probability × monthly bill × months, assuming one churn event. Scenario net is review exposure × margin × assumed save rate minus contact costs. No uplift was measured.</p>
 <button class="primary">Apply assumptions</button></form>`,
  );
  const form = $("#settings");
  const recalc = () => {
    if (!form.checkValidity()) {
      $("#estimate").textContent = "Check the amounts.";
      return;
    }
    const a = Object.fromEntries(
      [...new FormData(form)].map(([k, v]) => [k, Number(v)]),
    );
    const group = S.rows.filter((r) => r.review);
    const projected =
      sum(group, (r) => r.probability * r.input.MonthlyCharges) * a.months;
    const budget = group.length * a.contact;
    $("#estimate").innerHTML =
      `<div class="callout"><strong>${group.length} accounts for review</strong><div>Weighted exposure · ${money(projected, 2)}</div><div>Outreach cost · ${money(budget, 2)}</div><strong>Scenario net · ${money((projected * a.margin * a.success) / 10000 - budget, 2)}</strong></div>`;
    return a;
  };
  form.oninput = recalc;
  recalc();
  form.onsubmit = (e) => {
    e.preventDefault();
    S.cost = recalc();
    $("#dialog").close();
    window.dispatchEvent(new Event("rerender"));
  };
}
