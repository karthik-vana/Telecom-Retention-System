import { chooser, changeModel } from "./models.js";
import {
  state as S,
  $,
  icon,
  btn,
  link,
  modal,
  notify,
  api,
  csv,
  pdf,
  labelsTemplate,
  exportRows,
  errorBlock,
} from "./shared.js";
import {
  overview,
  customers,
  list,
  filter,
  visible,
  compare,
  assumptions,
} from "./portfolio.js";
import {
  prediction,
  detail,
  dependencies,
  inspect,
  fill,
  simulate,
  changed,
  step,
  proceed,
} from "./predict.js";
import { upload, monitor, about, readFile, errorCSV } from "./monitor.js";
const routes = {
  overview: ["Overview", "layout-dashboard", overview],
  customers: ["Customers", "users", customers],
  predict: ["Check risk", "scan-line", prediction],
  import: ["Import CSV", "file-up", upload],
  results: ["Last result", "clipboard-list", detail],
  monitor: ["Monitoring", "activity", monitor],
  about: ["About", "book-open", about],
};
const dialog = $("#dialog");
const main = $("#main");
const menu = $("#menu");
const rail = $("#rail");
let busy = false;
function nav() {
  const links = (keys) =>
    keys.map((k) => link(k, routes[k][0], routes[k][1], "navlink")).join("");
  $("#nav").innerHTML =
    `<h2>Workspace</h2>${links(["overview", "customers", "predict", "import", "results"])}<h2>Insights</h2>${links(["monitor", "about"])}${btn("assumptions", "Cost settings", "sliders-horizontal", "navlink")}`;
}
function drawer(open) {
  rail.classList.toggle("open", open);
  menu.setAttribute("aria-expanded", String(open));
  $("#shade").hidden = !open;
  $("#workspace").inert = open;
  if (open) $("#close-nav").focus();
  else if (menu.offsetWidth) menu.focus();
}
menu.onclick = () => drawer(true);
$("#close-nav").onclick = $("#shade").onclick = () => drawer(false);
window.addEventListener("resize", () => {
  if (!menu.offsetWidth && rail.classList.contains("open")) drawer(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    document
      .querySelectorAll(".tip.open")
      .forEach((t) => t.classList.remove("open"));
    if (rail.classList.contains("open")) drawer(false);
  }
  if (e.key === "Tab" && rail.classList.contains("open")) {
    const links = [...rail.querySelectorAll("button,a")];
    const first = links[0],
      last = links.at(-1);
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    }
    if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
});
function render(keepForm = false) {
  if (!S.meta || !S.rows.length) return;
  S.epoch++;
  const k = location.pathname.slice(1) || "overview";
  S.route = Object.hasOwn(routes, k) ? k : "overview";
  const [title, , view] = routes[S.route];
  document.title = title + " · RetainIQ";
  $("#current").textContent = title;
  const model = $("#model");
  model.hidden = false;
  model.innerHTML =
    icon("layers") +
    '<span class="model-prefix">Model </span>' +
    S.meta.best.family +
    icon("chevron-down");
  model.setAttribute(
    "aria-label",
    "Model " + S.meta.best.family + ". Choose prediction model",
  );
  $("#dataset").setAttribute(
    "aria-label",
    S.demo ? "Sample data" : "Imported data",
  );
  $("#dataset").innerHTML =
    icon("database") +
    "<span>" +
    (S.demo ? "Sample data" : "Imported data") +
    "</span>" +
    icon("chevron-down");
  document
    .querySelectorAll(".navlink[href]")
    .forEach((a) =>
      a.pathname === "/" + S.route
        ? a.setAttribute("aria-current", "page")
        : a.removeAttribute("aria-current"),
    );
  if (keepForm && S.route === "predict" && $("#profile")) {
    $("#form-model").textContent = S.meta.best.family;
    return;
  }
  main.innerHTML = view();
  if (S.route === "predict") dependencies($("#profile"));
}
function go(route, replace = false) {
  if (!S.meta) return;
  dialog.close();
  if (rail.classList.contains("open")) drawer(false);
  if (route === "customers" && S.route !== "customers" && !replace) filter();
  if (route === "predict" && S.route !== "results") S.last = null;
  history[replace ? "replaceState" : "pushState"](null, "", "/" + route);
  render();
  main.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
function setRows(data, demo) {
  if (!data.rows.length || data.rows.some((r) => r.version !== S.meta.version))
    throw new Error("Model version changed. Reload and try again.");
  Object.assign(S, {
    demo,
    rows: data.rows,
    psi: data.psi,
    selected: [],
    last: null,
    file: null,
    preview: null,
    outcomes: null,
  });
  if (demo) S.quality = null;
  filter();
}
function source() {
  modal(
    "Portfolio source",
    `<p>${S.demo ? "Exploring 180 de-identified IBM development profiles with generated references. These are sample scores." : "Using " + S.rows.length + " imported profiles in this tab."}</p><p>Reloading clears customer data, scenarios and settings. Only use non-sensitive examples.</p><div class="row">${link("import", "Import CSV", "file-up", "primary")}${!S.demo ? btn("resetData", "Clear & use sample", "trash-2") : ""}${btn("export", "Export portfolio", "download")}</div>`,
  );
}
function help() {
  modal(
    "Getting started",
    `<ol><li>Explore the IBM sample or upload an anonymized CSV. Never enter personal data.</li><li>Select a chart bar or risk band to find matching customers. Open a reference for its breakdown.</li><li>Compare two customers or try a different contract in the simulator.</li><li>Adjust the cost assumptions before exporting. Open About for model tests and limits.</li></ol><div class="row">${link("predict", "Try a prediction", "scan-line", "primary")}${link("about", "About the models", "book-open")}</div>`,
  );
}
let pendingRows, exportSource;
function chooseExport(rows, label) {
  if (!rows.length) {
    notify("There are no matching profiles to export.");
    return;
  }
  pendingRows = rows;
  exportSource = label;
  modal(
    "Export " + rows.length + " profile" + (rows.length === 1 ? "" : "s"),
    `<p>${label} · Exports include aliases and model scores. Keep the downloaded file private.</p><div class="row">${btn("csv", "CSV data", "file-spreadsheet")}${btn("pdf", "PDF report", "file-text", "primary")}</div>`,
  );
}
dialog.onclose = () => {
  pendingRows = null;
  dialog.replaceChildren();
};
function refreshList() {
  if ($("#list")) $("#list").innerHTML = list();
}
let probe = 0;
async function ping() {
  const token = ++probe;
  const previous = S.meta;
  try {
    const d = await api("/health");
    if (S.meta !== previous || token !== probe) return;
    S.healthy =
      d.status === "ready" && (!S.meta || d.version === S.meta.version);
  } catch {
    if (S.meta !== previous || token !== probe) return;
    S.healthy = false;
  }
  S.checked = "Checked " + new Date().toLocaleTimeString();
  $("#status").textContent = S.healthy ? "System online" : "Check service";
  $(".dot").classList.toggle("online", S.healthy);
  if (S.route === "monitor" && $(".metrics")) {
    const cell = $(".metric");
    $("strong", cell).textContent = S.healthy ? "Ready" : "Unavailable";
    $("small", cell).textContent = S.checked;
  }
}
async function handle(action, b) {
  if (rail.classList.contains("open")) drawer(false);
  switch (action) {
    case "close":
      dialog.close();
      break;
    case "models":
      if ($("#score")?.disabled || S.processing) {
        notify("Please wait for the current request.");
        break;
      }
      chooser();
      break;
    case "switch":
      await changeModel(b.dataset.model, render, ping);
      break;
    case "back":
      step(-1);
      break;
    case "help":
      help();
      break;
    case "data":
      source();
      break;
    case "tip":
      b.parentElement.classList.toggle("open");
      break;
    case "assumptions":
      assumptions();
      break;
    case "export":
      chooseExport(
        !dialog.open && S.route === "customers" ? visible() : S.rows,
        S.demo ? "IBM sample" : "Imported portfolio",
      );
      break;
    case "exportOne":
      chooseExport([S.last], S.last.source);
      break;
    case "csv":
      exportRows(pendingRows);
      dialog.close();
      break;
    case "pdf":
      pdf(pendingRows, exportSource);
      dialog.close();
      break;
    case "labels":
      labelsTemplate(S.rows);
      break;
    case "errors":
      errorCSV();
      break;
    case "examples": {
      const d = await api("/api/sample");
      csv("sample-profiles", [
        S.meta.headers,
        ...d.rows.slice(0, 5).map((r) => S.meta.headers.map((k) => r.input[k])),
      ]);
      break;
    }
    case "resetData":
      setRows(await api("/api/sample"), true);
      go("overview");
      break;
    case "ping":
      await ping();
      break;
    case "segment":
    case "band":
      filter({ risk: b.dataset.risk || "" }, b.dataset.i);
      go("customers", true);
      break;
    case "resetFilters":
      filter();
      render();
      $("#query").focus();
      break;
    case "prev":
    case "next":
      S.filter.page += action === "next" ? 1 : -1;
      refreshList();
      $(".filters").scrollIntoView({ block: "start" });
      break;
    case "compare":
      compare();
      break;
    case "whatif":
      simulate();
      break;
    case "example":
      fill();
      break;
    case "clear":
      fill(null);
      break;
    case "forget":
      S.last = null;
      go("predict");
      break;
    case "profile":
      await inspect(
        S.rows.find((r) => r.input.customerID === b.dataset.id).input,
        go,
        S.demo ? "IBM sample" : "Imported portfolio",
      );
      break;
    case "analyze": {
      const token = ++S.epoch;
      const data = await api("/api/batch", S.file);
      if (token === S.epoch) {
        setRows(data, false);
        go("overview");
        notify("Analysis complete. Reloading will clear this portfolio.");
      }
      break;
    }
  }
}
document.addEventListener("click", async (e) => {
  const anchor = e.target.closest("a[data-nav]");
  if (anchor && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
    e.preventDefault();
    go(anchor.pathname.slice(1) || "overview");
    return;
  }
  const b = e.target.closest("[data-act]");
  document.querySelectorAll(".tip.open").forEach((t) => {
    if (!t.contains(e.target)) t.classList.remove("open");
  });
  if (!b || b.disabled || !S.meta) return;
  const action = b.dataset.act;
  const asyncAction = [
    "switch",
    "analyze",
    "profile",
    "ping",
    "examples",
    "resetData",
  ].includes(action);
  const changesData = asyncAction && !["ping", "examples"].includes(action);
  if (busy && (changesData || action === "models")) {
    notify("A request is still running. Please try again in a moment.");
    return;
  }
  const html = b.innerHTML;
  if (asyncAction) {
    if (changesData) busy = true;
    b.disabled = true;
    b.textContent = "Working…";
  }
  try {
    await handle(action, b);
  } catch (error) {
    if (action === "analyze" && $("#preview"))
      $("#preview").insertAdjacentHTML("afterbegin", errorBlock(error));
    else if (dialog.open)
      $(".modalbody").insertAdjacentHTML("afterbegin", errorBlock(error));
    else notify(error.message);
  } finally {
    if (asyncAction) {
      if (changesData) busy = false;
      b.disabled = false;
      b.innerHTML = html;
    }
  }
});
document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.id === "query") {
    S.filter.query = t.value;
    S.filter.page = 1;
    refreshList();
  }
  if (t.form?.id === "profile") changed();
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.id === "group") {
    S.group = t.value;
    render();
    $("#group").focus();
  }
  if (t.form?.id === "profile") {
    dependencies(t.form);
    changed();
  }
  if (["risk", "contract", "order"].includes(t.id)) {
    S.filter[t.id] = t.value;
    S.filter.page = 1;
    refreshList();
  }
  if (t.dataset.select) {
    const r = S.rows.find((x) => x.input.customerID === t.dataset.select);
    if (t.checked && S.selected.length >= 2) {
      t.checked = false;
      notify("Deselect a profile before adding another.");
      return;
    }
    S.selected = t.checked
      ? [...S.selected, r]
      : S.selected.filter((x) => x !== r);
    $("#compare").innerHTML =
      icon("arrow-left-right") + "Compare (" + S.selected.length + ")";
    $("#compare").disabled = S.selected.length !== 2;
  }
  if (t.id === "file" || t.id === "outcomes") {
    readFile(t.files[0], t.id === "outcomes");
    t.value = "";
  }
});
document.addEventListener("submit", (e) => {
  if (e.target.id !== "profile") return;
  e.preventDefault();
  if (!proceed(e.target)) return;
  const input = Object.fromEntries(new FormData(e.target));
  if (!input.customerID) delete input.customerID;
  inspect(input, go).catch((e) => notify(e.message));
});
window.addEventListener("popstate", () => {
  dialog.close();
  render();
});
window.addEventListener("rerender", () => {
  if (S.route !== "predict") render();
});
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
async function start() {
  nav();
  try {
    const [meta, data] = await Promise.all([
      api("/api/model"),
      api("/api/sample"),
    ]);
    S.meta = meta;
    setRows(data, true);
    render();
    await ping();
    setInterval(() => {
      if (!document.hidden) ping();
    }, 30000);
  } catch (e) {
    main.innerHTML =
      errorBlock(e) + '<a class="secondary" href="/">Retry loading</a>';
    $("#status").textContent = "Unavailable";
  }
}
start();
