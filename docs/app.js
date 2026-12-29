// Storefront Analytics front end. Charts are hand-written SVG; no libraries.
const $ = (s) => document.querySelector(s);
const NS = "http://www.w3.org/2000/svg";
const GROUPS = [
  ["Sales", [1, 2, 3, 4, 14]],
  ["Customers", [5, 6, 7, 8, 9]],
  ["Payments and returns", [10, 11]],
  ["Regions and products", [12, 13, 15]],
];
const state = { data: null, byId: {}, current: null };

// ------------------------------------------------------------------ formatting
const nf = new Intl.NumberFormat("en-IN");
function inr(v) {
  if (v >= 1e7) return `₹${(v / 1e7).toFixed(2)} Cr`;
  if (v >= 1e5) return `₹${(v / 1e5).toFixed(1)} L`;
  return `₹${nf.format(Math.round(v))}`;
}
const FMT = {
  inr, pct: (v) => `${v.toFixed(1)}%`, n: (v) => nf.format(v), rating: (v) => `${v.toFixed(2)} / 5`,
};
const fmt = (unit, v) => (v == null ? "–" : (FMT[unit] || String)(v));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pretty = (col) => col.replace(/_/g, " ").replace(/\bpct\b/, "%").replace(/^./, (c) => c.toUpperCase());

function cell(col, v) {
  if (v == null) return "–";
  if (typeof v !== "number") return esc(v);
  if (/revenue|profit|value|amount|spend|prev_month/.test(col)) return inr(v);
  if (/pct/.test(col)) return `${v.toFixed(1)}%`;
  if (/rating/.test(col)) return v.toFixed(2);
  return nf.format(v);
}

// ------------------------------------------------------------------ tooltip
const tip = $("#tip");
function showTip(e, html) {
  tip.innerHTML = html;
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  let x = e.clientX + 14, y = e.clientY + 14;
  if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14;
  if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14;
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
}
const hideTip = () => (tip.hidden = true);
const svg = (tag, attrs = {}, text) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text != null) n.textContent = text;
  return n;
};
function extraLines(row, skip) {
  const hide = ["rnk", "label", "pair", "product_name", "customer_id", ...skip];
  return Object.entries(row).filter(([k]) => !hide.includes(k))
    .map(([k, v]) => `${pretty(k)}: ${cell(k, v)}`).join("<br>");
}

// ------------------------------------------------------------------ charts
function barChart(el, q) {
  const c = q.chart;
  let rows = q.rows.filter((r) => r[c.y] != null);
  if (c.sort) rows = [...rows].sort((a, b) => b[c.y] - a[c.y]);
  const label = (r) => (c.labels ? c.labels[String(r[c.x])] : null) || String(r[c.x]);
  const W = Math.max(320, el.clientWidth);
  const narrow = W < 520;
  const longest = Math.max(...rows.map((r) => label(r).length));
  const labelW = Math.min(narrow ? W * 0.42 : W * 0.38, longest * 7.4 + 12);
  const valueW = 76, bar = 22, gap = 12, top = 4;
  const H = top + rows.length * (bar + gap);
  const max = Math.max(...rows.map((r) => r[c.y])) || 1;
  const plotW = W - labelW - valueW;
  const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${q.title}: bar chart` });
  s.append(svg("line", { class: "base", x1: labelW, x2: labelW, y1: 0, y2: H - gap / 2 }));
  rows.forEach((r, i) => {
    const y = top + i * (bar + gap);
    const w = Math.max(2, (r[c.y] / max) * plotW);
    const g = svg("g", { class: "row" });
    const t = svg("text", { x: labelW - 10, y: y + bar / 2 + 4, "text-anchor": "end", "font-size": narrow ? 12 : 13.5 },
      truncate(label(r), Math.floor((labelW - 12) / 6.6)));
    // 4px rounded data end, square at the baseline
    const r4 = Math.min(4, w / 2);
    const path = `M${labelW} ${y}H${labelW + w - r4}Q${labelW + w} ${y} ${labelW + w} ${y + r4}V${y + bar - r4}Q${labelW + w} ${y + bar} ${labelW + w - r4} ${y + bar}H${labelW}Z`;
    const b = svg("path", { class: "bar", d: path });
    const v = svg("text", { x: labelW + w + 8, y: y + bar / 2 + 4, "font-size": 13, "font-weight": 600 }, fmt(c.unit, r[c.y]));
    const hit = svg("rect", { class: "hit", x: 0, y: y - gap / 2, width: W, height: bar + gap });
    g.append(t, b, v, hit);
    hit.addEventListener("mousemove", (e) => showTip(e, `<b>${esc(label(r))}</b>${extraLines(r, [c.x])}`));
    hit.addEventListener("mouseleave", hideTip);
    s.append(g);
  });
  el.replaceChildren(s);
}

function truncate(s, n) { return s.length > n ? `${s.slice(0, n - 1)}…` : s; }

function niceTicks(max, count = 4) {
  const raw = max / count, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

function lineChart(el, q) {
  const c = q.chart, rows = q.rows;
  const W = Math.max(320, el.clientWidth), H = W < 520 ? 240 : 300;
  const L = 64, R = 70, T = 12, B = 30;
  const ticks = niceTicks(Math.max(...rows.map((r) => r[c.y])));
  const ymax = ticks[ticks.length - 1];
  const x = (i) => L + (i / (rows.length - 1)) * (W - L - R);
  const y = (v) => T + (1 - v / ymax) * (H - T - B);
  const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${q.title}: line chart` });
  const grid = svg("g", { class: "grid" }), axis = svg("g", { class: "axis" });
  for (const t of ticks) {
    grid.append(svg("line", { x1: L, x2: W - R, y1: y(t), y2: y(t) }));
    axis.append(svg("text", { x: L - 8, y: y(t) + 4, "text-anchor": "end" }, t === 0 ? "0" : inr(t)));
  }
  const every = W < 520 ? 6 : 3;
  rows.forEach((r, i) => {
    if (i % every === 0) axis.append(svg("text", { x: x(i), y: H - 8, "text-anchor": "middle" }, monthLabel(r[c.x])));
  });
  s.append(grid, axis);
  s.append(svg("path", { class: "line", d: rows.map((r, i) => `${i ? "L" : "M"}${x(i)} ${y(r[c.y])}`).join("") }));
  const last = rows[rows.length - 1], li = rows.length - 1;
  s.append(svg("circle", { class: "dot", cx: x(li), cy: y(last[c.y]), r: 5 }));
  s.append(svg("text", { x: x(li) + 9, y: y(last[c.y]) + 4, "font-size": 13, "font-weight": 600 }, inr(last[c.y])));
  const cross = svg("line", { class: "cross", y1: T, y2: H - B, visibility: "hidden" });
  const dot = svg("circle", { class: "dot", r: 5, visibility: "hidden" });
  s.append(cross, dot);
  const hit = svg("rect", { x: L, y: T, width: W - L - R, height: H - T - B, fill: "transparent" });
  hit.addEventListener("mousemove", (e) => {
    const box = s.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    const i = Math.max(0, Math.min(rows.length - 1, Math.round(((px - L) / (W - L - R)) * (rows.length - 1))));
    const r = rows[i];
    cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible");
    dot.setAttribute("cx", x(i)); dot.setAttribute("cy", y(r[c.y])); dot.setAttribute("visibility", "visible");
    const g = r.mom_growth_pct == null ? "" : `<br>${r.mom_growth_pct >= 0 ? "+" : ""}${r.mom_growth_pct}% on the month before`;
    showTip(e, `<b>${monthLabel(r[c.x], true)}</b>${inr(r[c.y])}${g}`);
  });
  hit.addEventListener("mouseleave", () => { cross.setAttribute("visibility", "hidden"); dot.setAttribute("visibility", "hidden"); hideTip(); });
  s.append(hit);
  el.replaceChildren(s);
}

function monthLabel(ym, long = false) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleString("en-IN", { month: long ? "long" : "short", year: long ? "numeric" : "2-digit" });
}

const RAMP = ["#F0F7F6", "#CDE7E3", "#93CBC1", "#4FA597", "#167A70", "#0B4F49"];
function cohortChart(el, q) {
  const rows = q.rows.filter((r) => r.m0 >= 5);
  const shade = (p) => RAMP[Math.min(RAMP.length - 1, Math.floor(p / 12.5))];
  const head = `<tr><th>First order</th><th>Customers</th><th>Month 1</th><th>Month 2</th><th>Month 3</th></tr>`;
  const body = rows.map((r) => {
    const cells = ["m1", "m2", "m3"].map((k) => {
      const p = (100 * r[k]) / r.m0, bg = shade(p), dark = RAMP.indexOf(bg) >= 3;
      return `<td style="background:${bg};color:${dark ? "#fff" : "var(--ink)"}" title="${r[k]} of ${r.m0} customers">${p.toFixed(0)}%</td>`;
    }).join("");
    return `<tr><th>${monthLabel(r.cohort)}</th><td>${r.m0}</td>${cells}</tr>`;
  }).join("");
  el.innerHTML = `<div class="table-wrap" style="border:0"><table class="heat">${head}${body}</table></div>
    <p class="heat-legend">Share of each month's new customers who ordered again 1, 2 and 3 months later. Darker means more came back. Cohorts with fewer than 5 customers are left out.</p>`;
}

function statChart(el, q) {
  const r = q.rows[0];
  el.innerHTML = `<div class="stat-big">${r.repeat_rate_pct.toFixed(1)}%</div>
    <p class="stat-sub">${nf.format(r.repeat_customers)} of ${nf.format(r.buying_customers)} buying customers placed more than one order.</p>
    <div class="meter" role="img" aria-label="${r.repeat_rate_pct}% repeat customers"><span style="width:${r.repeat_rate_pct}%"></span></div>`;
}

function kpiChart(el) {
  el.innerHTML = `<p class="stat-sub">These are the headline numbers at the top of the page. The query below produces all six in one pass over the <code>order_summary</code> view.</p>`;
}

const CHART = { bars: barChart, line: lineChart, cohort: cohortChart, stat: statChart, kpis: kpiChart };

// ------------------------------------------------------------------ SQL highlighting
const KW = /\b(SELECT|FROM|WHERE|GROUP|BY|ORDER|JOIN|LEFT|ON|AS|WITH|AND|OR|IN|CASE|WHEN|THEN|ELSE|END|LIMIT|DESC|ASC|OVER|PARTITION|DISTINCT|NOT|NULL|IS|HAVING|UNION|ALL|INNER|RECURSIVE|CAST|INT|BETWEEN|LIKE)\b/gi;
const FN = /\b(COUNT|SUM|AVG|MIN|MAX|ROUND|LAG|LEAD|RANK|DENSE_RANK|ROW_NUMBER|NTILE|COALESCE|julianday|strftime|substr)\b(?=\s*\()/gi;
function highlight(sql) {
  return sql.split("\n").map((line) => {
    const ci = line.indexOf("--");
    const code = ci >= 0 ? line.slice(0, ci) : line, com = ci >= 0 ? line.slice(ci) : "";
    const parts = code.split(/('[^']*')/);
    const h = parts.map((p, i) => i % 2 ? `<span class="str">${esc(p)}</span>` :
      esc(p).replace(FN, '<span class="fn">$1</span>').replace(KW, '<span class="kw">$1</span>').replace(/\b(\d+(\.\d+)?)\b/g, '<span class="num">$1</span>')).join("");
    return h + (com ? `<span class="com">${esc(com)}</span>` : "");
  }).join("\n");
}

function dataTable(cols, rows) {
  const num = cols.map((c, i) => rows.some((r) => typeof (Array.isArray(r) ? r[i] : r[c]) === "number"));
  const th = cols.map((c, i) => `<th class="${num[i] ? "n" : ""}">${esc(pretty(c))}</th>`).join("");
  const tr = rows.map((r) => `<tr>${cols.map((c, i) => {
    const v = Array.isArray(r) ? r[i] : r[c];
    return `<td class="${num[i] ? "n" : ""}">${cell(c, v)}</td>`;
  }).join("")}</tr>`).join("");
  return `<thead><tr>${th}</tr></thead><tbody>${tr}</tbody>`;
}

// ------------------------------------------------------------------ page
function renderKpis(q) {
  const k = q.rows[0];
  const items = [[inr(k.total_revenue), "Revenue"], [inr(k.total_profit), "Profit"], [`${k.profit_margin_pct}%`, "Profit margin"],
    [nf.format(k.total_orders), "Completed orders"], [nf.format(k.active_customers), "Buying customers"], [inr(k.avg_order_value), "Average order"]];
  $("#kpis").innerHTML = items.map(([v, l]) => `<div class="kpi"><div class="v">${v}</div><div class="l">${l}</div></div>`).join("");
}

function renderNav() {
  const list = $("#qlist"), sel = $("#qselect");
  for (const [name, ids] of GROUPS) {
    const g = document.createElement("div");
    g.className = "qgroup";
    g.innerHTML = `<h3>${name}</h3>`;
    const og = document.createElement("optgroup");
    og.label = name;
    for (const id of ids) {
      const q = state.byId[id];
      if (!q) continue;
      const b = document.createElement("button");
      b.className = "qbtn";
      b.dataset.id = id;
      b.innerHTML = `<span>Q${id}</span><span>${esc(q.title)}</span>`;
      b.addEventListener("click", () => select(id, true));
      g.append(b);
      og.append(new Option(`Q${id}. ${q.title}`, id));
    }
    list.append(g);
    sel.append(og);
  }
  sel.addEventListener("change", () => select(Number(sel.value), true));
}

function select(id, focus = false) {
  const q = state.byId[id];
  if (!q) return;
  state.current = q;
  history.replaceState(null, "", `#q${id}`);
  document.querySelectorAll(".qbtn").forEach((b) => b.setAttribute("aria-current", String(Number(b.dataset.id) === id)));
  $("#qselect").value = id;
  $("#qnum").textContent = `Question ${id} of 15`;
  $("#qtech").textContent = q.technique;
  $("#qtitle").textContent = q.title;
  $("#qinsight").textContent = q.insight;
  $("#qsql").innerHTML = highlight(q.sql);
  $("#qtable").className = "data";
  $("#qtable").innerHTML = dataTable(q.columns, q.rows);
  drawChart();
  if (focus && innerWidth < 960) $("#question").scrollIntoView({ block: "start" });
}

function drawChart() {
  const q = state.current;
  if (q) (CHART[q.chart.type] || (() => {}))($("#chart"), q);
}

function tabs() {
  const pairs = [["#tab-sql", "#pane-sql"], ["#tab-table", "#pane-table"]];
  for (const [t, p] of pairs) {
    $(t).addEventListener("click", () => {
      for (const [t2, p2] of pairs) { $(t2).setAttribute("aria-selected", String(t2 === t)); $(p2).hidden = p2 !== p; }
    });
  }
  $("#copySql").addEventListener("click", async () => {
    await navigator.clipboard?.writeText(state.current.sql);
    $("#copySql").textContent = "Copied";
    setTimeout(() => ($("#copySql").textContent = "Copy"), 1500);
  });
  $("#editSql").addEventListener("click", () => {
    $("#sqlInput").value = state.current.sql;
    $("#playground").scrollIntoView();
    $("#sqlInput").focus();
  });
}

function renderSchema(schema) {
  $("#schema").innerHTML = schema.map((t) => `<details><summary>${esc(t.table)} <span>${nf.format(t.rows)} rows</span></summary>
    <p>${t.columns.map(esc).join(", ")}</p></details>`).join("");
}

// The playground runs SQLite in the browser (sql.js in a Web Worker), so there's no server to wake up.
let worker = null, workerLoaded = false, nextId = 0;
const pending = new Map();
function startWorker() {
  worker = new Worker("sql-worker.js");
  workerLoaded = false;
  worker.onmessage = ({ data }) => {
    if (data.ready) { workerLoaded = true; return; } const p = pending.get(data.id); if (p) { pending.delete(data.id); p(data); } };
}
function sqlQuery(sql) {
  if (!worker) startWorker();
  const id = ++nextId;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      // A runaway query (say, an endless recursive CTE) would block the worker, so replace it.
      pending.delete(id); worker.terminate(); worker = null;
      resolve({ error: "That query took longer than 2 seconds and was stopped." });
    }, workerLoaded ? 2000 : 15000); // a fresh worker first has to load the database
    pending.set(id, (d) => { clearTimeout(timer); resolve(d); });
    worker.postMessage({ id, sql });
  });
}

async function runQuery() {
  const btn = $("#runSql"), status = $("#pgStatus"), out = $("#pgOut");
  btn.disabled = true;
  status.className = "pg-status";
  status.textContent = "Running…";
  try {
    const d = await sqlQuery($("#sqlInput").value);
    if (d.error) throw new Error(d.error);
    status.textContent = `${nf.format(d.rows.length)}${d.truncated ? "+" : ""} row${d.rows.length === 1 ? "" : "s"} in ${d.ms} ms${d.truncated ? ". Showing the first 200." : ""}`;
    out.innerHTML = d.columns.length ? `<table class="data">${dataTable(d.columns, d.rows)}</table>` : "";
  } catch (e) {
    status.className = "pg-status err";
    status.textContent = e.message;
    out.innerHTML = "";
  } finally {
    btn.disabled = false;
  }
}

async function init() {
  const r = await fetch("data.json");
  state.data = await r.json();
  for (const q of state.data.questions) state.byId[q.id] = q;
  renderKpis(state.byId[1]);
  renderNav();
  renderSchema(state.data.schema);
  tabs();
  const m = location.hash.match(/^#q(\d+)$/);
  select(m ? Number(m[1]) : 2);
  $("#runSql").addEventListener("click", runQuery);
  $("#sqlInput").addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") runQuery(); });
  let t;
  addEventListener("resize", () => { clearTimeout(t); t = setTimeout(drawChart, 120); });
}

init();
startWorker(); // start loading the database in the background
