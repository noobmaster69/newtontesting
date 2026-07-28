import { toLatex, compile } from './parser.js';
import { Plot, cssVar } from './plot.js';

const $ = id => document.getElementById(id);

const COLORS = ['--plot-1', '--plot-2', '--plot-3', '--plot-4', '--plot-5', '--plot-6'];
const EXAMPLES = ['sin(x)', 'x^2 - 4', 'sqrt(abs(x))', '1/x', 'e^(-x^2/4)sin(3x)', 'tan(x)', 'ln(x)', 'abs(x) - 3'];

const plot = new Plot($('graph-canvas'));
const rows = [];
let hadVisibleCurves = false;

function renderMath(el, latex, fallbackText) {
  el.innerHTML = '';
  if (window.katex && latex != null) {
    try { katex.render(latex, el, { throwOnError: true }); return; } catch (e) { /* fall through */ }
  }
  el.textContent = fallbackText != null ? fallbackText : '';
}

/* accept "y = ..." and "f(x) = ..." prefixes */
function normalize(src) {
  return src.replace(/^\s*(y|f\s*\(\s*x\s*\))\s*=\s*/i, '');
}

function fmtVal(v) {
  if (!isFinite(v)) return '—';
  return parseFloat(v.toPrecision(5)).toString();
}

function nextColor() {
  const used = rows.map(r => r.colorVar);
  return COLORS.find(c => !used.includes(c)) || COLORS[rows.length % COLORS.length];
}

function addRow(src = '', focus = false) {
  const colorVar = nextColor();

  const wrap = document.createElement('div');
  wrap.className = 'eq-item';

  const line = document.createElement('div');
  line.className = 'eq-row';

  const dot = document.createElement('button');
  dot.className = 'eq-dot';
  dot.type = 'button';
  dot.title = 'Show / hide this curve';
  dot.setAttribute('aria-label', 'Show or hide this curve');
  dot.style.background = cssVar(colorVar);

  const input = document.createElement('input');
  input.type = 'text';
  input.value = src;
  input.placeholder = 'e.g. ' + EXAMPLES[rows.length % EXAMPLES.length];
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.setAttribute('aria-label', 'Function of x');

  const rm = document.createElement('button');
  rm.className = 'eq-remove';
  rm.type = 'button';
  rm.textContent = '×';
  rm.title = 'Remove this function';
  rm.setAttribute('aria-label', 'Remove this function');

  const preview = document.createElement('div');
  preview.className = 'eq-preview';

  line.appendChild(dot);
  line.appendChild(input);
  line.appendChild(rm);
  wrap.appendChild(line);
  wrap.appendChild(preview);
  $('eq-list').appendChild(wrap);

  const row = { input, dot, preview, wrap, colorVar, hidden: false };
  rows.push(row);

  dot.addEventListener('click', () => {
    row.hidden = !row.hidden;
    dot.classList.toggle('off', row.hidden);
    rebuild();
  });
  rm.addEventListener('click', () => {
    rows.splice(rows.indexOf(row), 1);
    wrap.remove();
    if (!rows.length) addRow('', true);
    rebuild();
  });
  input.addEventListener('input', rebuild);
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      const last = rows[rows.length - 1];
      if (row === last && input.value.trim()) addRow('', true);
    }
  });

  if (focus) input.focus();
  return row;
}

function refreshDots() {
  rows.forEach(r => { r.dot.style.background = cssVar(r.colorVar); });
}

function rebuild() {
  const curves = [];
  rows.forEach(r => {
    const raw = r.input.value.trim();
    r.wrap.classList.remove('invalid');
    if (!raw) { r.preview.textContent = ''; return; }
    let latex = null;
    try { latex = toLatex(normalize(raw)); } catch (e) { /* raw fallback below */ }
    renderMath(r.preview, latex, '');
    try {
      const c = compile(normalize(raw));
      curves.push({ fn: c.fn, label: raw, colorVar: r.colorVar, hidden: r.hidden });
    } catch (e) {
      r.wrap.classList.add('invalid');
    }
  });

  const spec = { curves, points: [], shade: null, areaValue: null, xrange: [-10, 10] };
  const visible = curves.filter(c => !c.hidden);
  // keep the user's pan/zoom while editing; auto-fit only on the first curve
  plot.setSpec(spec, hadVisibleCurves && visible.length > 0);
  hadVisibleCurves = visible.length > 0;

  $('graph-canvas').setAttribute('aria-label', visible.length
    ? 'Interactive graph of ' + visible.map(c => c.label).join(', ')
    : 'Empty graph grid');

  updateHash();
}

/* ---------- shareable links ---------- */

function updateHash() {
  const p = new URLSearchParams();
  rows.forEach(r => {
    const v = r.input.value.trim();
    if (v) p.append('eq', v);
  });
  const h = p.toString();
  try { history.replaceState(null, '', h ? '#' + h : location.pathname); } catch (e) {}
}

function loadFromHash() {
  if (!location.hash || location.hash.length < 2) return false;
  let p;
  try { p = new URLSearchParams(location.hash.slice(1)); } catch (e) { return false; }
  const eqs = p.getAll('eq').filter(Boolean);
  if (!eqs.length) return false;
  eqs.forEach(eq => addRow(eq));
  return true;
}

/* ---------- hover readout ---------- */

plot.onHover = info => {
  const el = $('readout');
  el.innerHTML = '';
  if (!info) return;
  const xs = document.createElement('span');
  xs.className = 'val';
  xs.textContent = 'x = ' + fmtVal(info.x);
  el.appendChild(xs);
  info.values.forEach(v => {
    const s = document.createElement('span');
    s.className = 'val';
    const d = document.createElement('span');
    d.className = 'dot';
    d.style.background = cssVar(v.colorVar);
    s.appendChild(d);
    s.appendChild(document.createTextNode('y = ' + fmtVal(v.y)));
    el.appendChild(s);
  });
};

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
  refreshDots();
  plot.draw();
});
themeIcon();

/* ---------- wire up ---------- */

$('add-eq').addEventListener('click', () => addRow('', true));

EXAMPLES.forEach(ex => {
  const b = document.createElement('button');
  b.textContent = ex;
  b.addEventListener('click', () => {
    // fill the first empty row, or add a new one
    const empty = rows.find(r => !r.input.value.trim());
    if (empty) empty.input.value = ex;
    else addRow(ex);
    rebuild();
  });
  $('example-chips').appendChild(b);
});

$('copy-link').addEventListener('click', () => {
  navigator.clipboard.writeText(location.href).then(() => {
    const btn = $('copy-link');
    const old = btn.textContent;
    btn.textContent = 'Copied!';
    setTimeout(() => { btn.textContent = old; }, 1200);
  });
});
$('graph-reset').addEventListener('click', () => plot.resetView());
$('graph-download').addEventListener('click', () => plot.downloadPNG('newton-graph.png'));

document.addEventListener('keydown', e => {
  if (e.key === '/' && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) {
    e.preventDefault();
    (rows[0] || addRow()).input.focus();
  }
});

window.addEventListener('hashchange', () => {
  rows.splice(0).forEach(r => r.wrap.remove());
  if (!loadFromHash()) addRow('', false);
  rebuild();
});

/* ---------- init ---------- */

if (!loadFromHash()) addRow('sin(x)');
rebuild();
