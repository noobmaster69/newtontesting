import { toLatex, compile, evalConst } from './parser.js';
import { Plot, cssVar } from './plot.js';

const API_BASE = 'https://newton.vercel.app/api/v2';
const API_TIMEOUT_MS = 12000;

const OPERATIONS = [
  { id: 'simplify',  name: 'Simplify',   group: 'Algebra', hint: 'Simplify an expression, e.g. 2^2+2(2)', example: '2^2+2(2)' },
  { id: 'factor',    name: 'Factor',     group: 'Algebra', hint: 'Factor a polynomial, e.g. x^2 + 2x', example: 'x^2 + 2x' },
  { id: 'zeroes',    name: 'Find zeroes',group: 'Algebra', hint: 'Find the roots of the expression', example: 'x^2+2x' },
  { id: 'derive',    name: 'Derive',     group: 'Calculus', hint: 'Differentiate with respect to x', example: 'x^2+2x' },
  { id: 'integrate', name: 'Integrate',  group: 'Calculus', hint: 'Integrate with respect to x (adds + C)', example: 'x^2+2x' },
  { id: 'tangent',   name: 'Tangent line', group: 'Calculus', hint: 'Tangent line to f(x) at the given x value', example: 'x^3', extras: 'tangent' },
  { id: 'area',      name: 'Area under curve', group: 'Calculus', hint: 'Definite integral between the two x values', example: 'x^3', extras: 'area' },
  { id: 'sin',       name: 'sin',        group: 'Trigonometry', hint: 'Sine of a value — try sin(x) with Simplify to graph it', example: 'pi(over)2' },
  { id: 'cos',       name: 'cos',        group: 'Trigonometry', hint: 'Cosine of a value, e.g. pi', example: 'pi' },
  { id: 'tan',       name: 'tan',        group: 'Trigonometry', hint: 'Tangent of a value, e.g. 0', example: '0' },
  { id: 'arcsin',    name: 'arcsin',     group: 'Trigonometry', hint: 'Inverse sine of a value', example: '0' },
  { id: 'arccos',    name: 'arccos',     group: 'Trigonometry', hint: 'Inverse cosine of a value', example: '1' },
  { id: 'arctan',    name: 'arctan',     group: 'Trigonometry', hint: 'Inverse tangent of a value', example: '0' },
  { id: 'abs',       name: 'Absolute value', group: 'More', hint: 'Absolute value, e.g. -1', example: '-1' },
  { id: 'log',       name: 'Logarithm',  group: 'More', hint: 'Log of the expression in the given base', example: '8', extras: 'log' },
];
const GROUPS = ['Algebra', 'Calculus', 'Trigonometry', 'More'];

const KEYPAD = [
  { show: 'x', ins: 'x' },
  { show: '^', ins: '^' },
  { show: 'π', ins: 'pi' },
  { show: 'e', ins: 'e' },
  { show: '√', ins: 'sqrt(' },
  { show: 'sin', ins: 'sin(' },
  { show: 'cos', ins: 'cos(' },
  { show: 'tan', ins: 'tan(' },
  { show: 'log', ins: 'log(' },
  { show: '|x|', ins: 'abs(' },
  { show: 'a⁄b', ins: '(over)' },
  { show: '(', ins: '(' },
  { show: ')', ins: ')' },
];

let currentOp = OPERATIONS[0];
const $ = id => document.getElementById(id);

function renderMath(el, latex, fallbackText, displayMode) {
  el.innerHTML = '';
  if (window.katex && latex != null) {
    try {
      katex.render(latex, el, { throwOnError: true, displayMode: !!displayMode });
      return true;
    } catch (e) { /* fall through */ }
  }
  el.textContent = fallbackText != null ? fallbackText : (latex || '');
  return false;
}

/* ---------- statement builders ---------- */

function statementLatex(opId, exprLatex, extras) {
  switch (opId) {
    case 'derive':    return '\\frac{d}{dx}\\left[' + exprLatex + '\\right]';
    case 'integrate': return '\\int ' + exprLatex + ' \\,dx';
    case 'zeroes':    return exprLatex + ' = 0';
    case 'tangent':   return exprLatex + (extras.x ? '\\quad \\text{at } x = ' + extras.x : '');
    case 'area':      return '\\int_{' + (extras.from || '?') + '}^{' + (extras.to || '?') + '} ' + exprLatex + ' \\,dx';
    case 'cos': case 'sin': case 'tan':
    case 'arccos': case 'arcsin': case 'arctan':
      return '\\' + opId + '\\left(' + exprLatex + '\\right)';
    case 'abs':       return '\\left|' + exprLatex + '\\right|';
    case 'log':       return '\\log_{' + (extras.base || '?') + '}\\left(' + exprLatex + '\\right)';
    default:          return exprLatex;
  }
}

function currentExtrasLatex() {
  const out = {};
  const grab = (id) => {
    const v = $(id).value.trim();
    if (!v) return null;
    try { return toLatex(v); } catch (e) { return v; }
  };
  if (currentOp.extras === 'tangent') out.x = grab('tangent-x');
  if (currentOp.extras === 'area') { out.from = grab('area-from'); out.to = grab('area-to'); }
  if (currentOp.extras === 'log') out.base = grab('log-base');
  return out;
}

function updatePreview() {
  const raw = $('expr').value.trim();
  const box = $('preview');
  if (!raw) { box.classList.remove('visible'); return; }
  box.classList.add('visible');
  let latex = null;
  try {
    latex = statementLatex(currentOp.id, toLatex(raw), currentExtrasLatex());
  } catch (e) { /* leave null -> raw fallback */ }
  renderMath($('preview-math'), latex, raw, false);
}

/* ==================================================================
   Graphing
   ================================================================== */

const plot = new Plot($('graph-canvas'));

function buildSpec(item) {
  let f;
  try { f = compile(item.input.expr); } catch (e) { return null; }
  const spec = {
    curves: [{ fn: f.fn, label: 'f(x)', colorVar: '--plot-1' }],
    points: [],
    shade: null,
    areaValue: null,
    xrange: [-10, 10],
    exprText: item.input.expr,
  };
  const op = item.input.opId;
  try {
    if (op === 'derive') {
      const g = compile(item.result);
      spec.curves.push({ fn: g.fn, label: "f′(x)", colorVar: '--plot-2' });
    } else if (op === 'integrate') {
      const g = compile(item.result);
      spec.curves.push({ fn: g.fn, label: 'F(x), C = 0', colorVar: '--plot-2' });
    } else if (op === 'tangent') {
      const g = compile(item.result);
      const x0 = evalConst(item.input.tx);
      spec.curves.push({ fn: g.fn, label: 'tangent', colorVar: '--plot-3' });
      spec.points.push({ x: x0, y: f.fn(x0) });
      spec.xrange = [x0 - 6, x0 + 6];
    } else if (op === 'zeroes') {
      String(item.result).split(',').forEach(s => {
        try { spec.points.push({ x: evalConst(s), y: 0 }); } catch (e) {}
      });
      if (spec.points.length) {
        const xs = spec.points.map(p => p.x);
        const lo = Math.min(...xs), hi = Math.max(...xs);
        const pad = Math.max(3, (hi - lo) * 0.8);
        spec.xrange = [lo - pad, hi + pad];
      }
    } else if (op === 'area') {
      const a = evalConst(item.input.af), b = evalConst(item.input.at);
      spec.shade = { fn: f.fn, a: Math.min(a, b), b: Math.max(a, b) };
      spec.areaValue = item.result;
      const w = Math.max(spec.shade.b - spec.shade.a, 1);
      spec.xrange = [spec.shade.a - w * 0.6, spec.shade.b + w * 0.6];
    }
  } catch (e) { /* keep what we have */ }
  return spec;
}

function graphAltText() {
  if (!plot.spec) return 'Empty graph';
  const parts = plot.spec.curves.map(c => c.label);
  let out = 'Interactive graph of ' + plot.spec.exprText + ' showing ' + parts.join(', ');
  if (plot.spec.points.length) out += ' with ' + plot.spec.points.length + ' marked point' + (plot.spec.points.length > 1 ? 's' : '');
  if (plot.spec.areaValue != null) out += ', shaded area = ' + plot.spec.areaValue;
  return out;
}

function renderLegend() {
  const el = $('graph-legend');
  el.innerHTML = '';
  if (!plot.spec) return;
  plot.spec.curves.forEach(c => {
    const k = document.createElement('span');
    k.className = 'key';
    const dot = document.createElement('span');
    dot.className = 'swatch';
    dot.style.background = cssVar(c.colorVar);
    k.appendChild(dot);
    k.appendChild(document.createTextNode(c.label));
    el.appendChild(k);
  });
  if (plot.spec.points.length) {
    const k = document.createElement('span');
    k.className = 'key';
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = cssVar('--plot-pt');
    k.appendChild(dot);
    const allRoots = plot.spec.points.every(p => p.y === 0);
    k.appendChild(document.createTextNode(
      allRoots ? (plot.spec.points.length > 1 ? 'roots' : 'root') : 'point'));
    el.appendChild(k);
  }
  if (plot.spec.areaValue != null) {
    const k = document.createElement('span');
    k.className = 'key';
    k.textContent = 'area = ' + plot.spec.areaValue;
    el.appendChild(k);
  }
}

function showGraph(item) {
  const spec = buildSpec(item);
  const card = $('graph-card');
  if (!spec) {
    card.classList.remove('visible');
    plot.setSpec(null);
  } else {
    card.classList.add('visible');
    plot.setSpec(spec);
    $('graph-canvas').setAttribute('aria-label', graphAltText());
  }
  renderLegend();
}

function hideGraph() {
  $('graph-card').classList.remove('visible');
  plot.setSpec(null);
}

$('graph-reset').addEventListener('click', () => plot.resetView());
$('graph-download').addEventListener('click', () => plot.downloadPNG('newton-graph.png'));

/* ==================================================================
   UI setup
   ================================================================== */

const opGroupsEl = $('op-groups');
GROUPS.forEach(g => {
  const wrap = document.createElement('div');
  wrap.className = 'group';
  const lbl = document.createElement('span');
  lbl.className = 'grouplabel';
  lbl.textContent = g;
  wrap.appendChild(lbl);
  const chips = document.createElement('div');
  chips.className = 'chips';
  OPERATIONS.filter(o => o.group === g).forEach(op => {
    const b = document.createElement('button');
    b.textContent = op.name;
    b.dataset.id = op.id;
    b.addEventListener('click', () => selectOp(op));
    chips.appendChild(b);
  });
  wrap.appendChild(chips);
  opGroupsEl.appendChild(wrap);
});

function selectOp(op) {
  currentOp = op;
  document.querySelectorAll('.chips button').forEach(b =>
    b.classList.toggle('active', b.dataset.id === op.id));
  document.querySelectorAll('.extras').forEach(e => e.classList.remove('visible'));
  if (op.extras) $('extras-' + op.extras).classList.add('visible');
  $('hint').textContent = op.hint;
  $('expr').placeholder = op.example;
  $('example-btn').textContent = 'try: ' + op.example;
  updatePreview();
}

$('example-btn').addEventListener('click', () => {
  $('expr').value = currentOp.example;
  if (currentOp.extras === 'tangent' && !$('tangent-x').value) $('tangent-x').value = '2';
  if (currentOp.extras === 'area') {
    if (!$('area-from').value) $('area-from').value = '2';
    if (!$('area-to').value) $('area-to').value = '4';
  }
  if (currentOp.extras === 'log' && !$('log-base').value) $('log-base').value = '2';
  updatePreview();
  $('expr').focus();
});

const keypadEl = $('keypad');
KEYPAD.forEach(k => {
  const b = document.createElement('button');
  b.textContent = k.show;
  b.setAttribute('aria-label', 'Insert ' + k.ins);
  b.addEventListener('click', () => {
    const input = $('expr');
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    input.value = input.value.slice(0, start) + k.ins + input.value.slice(end);
    input.focus();
    input.selectionStart = input.selectionEnd = start + k.ins.length;
    updatePreview();
  });
  keypadEl.appendChild(b);
});

/* ---------- theme ---------- */

function themeIcon() {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  $('theme-toggle').innerHTML = dark ? '&#9788;' : '&#9789;';
  $('theme-toggle').setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
}
$('theme-toggle').addEventListener('click', () => {
  const cur = document.documentElement.getAttribute('data-theme');
  const nxt = cur === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', nxt);
  localStorage.setItem('newton-theme', nxt);
  themeIcon();
  plot.draw();
  renderLegend();
});
themeIcon();

/* ==================================================================
   Solving
   ================================================================== */

function buildExpression() {
  const expr = $('expr').value.trim();
  if (!expr) throw new Error('Enter an expression first.');
  if (currentOp.extras === 'tangent') {
    const x = $('tangent-x').value.trim();
    if (!x) throw new Error('Enter the x value for the tangent line.');
    return `${x}|${expr}`;
  }
  if (currentOp.extras === 'area') {
    const from = $('area-from').value.trim();
    const to = $('area-to').value.trim();
    if (!from || !to) throw new Error('Enter both x bounds for the area.');
    return `${from}:${to}|${expr}`;
  }
  if (currentOp.extras === 'log') {
    const base = $('log-base').value.trim();
    if (!base) throw new Error('Enter the logarithm base.');
    return `${base}|${expr}`;
  }
  return expr;
}

function combinedLatex(opId, exprRaw, extras, resultRaw) {
  let exprLatex, resLatex;
  try { exprLatex = toLatex(exprRaw); } catch (e) { return null; }
  try { resLatex = toLatex(resultRaw); } catch (e) { return null; }
  const stmt = statementLatex(opId, exprLatex, extras);
  if (opId === 'zeroes') return stmt + ' \\;\\Longrightarrow\\; x = ' + resLatex;
  if (opId === 'tangent') return stmt + ' \\;\\Longrightarrow\\; y = ' + resLatex;
  return stmt + ' = ' + resLatex;
}

let currentItem = null;

function stateToHash(input) {
  const p = new URLSearchParams();
  p.set('op', input.opId);
  p.set('expr', input.expr);
  if (input.tx) p.set('x', input.tx);
  if (input.af) p.set('from', input.af);
  if (input.at) p.set('to', input.at);
  if (input.base) p.set('base', input.base);
  return '#' + p.toString();
}

function applyHash() {
  if (!location.hash || location.hash.length < 2) return false;
  let p;
  try { p = new URLSearchParams(location.hash.slice(1)); } catch (e) { return false; }
  const opId = p.get('op'), expr = p.get('expr');
  if (!opId || !expr) return false;
  const op = OPERATIONS.find(o => o.id === opId);
  if (!op) return false;
  selectOp(op);
  $('expr').value = expr;
  $('tangent-x').value = p.get('x') || '';
  $('area-from').value = p.get('from') || '';
  $('area-to').value = p.get('to') || '';
  $('log-base').value = p.get('base') || '';
  updatePreview();
  return true;
}

async function solve() {
  const btn = $('solve');
  if (btn.disabled) return; // a request is already in flight
  let expression;
  try {
    expression = buildExpression();
  } catch (e) {
    showError(e.message);
    return;
  }
  const exprRaw = $('expr').value.trim();
  const extras = currentExtrasLatex();
  histNav.idx = -1;
  btn.disabled = true;
  btn.classList.add('loading');
  $('solve-label').textContent = 'Solving…';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), API_TIMEOUT_MS);
  try {
    const url = `${API_BASE}/${currentOp.id}/${encodeURIComponent(expression)}`;
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`API returned ${res.status}`);
    const data = await res.json();
    if (data.error || data.result == null) {
      showError(data.error || 'The API could not solve that expression. Check the syntax and try again.');
    } else {
      const item = {
        operation: data.operation,
        expression: data.expression,
        result: String(data.result),
        latex: combinedLatex(currentOp.id, exprRaw, extras, String(data.result)),
        input: {
          opId: currentOp.id,
          expr: exprRaw,
          tx: $('tangent-x').value,
          af: $('area-from').value,
          at: $('area-to').value,
          base: $('log-base').value,
        },
      };
      showResult(item);
      showGraph(item);
      addHistory(item);
      try { history.replaceState(null, '', stateToHash(item.input)); } catch (e) {}
    }
  } catch (e) {
    if (e.name === 'AbortError') {
      showError('The Newton API did not respond within ' + (API_TIMEOUT_MS / 1000) +
        ' seconds — it may be down or rate-limited. Try again in a moment.');
    } else {
      showError('Request failed: ' + e.message);
    }
  } finally {
    clearTimeout(timer);
    btn.disabled = false;
    btn.classList.remove('loading');
    $('solve-label').textContent = 'Solve';
  }
}

function showError(message) {
  currentItem = null;
  hideGraph();
  const card = $('result-card');
  card.classList.remove('visible');
  void card.offsetWidth;
  card.classList.add('visible');
  $('result-meta').textContent = '';
  $('result-raw').textContent = '';
  const box = $('result-box');
  box.className = 'result-box err';
  box.textContent = message;
}

function showResult(item) {
  currentItem = item;
  const card = $('result-card');
  card.classList.remove('visible');
  void card.offsetWidth;
  card.classList.add('visible');
  const box = $('result-box');
  box.className = 'result-box ok';
  renderMath(box, item.latex, item.result, true);
  $('result-raw').textContent = item.result;
  const meta = $('result-meta');
  meta.innerHTML = '';
  const label = document.createElement('span');
  label.textContent = item.operation + ' of ';
  const code = document.createElement('code');
  code.textContent = item.expression;
  meta.appendChild(label);
  meta.appendChild(code);
}

function flashCopied(btn) {
  const old = btn.textContent;
  btn.textContent = 'Copied!';
  setTimeout(() => { btn.textContent = old; }, 1200);
}
$('copy-raw').addEventListener('click', () => {
  if (!currentItem) return;
  navigator.clipboard.writeText(currentItem.result).then(() => flashCopied($('copy-raw')));
});
$('copy-latex').addEventListener('click', () => {
  if (!currentItem) return;
  navigator.clipboard.writeText(currentItem.latex || currentItem.result).then(() => flashCopied($('copy-latex')));
});
$('copy-link').addEventListener('click', () => {
  if (!currentItem) return;
  const url = location.origin + location.pathname + stateToHash(currentItem.input);
  navigator.clipboard.writeText(url).then(() => flashCopied($('copy-link')));
});

/* ---------- history ---------- */

let historyItems = [];
try { historyItems = JSON.parse(localStorage.getItem('newton-history') || '[]'); } catch (e) {}

function persistHistory() {
  try { localStorage.setItem('newton-history', JSON.stringify(historyItems)); } catch (e) {}
}

function restoreItem(h) {
  const op = OPERATIONS.find(o => o.id === (h.input && h.input.opId)) || OPERATIONS[0];
  selectOp(op);
  if (h.input) {
    $('expr').value = h.input.expr || '';
    $('tangent-x').value = h.input.tx || '';
    $('area-from').value = h.input.af || '';
    $('area-to').value = h.input.at || '';
    $('log-base').value = h.input.base || '';
  }
  updatePreview();
  showResult(h);
  if (h.input) showGraph(h);
}

function renderHistory() {
  const list = $('history');
  list.innerHTML = '';
  $('history-empty').style.display = historyItems.length ? 'none' : 'block';
  historyItems.forEach(h => {
    const li = document.createElement('li');
    const op = document.createElement('span');
    op.className = 'op';
    op.textContent = h.operation;
    const math = document.createElement('span');
    math.className = 'math';
    renderMath(math, h.latex, h.expression + ' = ' + h.result, false);
    li.appendChild(op);
    li.appendChild(math);
    li.addEventListener('click', () => restoreItem(h));
    list.appendChild(li);
  });
}

function addHistory(item) {
  historyItems.unshift(item);
  if (historyItems.length > 20) historyItems.pop();
  persistHistory();
  renderHistory();
}

$('clear-history').addEventListener('click', () => {
  historyItems = [];
  persistHistory();
  renderHistory();
});

/* ---------- shell-style history recall (↑/↓ in the expression input) ---------- */

const histNav = { idx: -1, draft: '' };

$('expr').addEventListener('keydown', e => {
  if (e.key === 'ArrowUp') {
    if (!historyItems.length) return;
    e.preventDefault();
    if (histNav.idx === -1) histNav.draft = $('expr').value;
    if (histNav.idx < historyItems.length - 1) histNav.idx++;
    $('expr').value = (historyItems[histNav.idx].input && historyItems[histNav.idx].input.expr) || '';
    updatePreview();
  } else if (e.key === 'ArrowDown') {
    if (histNav.idx === -1) return;
    e.preventDefault();
    histNav.idx--;
    $('expr').value = histNav.idx === -1
      ? histNav.draft
      : (historyItems[histNav.idx].input && historyItems[histNav.idx].input.expr) || '';
    updatePreview();
  }
});
$('expr').addEventListener('input', () => { histNav.idx = -1; });

/* ---------- wire up ---------- */

$('solve').addEventListener('click', solve);
document.querySelectorAll('input[type="text"]').forEach(input => {
  input.addEventListener('keydown', e => { if (e.key === 'Enter') solve(); });
  input.addEventListener('input', updatePreview);
});

document.addEventListener('keydown', e => {
  if (e.key === '/' && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) {
    e.preventDefault();
    $('expr').focus();
  }
});

window.addEventListener('hashchange', () => {
  if (applyHash()) solve();
});

selectOp(OPERATIONS[0]);
renderHistory();
if (applyHash()) solve();
