/* =====================================================================
   Granulometria do Material Desmontado (ROM) — US Vale Verde
   Lê em tempo real a planilha Google Sheets (gviz) e renderiza os gráficos.
   Atualiza a cada acesso — sem servidor, sem build.
   ===================================================================== */

const SHEET_ID = "1YZ8g4pAOcfiktvysQvdlRwVcLvVnZrz_";
const GVIZ_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:json&headers=1`;
const CSV_URL  = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=0`;
const META_D80 = 400;

const C = {
  green: "#3C3F44",
  greenFill: "rgba(56,66,75,0.07)",
  neutral: "#B5121B",
  meta: "#c8c6c4",
  grid: "transparent",
  axis: "#C4C7CC",
  text: "#6c747b",
  ink: "#3C3F44",
};

const guideLinePlugin = {
  id: "guideLine",
  afterDraw(chart) {
    const active = chart.getActiveElements();
    if (!active.length) return;
    const a = active[0];
    const el = chart.getDatasetMeta(a.datasetIndex).data[a.index];
    if (!el) return;
    const ctx = chart.ctx;
    const horizontal = chart.options.indexAxis === "y";
    const area = chart.chartArea;
    ctx.save();
    ctx.beginPath();
    ctx.strokeStyle = "rgba(56,66,75,0.25)";
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    if (horizontal) { ctx.moveTo(area.left, el.y); ctx.lineTo(area.right, el.y); }
    else { ctx.moveTo(el.x, area.top); ctx.lineTo(el.x, area.bottom); }
    ctx.stroke();
    ctx.restore();
  },
};

const barValueLabelsPlugin = {
  id: "barValueLabels",
  afterDatasetsDraw(chart) {
    const { ctx, chartArea } = chart;
    ctx.save();
    ctx.beginPath();
    ctx.rect(chartArea.left, chartArea.top, chartArea.right - chartArea.left, chartArea.bottom - chartArea.top);
    ctx.clip();
    chart.data.datasets.forEach((dataset, datasetIndex) => {
      if (!dataset.showValueLabels || dataset.type === "line") return;
      const meta = chart.getDatasetMeta(datasetIndex);
      meta.data.forEach((bar, index) => {
        const value = dataset.data[index];
        if (value == null || !bar || !bar.width || !bar.height || Math.min(bar.width, bar.height) < 14) return;
        const fontSize = Math.max(8, Math.min(11, Math.floor(Math.min(bar.width, bar.height) / 3.2)));
        ctx.font = `700 ${fontSize}px Segoe UI, Arial, sans-serif`;
        const horizontal = chart.options.indexAxis === "y";
        const base = Number.isFinite(bar.base) ? bar.base : (horizontal ? chartArea.left : chartArea.bottom);
        const length = horizontal ? Math.abs(bar.x - base) : Math.abs(bar.y - base);
        const label = fmtInt(value);
        if (ctx.measureText(label).width > length - 6) return;
        const centerX = horizontal ? (bar.x + base) / 2 : bar.x;
        const centerY = horizontal ? bar.y : (bar.y + base) / 2;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#ffffff";
        ctx.shadowColor = "rgba(0,0,0,0.42)";
        ctx.shadowBlur = 2;
        ctx.shadowOffsetY = 1;
        ctx.fillText(label, centerX, centerY);
        ctx.shadowColor = "transparent";
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
      });
    });
    ctx.restore();
  },
};

const linePointLabelsPlugin = {
  id: "linePointLabels",
  afterDatasetsDraw(chart) {
    const { ctx, chartArea } = chart;
    const placed = [];
    const width = chartArea.right - chartArea.left;
    const density = width < 360 ? 3 : width < 500 ? 2 : width < 800 ? 1.5 : 1;
    ctx.save();
    ctx.beginPath();
    ctx.rect(chartArea.left, chartArea.top, chartArea.right - chartArea.left, chartArea.bottom - chartArea.top);
    ctx.clip();
    chart.data.datasets.forEach((dataset, datasetIndex) => {
      if (!dataset.showPointLabels || dataset.type === "bar") return;
      const meta = chart.getDatasetMeta(datasetIndex);
      const values = dataset.data.map((value) => Number(value));
      const valid = values.filter(Number.isFinite);
      const maxIndex = values.indexOf(Math.max(...valid));
      const minIndex = values.indexOf(Math.min(...valid));
      const lastIndex = values.length - 1;
      const candidates = meta.data.map((point, index) => ({ point, index, value: values[index] }))
        .filter(({ point, value }) => Number.isFinite(value) && point && Number.isFinite(point.x) && Number.isFinite(point.y))
        .map((candidate) => ({
          ...candidate,
          priority: [0, lastIndex, maxIndex, minIndex].includes(candidate.index) ? 3 : 1,
        }))
        .sort((a, b) => b.priority - a.priority || a.index - b.index);

      candidates.forEach(({ point, index, value, priority }) => {
        if (priority < 3 && index % density !== 0) return;
        const label = fmtNum(value, 0);
        const fontSize = width < 500 ? 8 : 9;
        ctx.font = `600 ${fontSize}px Segoe UI, Arial, sans-serif`;
        const labelWidth = ctx.measureText(label).width;
        const halfWidth = labelWidth / 2 + 2;
        const gap = 7;
        const positions = [
          { x: point.x, y: point.y - gap },
          { x: point.x, y: point.y + gap + fontSize },
          { x: point.x - halfWidth - 4, y: point.y - gap },
          { x: point.x + halfWidth + 4, y: point.y - gap },
        ];
        const pointSafe = { left: point.x - 5, right: point.x + 5, top: point.y - 5, bottom: point.y + 5 };
        const position = positions.find(({ x, y }) => {
          const box = { left: x - halfWidth - 3, right: x + halfWidth + 3, top: y - fontSize - 2, bottom: y + fontSize + 2 };
          return box.left >= chartArea.left && box.right <= chartArea.right && box.top >= chartArea.top && box.bottom <= chartArea.bottom &&
            !(box.left < pointSafe.right && box.right > pointSafe.left && box.top < pointSafe.bottom && box.bottom > pointSafe.top) &&
            !placed.some((other) => box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top);
        });
        if (!position) return;
        const { x, y } = position;
        const box = { left: x - halfWidth - 3, right: x + halfWidth + 3, top: y - fontSize - 2, bottom: y + fontSize + 2 };
        placed.push(box);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineWidth = 2;
        ctx.strokeStyle = "rgba(255,255,255,0.9)";
        ctx.fillStyle = C.ink;
        ctx.strokeText(label, x, y);
        ctx.fillText(label, x, y);
      });
    });
    ctx.restore();
  },
};

const norm = (s) =>
  (s || "").toString().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toUpperCase().replace(/\s+/g, " ").trim();

const fmtInt = (n) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(n || 0);
const fmtNum = (n, d = 0) =>
  new Intl.NumberFormat("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n || 0);

const escapeText = (s) => String(s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (s) => escapeText(s).replace(/"/g, "&quot;");

const parseDateCell = (v) => {
  if (!v) return null;
  const m = String(v).match(/Date\((\d+),(\d+),(\d+)/);
  if (!m) return null;
  return { y: +m[1], mo: +m[2] + 1, d: +m[3] };
};

let RECORDS = [];
let CHARTS = {};
let SEARCH_TERM = "";

async function loadSheet() {
  setStatus("loading", "Carregando dados da planilha…");
  let table;
  try {
    const res = await fetch(GVIZ_URL, { cache: "no-store" });
    if (!res.ok) throw new Error("gviz HTTP " + res.status);
    const txt = await res.text();
    table = parseGviz(txt);
  } catch (e) {
    console.warn("gviz falhou, tentando CSV:", e);
    try {
      const res = await fetch(CSV_URL, { cache: "no-store" });
      if (!res.ok) throw new Error("csv HTTP " + res.status);
      table = parseCsv(await res.text());
    } catch (e2) {
      setStatus("error", "Não foi possível acessar a planilha. Verifique se o link está público.");
      throw e2;
    }
  }
  RECORDS = buildRecords(table);
  if (!RECORDS.length) {
    setStatus("error", "Planilha acessada, mas nenhum registro encontrado.");
    return;
  }
  populateFilters();
  setStatus("ok", `${RECORDS.length} desmontes carregados.`);
  document.getElementById("last-update").textContent = "Atualizado em " + nowBR();
  render();
}

function parseGviz(txt) {
  const m = txt.match(/setResponse\((\{.*\})\);?\s*$/s);
  const json = JSON.parse(m ? m[1] : txt);
  return json.table;
}

function parseCsv(text) {
  const rows = csvToRows(text);
  const headers = rows.shift().map(norm);
  const cols = headers.map((label) => ({ id: label, label, type: "string" }));
  const tableRows = rows.map((r) => ({
    c: headers.map((h) => ({ v: r[headers.indexOf(h)] ?? null })),
  }));
  return { cols, rows: tableRows };
}

function csvToRows(text) {
  const out = [];
  let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else {
      if (ch === '"') q = true;
      else if (ch === ",") { row.push(cur); cur = ""; }
      else if (ch === "\n") { row.push(cur); out.push(row); row = []; cur = ""; }
      else if (ch === "\r") { /* skip */ }
      else cur += ch;
    }
  }
  if (cur !== "" || row.length) { row.push(cur); out.push(row); }
  return out;
}

function buildRecords(table) {
  const idx = {};
  table.cols.forEach((c, i) => { idx[norm(c.label)] = i; });

  const get = (key) => {
    const i = idx[key];
    return i === undefined ? -1 : i;
  };

  const f = {
    poligonal: get("POLIGONAL"),
    banco: get("BANCO"),
    data: get("DATA DO DESMONTE"),
    dia: get("DIA"),
    mes: get("MES"),
    ano: get("ANO"),
    massa: get("MASSA (T)"),
    d80: get("D80 (MM)"),
    meta: get("META D80 (MM)"),
    sph: get("SPH INDEX"),
    volume: get("VOLUME (M3)"),
    ore: get("GRUPO MINERIO"),
    oreCurve: get("CURVA MINERIO"),
  };

  const curveCols = [];
  table.cols.forEach((c, i) => {
    const lb = norm(c.label);
    const m = lb.match(/^D(\d{1,3})(?:\s*\(MM\))?$/);
    if (m) curveCols.push({ pct: +m[1], i });
  });

  const recs = [];
  for (const r of table.rows) {
    const cell = (i) => (i < 0 ? null : (r.c[i] && r.c[i].v != null ? r.c[i].v : null));
    const d80 = num(cell(f.d80));

    const dt = parseDateCell(cell(f.data));
    const ano = num(cell(f.ano)) || (dt ? dt.y : null);
    const mes = num(cell(f.mes)) || (dt ? dt.mo : null);

    const curve = {};
    for (const cc of curveCols) {
      const v = num(cell(cc.i));
      if (v != null) curve[cc.pct] = v;
    }
    if (!Object.keys(curve).length && d80 == null) continue;

    recs.push({
      poligonal: cell(f.poligonal),
      banco: num(cell(f.banco)),
      ano, mes, date: dt,
      massa: num(cell(f.massa)) || 0,
      volume: num(cell(f.volume)) || 0,
      d80: d80 ?? curve[80] ?? null,
      meta: num(cell(f.meta)) || META_D80,
      sph: num(cell(f.sph)),
      ore: String(cell(f.ore) ?? "").trim(),
      oreCurve: norm(cell(f.oreCurve)) === "SIM",
      curve,
    });
  }
  return recs;

  function num(v) {
    if (v == null || v === "") return null;
    const n = typeof v === "number" ? v : parseFloat(String(v).replace(",", "."));
    return isFinite(n) ? n : null;
  }
}

function populateFilters() {
  const years = [...new Set(RECORDS.map((r) => r.ano).filter(Boolean))].sort();
  const benches = [...new Set(RECORDS.map((r) => r.banco).filter((v) => v != null))].sort((a, b) => a - b);
  const plans = [...new Set(RECORDS.map((r) => r.poligonal).filter(Boolean))]
    .sort((a, b) => String(a).localeCompare(String(b)));

  const ySel = document.getElementById("filter-year");
  const mSel = document.getElementById("filter-month");
  const bSel = document.getElementById("filter-bench");
  const pSel = document.getElementById("filter-plan");

  ySel.innerHTML = `<option value="">Todos os anos</option>` +
    years.map((y) => `<option value="${y}">${y}</option>`).join("");
  mSel.innerHTML = `<option value="">Todos os meses</option>` +
    meses.map((m, i) => `<option value="${i + 1}">${m}</option>`).join("");
  bSel.innerHTML = `<option value="">Todos os bancos</option>` +
    benches.map((b) => `<option value="${b}">Banco ${fmtInt(b)}</option>`).join("");
  pSel.innerHTML = `<option value="">Todos os planos</option>` +
    plans.map((p) => `<option value="${escapeAttr(p)}">${escapeText(p)}</option>`).join("");

  [ySel, mSel, bSel, pSel].forEach((s) => (s.onchange = render));
  const search = document.getElementById("filter-search");
  if (search) search.oninput = () => { SEARCH_TERM = search.value.trim(); render(); };
  document.getElementById("filter-reset").onclick = () => {
    ySel.value = ""; mSel.value = ""; bSel.value = ""; pSel.value = "";
    SEARCH_TERM = "";
    if (search) search.value = "";
    render();
  };
}

function filtered() {
  const y = document.getElementById("filter-year").value;
  const mo = document.getElementById("filter-month").value;
  const b = document.getElementById("filter-bench").value;
  const p = document.getElementById("filter-plan").value;
  const q = norm(SEARCH_TERM);
  return RECORDS.filter((r) =>
    (!y || String(r.ano) === y) &&
    (!mo || String(r.mes) === mo) &&
    (!b || String(r.banco) === b) &&
    (!p || String(r.poligonal) === p) &&
    (!q || [r.poligonal, r.banco != null ? `Banco ${r.banco} Bco ${r.banco}` : "", r.ano, r.mes ? meses[r.mes - 1] : ""]
      .some((value) => norm(value).includes(q)))
  );
}

function availablePercentiles(data = RECORDS) {
  return [...new Set(
    data.flatMap((r) => Object.keys(r.curve || {}).map((pct) => +pct).filter(Number.isFinite))
  )].sort((a, b) => a - b);
}

function metricVals(data, pct) {
  return data.map((r) => r.curve[pct]).filter((v) => v != null);
}

function render() {
  const data = filtered();
  renderKpis(data);
  renderOre(data);
  renderOreCurve(data);
  renderCurve(data);
  renderHist(data);
  renderD80(data);
  renderBench(data);
  renderTrend(data);
  renderExtraCharts(data);
  updateActiveFilters();
}

const FILTER_DEFS = [
  { id: "filter-year", label: "Ano" },
  { id: "filter-month", label: "Mês", name: (v) => meses[+v - 1] },
  { id: "filter-bench", label: "Banco", name: (v) => "Bco " + fmtInt(+v) },
  { id: "filter-plan", label: "Plano" },
];

function updateActiveFilters() {
  const box = document.getElementById("active-filters");
  if (!box) return;
  const chips = [];
  FILTER_DEFS.forEach((f) => {
    const sel = document.getElementById(f.id);
    if (sel && sel.value) {
      const display = f.name ? f.name(sel.value) : sel.value;
      chips.push(
        `<button class="chip" data-id="${f.id}" type="button">` +
        `<span class="chip__k">${f.label}:</span> <span class="chip__v">${escapeText(display)}</span>` +
        `<span class="chip__x" aria-hidden="true">×</span></button>`
      );
    }
  });
  if (SEARCH_TERM) {
    chips.push(`<button class="chip" data-search="true" type="button"><span class="chip__k">Busca:</span> <span class="chip__v">${escapeText(SEARCH_TERM)}</span><span class="chip__x" aria-hidden="true">×</span></button>`);
  }
  box.innerHTML = chips.join("");
  box.style.display = chips.length ? "" : "none";
  box.querySelectorAll(".chip").forEach((btn) => {
    btn.onclick = () => {
      if (btn.dataset.search) {
        SEARCH_TERM = "";
        const search = document.getElementById("filter-search");
        if (search) search.value = "";
        render();
        return;
      }
      const s = document.getElementById(btn.dataset.id);
      if (s) s.value = "";
      render();
    };
  });
}

function renderKpis(data) {
  const d80s = data.map((r) => r.d80).filter((v) => v != null);
  const mean = d80s.length ? d80s.reduce((a, b) => a + b, 0) / d80s.length : 0;
  const conf = d80s.filter((v) => v <= META_D80).length;
  const mass = data.reduce((a, r) => a + (r.massa || 0), 0);

  document.getElementById("kpi-count").textContent = fmtInt(data.length);
  document.getElementById("kpi-count-hint").textContent =
    data.length ? `${fmtInt(data.length)} desmontes no filtro` : " ";
  document.getElementById("kpi-d80").textContent = fmtNum(mean, 0) + " mm";
  const confPct = d80s.length ? (conf / d80s.length) * 100 : 0;
  const confEl = document.getElementById("kpi-conf");
  confEl.textContent = fmtNum(confPct, 0) + "%";
  confEl.style.color = confPct >= 70 ? C.green : C.neutral;
  document.getElementById("kpi-conf-hint").textContent = `${fmtInt(conf)} de ${fmtInt(d80s.length)} dentro da meta`;
  document.getElementById("kpi-mass").textContent = fmtNum(mass / 1000, 0) + " kt";
  document.getElementById("kpi-mass-hint").textContent = fmtInt(mass) + " t desmontadas";
}

/* Minério desmontado: etapas com o mesmo "GRUPO MINÉRIO" viram uma barra (média do P80). */
function oreGroups(data) {
  const map = new Map();
  data.forEach((r) => {
    if (!r.ore || r.d80 == null || !r.ano) return;
    const key = r.ano + "|" + r.ore;
    const time = r.date ? Date.UTC(r.date.y, r.date.mo - 1, r.date.d) : Infinity;
    const g = map.get(key) || { label: r.ore, year: r.ano, values: [], time: Infinity };
    g.values.push(r.d80);
    g.time = Math.min(g.time, time);
    map.set(key, g);
  });
  return [...map.values()]
    .map((g) => ({ ...g, p80: g.values.reduce((a, b) => a + b, 0) / g.values.length }))
    .sort((a, b) => a.time - b.time);
}

function renderOre(data) {
  const all = oreGroups(data);
  const year = all.length ? Math.max(...all.map((g) => g.year)) : null;
  const groups = all.filter((g) => g.year === year);
  const mean = groups.length ? groups.reduce((a, g) => a + g.p80, 0) / groups.length : 0;
  document.getElementById("title-ore").textContent =
    "Granulometria em minério desmontado" + (year ? " - " + year : "");
  document.getElementById("sub-ore").textContent = groups.length
    ? `P80 por desmonte · faixa 200–400 mm · média = ${fmtNum(mean, 0)} mm`
    : "Sem desmontes de minério no filtro";
  const box = document.querySelector(".chart-scroll__inner");
  box.style.minWidth = Math.max(0, groups.length * 25 + 90) + "px";

  const line = (label, value, color, dash, extra) => ({
    type: "line", label, data: groups.map(() => value), borderColor: color, backgroundColor: color,
    borderWidth: 2, borderDash: dash, pointRadius: 0, order: 1, ...extra,
  });

  buildChart("chart-ore", "bar", {
    data: {
      labels: groups.map((g) => g.label),
      datasets: [
        { type: "bar", label: "P80 (mm)", data: groups.map((g) => g.p80), backgroundColor: "#407050", order: 2 },
        line("Range P80 (mm)", 400, "#262626", [], { pointRadius: 3, pointStyle: "rectRot" }),
        line("Referência 200 mm", 200, "#999999", [7, 5]),
        line(`Média = ${fmtNum(mean, 0)} mm`, mean, "#E20613", [7, 5]),
      ],
    },
    options: {
      ...barOpts("P80 (mm)"),
      layout: { padding: { top: 18 } },
      scales: { x: { ...scaleTicks(), grid: { display: false } }, y: { ...scaleY("P80 (mm)"), beginAtZero: true, suggestedMax: 480, ticks: { color: C.text, stepSize: 200 } } },
      plugins: {
        legend: { display: true, position: "bottom", labels: { color: C.text, boxWidth: 18, font: { size: 10 }, padding: 14, sort: (a, b) => a.datasetIndex - b.datasetIndex } },
        tooltip: tooltipCfg({ callbacks: { label: (it) => `${it.dataset.type === "bar" ? "P80 (mm)" : it.dataset.label}: ${fmtNum(it.parsed.y, 0)}` } }),
      },
    },
    plugins: [{
      id: "oreLabels",
      afterDatasetsDraw(chart) {
        const c = chart.ctx;
        c.save();
        c.font = "300 9px Roboto, Arial, sans-serif";
        c.textAlign = "center";
        c.textBaseline = "middle";
        chart.getDatasetMeta(0).data.forEach((bar, i) => {
          const text = fmtNum(groups[i].p80, 0);
          c.beginPath();
          c.ellipse(bar.x, bar.y - 9, 13, 8, 0, 0, Math.PI * 2);
          c.fillStyle = "#ffffff";
          c.fill();
          c.lineWidth = 1;
          c.strokeStyle = "#1a1a1a";
          c.stroke();
          c.fillStyle = "#1a1a1a";
          c.fillText(text, bar.x, bar.y - 8.5);
        });
        c.restore();
      },
    }],
  });
}

/* Curvas das amostras de minério (coluna "CURVA MINÉRIO" = SIM), no formato da apresentação de metas. */
const ORE_PCTS = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
const median = (list) => {
  const s = [...list].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function renderOreCurve(data) {
  const all = data.filter((r) => r.oreCurve && r.ano);
  const year = all.length ? Math.max(...all.map((r) => r.ano)) : null;
  const samples = all.filter((r) => r.ano === year);
  document.getElementById("title-ore-curve").textContent =
    "Granulometria em Minério Desmontado" + (year ? " em " + year : "");
  document.getElementById("sub-ore-curve").textContent = samples.length
    ? `Passante acumulado por tamanho de fragmento · ${samples.length} amostras`
    : "Sem amostras de minério no filtro";

  const points = (get) => ORE_PCTS.map((p) => ({ x: get(p), y: p })).filter((pt) => pt.x > 0);
  const medianPts = points((p) => {
    const v = samples.map((r) => r.curve[p]).filter((x) => x > 0);
    return v.length ? median(v) : 0;
  });
  const path = (label, pts, color, width, extra) => ({
    label, data: pts, showLine: true, borderColor: color, backgroundColor: color,
    borderWidth: width, pointRadius: 0, pointHoverRadius: 0, ...extra,
  });

  buildChart("chart-ore-curve", "scatter", {
    type: "scatter",
    data: {
      datasets: [
        path("Curva mediana das amostras", medianPts, "#407050", 3, { pointRadius: 4, pointHoverRadius: 6, order: 1 }),
        path("400mm", [{ x: 400, y: 0 }, { x: 400, y: 100 }], "#BF9000", 2, { borderDash: [7, 6], order: 2 }),
        path("200mm", [{ x: 200, y: 0 }, { x: 200, y: 100 }], "#595959", 2, { borderDash: [7, 6], order: 2 }),
        path("80% passante", [{ x: 1, y: 80 }, { x: 3000, y: 80 }], "#A6A6A6", 1, { borderDash: [2, 2], order: 3, hidden: false }),
        ...samples.map((r) => path(`${r.poligonal} (${r.date ? String(r.date.d).padStart(2, "0") + "/" + String(r.date.mo).padStart(2, "0") + "/" + r.date.y : r.ano})`,
          points((p) => r.curve[p]), "#B4B4B4", 1, { order: 4, sample: true })),
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "nearest", intersect: false },
      layout: { padding: { top: 12 } },
      scales: {
        x: {
          type: "logarithmic", min: 1, max: 3000,
          title: { display: true, text: "Tamanho do fragmento (mm), logarítmica", color: C.text, font: { size: 10 } },
          ticks: { color: C.text, autoSkip: false, maxRotation: 0, callback: (v) => ([1, 10, 100, 1000].includes(v) ? fmtInt(v) : "") },
          grid: { color: (ctx) => ([1, 10, 100, 1000].includes(ctx.tick && ctx.tick.value) ? "#D9D9D9" : "#EFEFEF") },
        },
        y: { ...scaleY("Passante acumulado"), min: 0, max: 100, ticks: { color: C.text, stepSize: 20, callback: (v) => v + "%" }, grid: { color: "#D9D9D9" } },
      },
      plugins: {
        legend: {
          display: true, position: "bottom",
          labels: {
            color: C.text, boxWidth: 30, boxHeight: 1, font: { size: 10 }, padding: 14,
            generateLabels: (chart) => {
              const items = Chart.defaults.plugins.legend.labels.generateLabels(chart);
              const sample = items.find((it) => chart.data.datasets[it.datasetIndex].sample);
              if (sample) sample.text = "Amostras individuais (cada curva = 1 amostra)";
              const fixed = items.filter((it) => it.datasetIndex < 3);
              return sample ? [sample, ...fixed] : fixed;
            },
          },
          onClick: () => {},
        },
        tooltip: tooltipCfg({
          callbacks: {
            title: (items) => items[0].dataset.label,
            label: (it) => `P${it.parsed.y}: ${fmtNum(it.parsed.x, 0)} mm`,
          },
          filter: (it, i) => i === 0,
        }),
      },
    },
    plugins: [{
      id: "oreCurveLabels",
      afterDatasetsDraw(chart) {
        const c = chart.ctx;
        const { x, y } = chart.scales;
        c.save();
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.font = "400 10px Roboto, Arial, sans-serif";
        c.fillStyle = "#595959";
        c.fillText("200mm", x.getPixelForValue(200) - 24, y.getPixelForValue(6));
        c.fillStyle = "#BF9000";
        c.fillText("400mm", x.getPixelForValue(400) + 24, y.getPixelForValue(6));
        chart.getDatasetMeta(0).data.forEach((pt, i) => {
          c.beginPath();
          c.ellipse(pt.x - 24, pt.y, 17, 9, 0, 0, Math.PI * 2);
          c.fillStyle = "#ffffff";
          c.fill();
          c.lineWidth = 1;
          c.strokeStyle = "#1a1a1a";
          c.stroke();
          c.fillStyle = "#407050";
          c.fillText(medianPts[i].y + "%", pt.x - 24, pt.y + 0.5);
        });
        c.restore();
      },
    }],
  });
}

function renderCurve(data) {
  let minCount = Math.max(3, Math.round(0.3 * data.length));
  let points = pickCurvePoints(data, minCount);
  if (points.length < 2) { minCount = 1; points = pickCurvePoints(data, 1); }

  const xy = points.map((p) => ({ x: p.mean, y: p.pct }));

  buildChart("chart-curve", "line", {
    type: "scatter",
    data: {
      datasets: [{
        label: "% passante",
        data: xy,
        showLine: true,
        borderColor: C.green,
        backgroundColor: "#ffffff",
        borderWidth: 2,
        pointRadius: 3,
        pointHoverRadius: 5,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      layout: { padding: { right: 56, top: 8 } },
      scales: {
        x: {
          type: "logarithmic",
          title: { display: true, text: "Abertura (mm), escala log", color: C.text, font: { size: 10 } },
          ticks: { color: C.text, font: { size: 9 }, callback: (v) => (/^[125]/.test(String(v)) ? fmtNum(v, 0) : "") },
          grid: { color: C.grid },
          border: { color: C.axis },
        },
        y: Object.assign(scaleY("% passante"), { min: 0, max: 105 }),
      },
      plugins: {
        legend: { display: false },
        tooltip: tooltipCfg({
          callbacks: {
            label: (it) => "P" + it.parsed.y + ": " + fmtNum(it.parsed.x, 1) + " mm",
          },
        }),
      },
    },
    plugins: [{
      id: "curveLabels",
      afterDatasetsDraw(chart) {
        const c = chart.ctx;
        c.save();
        c.fillStyle = C.text;
        c.font = "10px Arial";
        chart.getDatasetMeta(0).data.forEach((pt, i) => c.fillText(fmtNum(xy[i].x, 0) + " mm", pt.x + 6, pt.y + 10));
        c.restore();
      },
    }],
  });
}

function pickCurvePoints(data, minCount) {
  return availablePercentiles(data)
    .map((pct) => {
      const vals = data.map((r) => r.curve[pct]).filter((v) => v != null);
      if (vals.length < minCount) return null;
      return { pct, mean: vals.reduce((a, b) => a + b, 0) / vals.length };
    })
    .filter(Boolean)
    .sort((a, b) => a.pct - b.pct);
}

function renderHist(data) {
  const vals = data.map((r) => r.d80).filter((v) => v != null);
  const buckets = [
    { lo: 0, hi: 200, label: "0–200" },
    { lo: 200, hi: 300, label: "200–300" },
    { lo: 300, hi: 400, label: "300–400" },
    { lo: 400, hi: 500, label: "400–500" },
    { lo: 500, hi: 700, label: "500–700" },
    { lo: 700, hi: Infinity, label: "700+" },
  ];
  const counts = buckets.map((b) =>
    vals.filter((v) => v >= b.lo && v < b.hi).length
  );
  const colors = buckets.map((b) => (b.hi <= META_D80 + 1 ? C.green : C.neutral));
  const hover = buckets.map((b) => (b.hi <= META_D80 + 1 ? "#2F3237" : "#8F0D15"));

  buildChart("chart-hist", "bar", {
    type: "bar",
    data: {
      labels: buckets.map((b) => b.label),
      datasets: [{
        label: "Desmontes",
        data: counts,
        backgroundColor: colors,
        hoverBackgroundColor: hover,
        borderRadius: 3,
        maxBarThickness: 56,
        showValueLabels: true,
      }],
    },
    options: barOpts("Nº de desmontes"),
  });
}

function renderD80(data) {
  const ordered = [...data].sort((a, b) => sortDate(a, b));
  const labels = ordered.map((r) => labelRec(r));
  const values = ordered.map((r) => r.d80);
  const colors = values.map((v) => (v != null && v <= META_D80 ? C.green : C.neutral));

  buildChart("chart-d80", "bar", {
    data: {
      labels,
      datasets: [
        {
          type: "bar",
          label: "D80 (mm)",
          data: values,
          backgroundColor: colors,
          hoverBackgroundColor: values.map((v) => (v != null && v <= META_D80 ? "#2F3237" : "#8F0D15")),
          order: 2,
        },
        {
          type: "line",
          label: "Meta 400 mm",
          data: values.map(() => META_D80),
          borderColor: C.meta,
          borderWidth: 1.5,
          borderDash: [5, 4],
          pointRadius: 0,
          fill: false,
          order: 1,
        },
      ],
    },
    options: barOpts("D80 (mm)", {
      plugins: {
        legend: { display: true, position: "bottom", labels: { color: C.text, boxWidth: 12, font: { size: 10 }, padding: 14 } },
        tooltip: tooltipCfg({
          callbacks: {
            title: (items) => {
              const r = ordered[items[0].dataIndex];
              return "Plano " + (r.poligonal || "—");
            },
            label: (it) => {
              if (it.dataset.type === "line") return "Meta: " + fmtNum(it.parsed.y, 0) + " mm";
              const r = ordered[it.dataIndex];
              const status = r.d80 != null ? (r.d80 <= META_D80 ? "✓ dentro da meta" : "✗ acima da meta") : null;
              return [`D80: ${r.d80 != null ? fmtNum(r.d80, 1) : "—"} mm`, `Banco: ${r.banco != null ? fmtInt(r.banco) : "—"}`, status].filter(Boolean);
            },
          },
        }),
      },
      scales: {
        x: scaleTicks(),
        y: scaleY("D80 (mm)"),
      },
    }),
  });
  const dc = CHARTS["chart-d80"];
  if (dc) {
    dc.options.onClick = (_evt, els) => {
      if (!els.length) return;
      const r = ordered[els[0].index];
      const sel = document.getElementById("filter-plan");
      sel.value = String(r.poligonal);
      render();
    };
    dc.options.onHover = (evt, els) => {
      if (evt.native && evt.native.target) evt.native.target.style.cursor = els.length ? "pointer" : "default";
    };
  }
}

function renderBench(data) {
  const groups = {};
  data.forEach((r) => {
    if (r.banco == null) return;
    (groups[r.banco] = groups[r.banco] || []).push(r.d80);
  });
  const entries = Object.entries(groups)
    .map(([b, arr]) => ({ b: +b, mean: arr.reduce((a, c) => a + c, 0) / arr.length, n: arr.length }))
    .sort((a, b) => a.b - b.b);

  buildChart("chart-bench", "bar", {
    type: "bar",
    data: {
      labels: entries.map((e) => "Bco " + fmtInt(e.b)),
      datasets: [{
        label: "D80 médio (mm)",
        data: entries.map((e) => e.mean),
        backgroundColor: entries.map((e) => (e.mean <= META_D80 ? C.green : C.neutral)),
        hoverBackgroundColor: entries.map((e) => (e.mean <= META_D80 ? "#2F3237" : "#8F0D15")),
        borderRadius: 3,
        showValueLabels: true,
      }],
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      onClick: (_evt, els) => {
        if (!els.length) return;
        const e = entries[els[0].index];
        const sel = document.getElementById("filter-bench");
        sel.value = String(e.b);
        render();
      },
      onHover: (evt, els) => {
        if (evt.native && evt.native.target) {
          evt.native.target.style.cursor = els.length ? "pointer" : "default";
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: tooltipCfg({ callbacks: { label: (it) => `D80 médio: ${fmtNum(it.parsed.x, 0)} mm` } }),
      },
      scales: {
        x: scaleY("D80 médio (mm)"),
        y: { ...scaleTicks(), grid: { display: false } },
      },
    },
  });
}

function renderTrend(data) {
  const groups = {};
  data.forEach((r) => {
    if (!r.ano || !r.mes) return;
    const k = r.ano + "-" + String(r.mes).padStart(2, "0");
    (groups[k] = groups[k] || []).push(r.d80);
  });
  const keys = Object.keys(groups).sort();
  const means = keys.map((k) => {
    const arr = groups[k];
    return arr.reduce((a, c) => a + c, 0) / arr.length;
  });
  const labels = keys.map((k) => {
    const [y, m] = k.split("-");
    return meses[+m - 1] + "/" + y.slice(2);
  });

  buildChart("chart-trend", "line", {
    type: "line",
    data: {
      labels,
      datasets: [{
        label: "D80 médio mensal (mm)",
        data: means,
        borderColor: C.green,
        backgroundColor: C.greenFill,
        borderWidth: 2,
        pointBackgroundColor: "#ffffff",
        pointBorderColor: C.green,
        pointBorderWidth: 1.5,
        pointRadius: 3,
        pointHoverRadius: 6,
        tension: 0.3,
        fill: true,
        showPointLabels: true,
      }, {
        type: "line",
        label: "Meta 400 mm",
        data: labels.map(() => META_D80),
        borderColor: C.meta,
        borderWidth: 1.5,
        borderDash: [5, 4],
        pointRadius: 0,
        fill: false,
      }],
    },
    options: lineOpts("D80 médio (mm)", {
      scales: { y: { suggestedMax: Math.max(...means, META_D80, 0) * 1.12 } },
      plugins: {
        legend: { display: true, position: "bottom", labels: { color: C.text, boxWidth: 12, font: { size: 10 }, padding: 14 } },
      },
    }),
  });
  const tc = CHARTS["chart-trend"];
  if (tc) {
    tc.options.onClick = (_evt, els) => {
      if (!els.length) return;
      const k = keys[els[0].index].split("-");
      document.getElementById("filter-year").value = k[0];
      document.getElementById("filter-month").value = String(+k[1]);
      render();
    };
    tc.options.onHover = (evt, els) => {
      if (evt.native && evt.native.target) {
        evt.native.target.style.cursor = els.length ? "pointer" : "default";
      }
    };
  }
}

function renderExtraCharts(data) {
  const container = document.getElementById("extra-charts");
  if (!container) return;
  const pcts = availablePercentiles(data).filter((p) => p !== 80);
  container.innerHTML = "";

  for (const pct of pcts) {
    const vals = metricVals(data, pct);
    const tag = "P" + pct;
    const canvasId = "extra-" + pct;

    const card = document.createElement("div");
    card.className = "extra-card";
    card.innerHTML = `<p class="extra-card__title">${tag}</p><div class="extra-card__canvas"><canvas id="${canvasId}"></canvas></div>`;
    container.appendChild(card);

    if (!vals.length) continue;

    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const n = 5;
    const raw = (max - min) / n || 1;
    const pow = Math.pow(10, Math.floor(Math.log10(raw)));
    const base = raw / pow;
    const nice = (base <= 1 ? 1 : base <= 2 ? 2 : base <= 5 ? 5 : 10) * pow;
    const lo = Math.floor(min / nice) * nice;
    const bins = [];
    for (let i = 0; i <= n; i++) {
      const a = lo + i * nice;
      bins.push({ lo: a, hi: a + nice, label: fmtNum(a, 0) + "-" + fmtNum(a + nice, 0) });
    }

    const counts = bins.map((b, i) =>
      vals.filter((v) => v >= b.lo && (i === bins.length - 1 ? v <= b.hi : v < b.hi)).length
    );

    buildChart(canvasId, "bar", {
      type: "bar",
      data: {
        labels: bins.map((b) => b.label),
        datasets: [{
          data: counts,
          backgroundColor: C.green,
          hoverBackgroundColor: "#2F3237",
          borderRadius: 2,
          maxBarThickness: 32,
          showValueLabels: true,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: { legend: { display: false }, tooltip: tooltipCfg() },
        scales: {
          x: { ticks: { color: C.text, font: { size: 9 }, maxRotation: 45, autoSkip: true }, border: { color: C.axis } },
          y: { ticks: { color: C.text, font: { size: 9 } }, border: { color: C.axis }, grid: { color: C.grid } },
        },
      },
    });
  }
}

function buildChart(canvasId, _kind, config) {
  if (CHARTS[canvasId]) CHARTS[canvasId].destroy();
  const ctx = document.getElementById(canvasId);
  if (!ctx) return;
  CHARTS[canvasId] = new Chart(ctx, config);
}

const meses = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

function sortDate(a, b) {
  const ka = (a.ano || 0) * 100 + (a.mes || 0);
  const kb = (b.ano || 0) * 100 + (b.mes || 0);
  return ka - kb;
}
function labelRec(r) {
  const p = r.poligonal ? String(r.poligonal).slice(0, 6) : "—";
  return p;
}

function baseOpts() {
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    hover: { mode: "index", intersect: false },
    plugins: {
      legend: { display: false },
    },
  };
}
function tooltipCfg(extra) {
  return Object.assign({}, tooltipBase(), extra || {});
}
function tooltipBase() {
  return {
    enabled: true,
    backgroundColor: "rgba(56,66,75,0.95)",
    titleColor: "#ffffff",
    bodyColor: "#e8e8e8",
    borderColor: "#3C3F44",
    borderWidth: 0,
    padding: 12,
    cornerRadius: 4,
    caretSize: 8,
    caretPadding: 8,
    displayColors: true,
    boxWidth: 10,
    boxHeight: 10,
    boxPadding: 4,
    titleFont: { weight: "700", size: 12 },
    bodyFont: { size: 11 },
    bodySpacing: 5,
    usePointStyle: false,
  };
}
function lineOpts(yTitle, extra) {
  const base = baseOpts();
  const options = Object.assign({}, base, {
    interaction: { mode: "index", intersect: false },
    scales: {
      x: Object.assign({}, scaleTicks(), { grid: { display: false } }),
      y: scaleY(yTitle),
    },
    elements: { line: { borderJoinStyle: "round" } },
    plugins: Object.assign({}, base.plugins, (extra && extra.plugins) || {}),
  });
  return extra ? deepMerge(options, { ...extra, plugins: options.plugins }) : options;
}
function barOpts(yTitle, extra) {
  const base = baseOpts();
  return Object.assign({}, base, {
    interaction: { mode: "index", intersect: false },
    scales: { x: scaleTicks(), y: scaleY(yTitle) },
    plugins: Object.assign({}, base.plugins, (extra && extra.plugins) || {}),
  });
}
function scaleTicks() {
  return { ticks: { color: C.text, font: { size: 9 }, maxRotation: 45, autoSkip: true }, border: { color: C.axis } };
}
function scaleY(title) {
  return {
    title: { display: !!title, text: title, color: C.text, font: { size: 8, weight: "bold" } },
    ticks: { color: C.text, font: { size: 9 } },
    grid: { color: C.grid },
    border: { color: C.axis },
  };
}
function deepMerge(a, b) {
  const out = Array.isArray(a) ? [...a] : { ...a };
  for (const k in b) {
    if (b[k] && typeof b[k] === "object" && !Array.isArray(b[k])) out[k] = deepMerge(a[k] || {}, b[k]);
    else out[k] = b[k];
  }
  return out;
}

function setStatus(kind, text) {
  const el = document.getElementById("status");
  if (!el) return;
  el.classList.remove("is-loading", "is-ok", "is-error");
  if (kind === "loading") el.classList.add("is-loading");
  if (kind === "ok") el.classList.add("is-ok");
  if (kind === "error") el.classList.add("is-error");
  const t = document.getElementById("status-text");
  if (t) t.textContent = text;
}
function nowBR() {
  const d = new Date();
  return d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

document.addEventListener("DOMContentLoaded", () => {
  if (!window.Chart) {
    setStatus("error", "Biblioteca de gráficos (Chart.js) não carregou. Verifique sua conexão.");
    return;
  }
  Chart.defaults.font.family = "'Segoe UI', -apple-system, BlinkMacSystemFont, Helvetica, Arial, sans-serif";
  Chart.defaults.font.size = 9;
  Chart.defaults.color = "#6c747b";
  Chart.defaults.borderColor = "#C4C7CC";
  // Merge into the existing defaults (Object.assign) — replacing the whole object
  // would wipe Chart.js's built-in tooltip callbacks and the tooltip would never render.
  Object.assign(Chart.defaults.plugins.tooltip, tooltipBase());
  Chart.register(guideLinePlugin, barValueLabelsPlugin, linePointLabelsPlugin);
  loadSheet().catch((e) => console.error(e));
  setInterval(() => loadSheet().catch(() => {}), 10 * 60 * 1000);
});
