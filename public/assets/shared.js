export const $ = (s, root = document) => root.querySelector(s);
export const esc = (v) =>
  String(v).replace(
    /[&<>"']/g,
    (k) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        k
      ],
  );
export const icon = (name) =>
  `<svg aria-hidden="true"><use href="/assets/icons.svg#${name}"/></svg>`;
export const btn = (
  action,
  name,
  symbol = "",
  style = "secondary",
  attrs = "",
) =>
  `<button type="button" data-act="${action}" class="${style}" ${attrs}>${symbol ? icon(symbol) : ""}${name}</button>`;
export const link = (path, name, symbol = "", style = "secondary") =>
  `<a data-nav href="/${path}" class="${style}">${symbol ? icon(symbol) : ""}${name}</a>`;
export const pct = (p, k = 1) => (p == null ? "—" : (p * 100).toFixed(k) + "%");
export const money = (n, k = 0) =>
  Number(n).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: k,
    maximumFractionDigits: k,
  });
export const field = (k) =>
  ({
    tenure: "Months as a customer",
    MonthlyCharges: "Monthly charges",
    TotalCharges: "Total charges",
    customerID: "Reference",
    probability: "Churn probability",
    InternetService: "Internet service",
    TechSupport: "Technical support",
    StreamingTV: "Streaming TV",
    MultipleLines: "Multiple lines",
  })[k] || k.replace(/([a-z])([A-Z])/g, (_, a, b) => a + " " + b.toLowerCase());
export const options = (items, value) =>
  items
    .map(
      (v) =>
        `<option ${v === value ? "selected" : ""} value="${esc(v)}">${esc(v)}</option>`,
    )
    .join("");
export const state = {
  meta: null,
  rows: [],
  demo: true,
  psi: null,
  latency: [],
  quality: null,
  outcomes: null,
  cost: { months: 1, contact: 12, success: 15, margin: 60 },
  filter: {
    risk: "",
    contract: "",
    segment: "",
    query: "",
    order: "risk",
    page: 1,
  },
  group: "tenure",
  last: null,
  selected: [],
  preview: null,
  file: null,
  epoch: 0,
  route: "",
  healthy: false,
};
export const bands = ["Low", "Watch", "High"];
export const badge = (r) => `<span class="badge ${r.risk}">${r.risk}</span>`;
export const sum = (rows, fn) => rows.reduce((n, r) => n + fn(r), 0);
export const exposure = (r) =>
  r.input.MonthlyCharges * r.probability * state.cost.months;
export const tip = (label, text) =>
  `<span class="tip"><button class="hint" aria-label="${label}" aria-description="${esc(text)}" type="button" data-act="tip">${icon("info")}</button><span role="tooltip">${esc(text)}</span></span>`;
export const heading = (title, sub, actions = "") =>
  `<div class="heading"><div><h1>${title}</h1><p>${sub}</p></div><div class="row">${actions}</div></div>`;
export const empty = (title, sub, action = "") =>
  `<div class="empty">${icon("layers")}<h3>${title}</h3><p>${sub}</p>${action}</div>`;
export const metric = (label, value, desc, symbol, tint = "purple") =>
  `<div class="card metric"><div class="row"><span class="tile ${tint}">${icon(symbol)}</span><h2>${label}</h2></div><strong>${value}</strong><small>${desc}</small></div>`;
export const table = (heads, rows, caption) =>
  `<div class="scroll" role="region" tabindex="0" aria-label="${esc(caption)}"><table><thead><tr>${heads.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows.map((line) => `<tr>${line.map((v) => `<td>${v}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
export function modal(title, body, wide = false) {
  const d = $("#dialog");
  d.className = wide ? "wide" : "";
  d.innerHTML = `<div class="modalhead"><h2 id="dialog-title">${title}</h2>${btn("close", "", "x", "icon", 'aria-label="Close dialog"')}</div><div class="modalbody">${body}</div>`;
  if (!d.open) d.showModal();
  d.scrollTop = 0;
}
let timeout;
export function notify(message) {
  clearTimeout(timeout);
  $("#notice").textContent = message;
  timeout = setTimeout(() => ($("#notice").textContent = ""), 4800);
}
export async function api(path, body, model = state.meta?.model || "lr") {
  const csv = body instanceof Blob;
  const start = performance.now();
  const init =
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": csv ? "text/csv" : "application/json" },
          body: csv ? body : JSON.stringify(body),
        };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  let res, data;
  try {
    res = await fetch(
      path + (model === "lr" ? "" : "?model=" + encodeURIComponent(model)),
      {
        ...init,
        signal: controller.signal,
        cache: "no-store",
      },
    );
    data = await res.json();
  } catch {
    throw new Error(
      "Cannot reach the service. Check the connection and retry.",
    );
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok || !data.ok)
    throw Object.assign(
      new Error(data.error?.message || "Request failed. Please retry."),
      data.error,
    );
  if (
    model === state.meta?.model &&
    (path === "/api/predict" || path === "/api/batch")
  ) {
    state.latency.push(performance.now() - start);
    state.latency = state.latency.slice(-100);
  }
  return data;
}
export const issues = (errors) =>
  table(
    ["Row", "Field", "Correction"],
    errors
      .slice(0, 30)
      .flatMap((e) =>
        Object.entries(e.fields).map(([f, m]) => [
          e.row,
          esc(field(f)),
          esc(m),
        ]),
      ),
    "CSV corrections",
  );
export function errorBlock(e) {
  return `<div class="alert" role="alert">${esc(e.message)} ${Object.entries(
    e.fields || {},
  )
    .map(([k, v]) => `<div>${esc(field(k))} · ${esc(v)}</div>`)
    .join("")}</div>${e.rows?.length ? issues(e.rows) : ""}`;
}
export function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.download = name;
  a.href = url;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
export function csv(name, rows) {
  const escapeCell = (value) => {
    let v = String(value);
    if (typeof value === "string" && /^[\s]*[+=@\-]/.test(v)) v = "'" + v;
    return '"' + v.replaceAll('"', '""') + '"';
  };
  download(
    name + ".csv",
    rows.map((r) => r.map(escapeCell).join(",")).join("\r\n") + "\r\n",
    "text/csv;charset=utf-8",
  );
}
export function exportRows(rows) {
  const headers = state.meta.headers;
  csv("risk-scores", [
    [
      ...headers,
      "probability",
      "risk",
      "review",
      "version",
      "exposure_USD",
      "months",
    ],
    ...rows.map((r) => [
      ...headers.map((k) => r.input[k] ?? ""),
      r.probability,
      r.risk,
      r.review,
      r.version,
      exposure(r).toFixed(2),
      state.cost.months,
    ]),
  ]);
}
export function labelsTemplate(rows) {
  csv("outcomes", [
    ["customerID", "version", "probability", "actual"],
    ...rows.map((r) => [r.input.customerID, r.version, r.probability, ""]),
  ]);
}
// Text-only PDF 1.4. Keep exports in this tab. Only printable ASCII enters text commands.
export function pdf(rows, source) {
  const safe = (s) =>
    String(s)
      .replace(/[^\x20-\x7e]/g, " ")
      .replace(/[\\()]/g, "\\$&");
  const pages = Math.ceil(rows.length / 36);
  const objects = [
    "",
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${pages} /Kids [${Array.from({ length: pages }, (_, i) => 4 + 2 * i + " 0 R").join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  const text = (x, y, size, s) =>
    `BT /F1 ${size} Tf ${x} ${y} Td (${safe(s)}) Tj ET\n`;
  for (let i = 0; i < pages; i++) {
    let content =
      "0.06 0.36 0.28 rg\n" +
      text(36, 793, 22, "RetainIQ   /   Customer review") +
      "0.10 0.20 0.16 rg\n";
    content += text(
      36,
      769,
      10,
      `${source}    |    ${state.meta.best.family}   ${state.meta.version}    |    ${rows.length} profiles    |    Review at ${pct(state.meta.threshold, 0)}`,
    );
    content += text(
      36,
      750,
      10,
      `Weighted exposure over ${state.cost.months} mo = ${money(sum(rows, exposure), 2)}. Scenario only. Human review required.`,
    );
    const cols = [36, 230, 320, 391, 472];
    ["Reference", "Contract", "Risk", "Monthly", "Exposure"].forEach(
      (v, j) => (content += text(cols[j], 718, 10, v)),
    );
    rows.slice(i * 36, (i + 1) * 36).forEach((r, k) => {
      const values = [
        r.input.customerID || "Individual",
        r.input.Contract,
        pct(r.probability),
        money(r.input.MonthlyCharges, 2),
        money(exposure(r), 2),
      ];
      values.forEach(
        (v, j) =>
          (content += text(
            cols[j],
            696 - 17 * k,
            j === 0 && v.length > 20 ? 5 : 9,
            v,
          )),
      );
    });
    if (rows.length === 1 && rows[0].shap) {
      content += text(36, 650, 12, "Model contributions in log odds");
      Object.entries(rows[0].shap.effects).forEach(
        ([k, v], j) =>
          (content += text(
            36,
            628 - j * 17,
            10,
            field(k) + "   " + v.toFixed(4),
          )),
      );
      rows[0].recommendations.forEach(
        (a, j) => (content += text(36, 300 - j * 20, 9, a)),
      );
    }
    content +=
      text(36, 42, 9, "Telecom Retention System  /  Karthik Vana") +
      text(490, 42, 9, `${i + 1} / ${pages}`);
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}endstream`,
    );
  }
  let file = "%PDF-1.4\n",
    xref = "xref\n0 " + objects.length + "\n0000000000 65535 f \n";
  for (let k = 1; k < objects.length; k++) {
    xref += String(file.length).padStart(10, "0") + " 00000 n \n";
    file += `${k} 0 obj\n${objects[k]}\nendobj\n`;
  }
  download(
    "retention-review.pdf",
    file +
      xref +
      `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${file.length}\n%%EOF\n`,
    "application/pdf",
  );
}
