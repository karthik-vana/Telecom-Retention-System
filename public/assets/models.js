import { state as S, $, api, esc, icon, modal, notify, pct } from "./shared.js";

const descriptions = {
  lr: "Best ranking in training checks. A simple, clear starting point.",
  rf: "Combines votes from many decision trees.",
  xgb: "Builds trees that learn from earlier mistakes.",
  lgbm: "Focuses on the most useful splits in the data.",
  cat: "Combines many small, balanced decision trees.",
};
export function chooser() {
  const models = S.meta.models;
  const best = (key) => Math.max(...models.map((m) => m[key]));
  modal(
    "Choose a prediction model",
    `<p>All five were tested on the same ${S.meta.test.n.toLocaleString()} customers. Accuracy counts all correct predictions. Recall counts how many people who left were flagged.</p>
 <div class="model-list">${models
   .map((m) => {
     const active = S.meta.model === m.id;
     const label =
       m.id === "lr"
         ? "Default"
         : m.accuracy === best("accuracy")
           ? "Highest accuracy"
           : m.recall === best("recall")
             ? "Highest recall"
             : "";
     return `<button type="button" data-act="switch" data-model="${m.id}" aria-pressed="${active}" class="choice">
 <span class="pick">${active ? icon("circle-check") : ""}</span>
 <span class="choice-title"><strong>${esc(m.family)}</strong> ${label ? `<span class="tag">${label}</span>` : ""}<small>${descriptions[m.id]}</small></span>
 <span class="stat">${pct(m.accuracy, 2)}<small>Accuracy</small></span><span class="stat">${pct(m.recall, 2)}<small>Recall</small></span>
 </button>`;
   })
   .join(
     "",
   )}</div><small>Choosing a model recalculates your current scores and clears outcome comparisons. Reloading returns to the default.</small><div id="progress" role="status"></div>`,
    true,
  );
}

// Commit a new model, customer scores and drift reference as one unit.
export async function changeModel(id, render, ping) {
  const dialog = $("#dialog");
  if (id === S.meta.model) {
    dialog.close();
    return;
  }
  const token = ++S.epoch;
  const indicator = $("#progress");
  indicator.textContent = "Updating scores…";
  const buttons = dialog.querySelectorAll(".choice");
  buttons.forEach((b) => (b.disabled = true));
  const last = S.last;
  const { headers } = S.meta;
  // Only values from the validated schema, which contains no CSV delimiters.
  const file = S.demo
    ? undefined
    : new Blob(
        [
          [
            headers.join(","),
            ...S.rows.map((r) => headers.map((k) => r.input[k]).join(",")),
          ].join("\r\n"),
        ],
        { type: "text/csv" },
      );
  try {
    const [meta, data, detail] = await Promise.all([
      api("/api/model", undefined, id),
      api(S.demo ? "/api/sample" : "/api/batch", file, id),
      last ? api("/api/predict", last.input, id) : null,
    ]);
    if (token !== S.epoch || !dialog.open || !indicator.isConnected) return;
    if (
      meta.model !== id ||
      !data.rows.length ||
      data.rows.length !== S.rows.length ||
      data.rows.some((r) => r.version !== meta.version) ||
      (detail && detail.version !== meta.version)
    )
      throw new Error(
        "Scores changed during the update. Reload and try again.",
      );
    const chosen = new Set(S.selected.map((r) => r.input.customerID));
    Object.assign(S, {
      meta,
      rows: data.rows,
      psi: data.psi,
      selected: data.rows.filter((r) => chosen.has(r.input.customerID)),
      last: detail
        ? {
            ...last,
            ...detail,
            prior: {
              family: S.meta.best.family,
              probability: last.probability,
            },
          }
        : null,
      outcomes: null,
      latency: [],
    });
    S.filter.page = 1;
    dialog.close();
    render(true);
    notify(meta.best.family + " selected. Scores updated.");
    // Scores are already committed. A background probe must never lock the UI.
    void ping();
  } finally {
    buttons.forEach((b) => (b.disabled = false));
    indicator.textContent = "";
  }
}
