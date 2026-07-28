/* ==================================================================
   Reusable canvas function plotter
   Spec shape: {
     curves: [{ fn, label, colorVar, hidden? }],
     points: [{ x, y }],
     shade:  { fn, a, b } | null,
     areaValue: string | null,
     xrange: [a, b],
   }
   Interactions: drag to pan, wheel/pinch to zoom, double-click reset,
   hover crosshair with per-curve markers.
   ================================================================== */

export function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function sampleFinite(fn, xmin, xmax, n) {
  const vals = [];
  for (let i = 0; i < n; i++) {
    const x = xmin + (i / (n - 1)) * (xmax - xmin);
    let y;
    try { y = fn(x); } catch (e) { y = NaN; }
    if (isFinite(y) && Math.abs(y) < 1e6) vals.push(y);
  }
  return vals;
}

export function autoView(spec) {
  const [xmin, xmax] = spec.xrange || [-10, 10];
  let vals = [];
  spec.curves.filter(c => !c.hidden).forEach(c => { vals = vals.concat(sampleFinite(c.fn, xmin, xmax, 300)); });
  (spec.points || []).forEach(p => vals.push(p.y));
  if (!vals.length) return { xmin, xmax, ymin: -5, ymax: 5 };
  vals.sort((a, b) => a - b);
  let lo = vals[Math.floor(vals.length * 0.04)];
  let hi = vals[Math.ceil(vals.length * 0.96) - 1];
  if (!isFinite(lo)) lo = -5;
  if (!isFinite(hi)) hi = 5;
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  // keep the x-axis in view when it's nearby
  const span = hi - lo;
  if (lo > 0 && lo < span) lo = 0;
  if (hi < 0 && -hi < span) hi = 0;
  const pad = (hi - lo) * 0.12;
  return { xmin, xmax, ymin: lo - pad, ymax: hi + pad };
}

function niceStep(range, target) {
  const rough = range / target;
  const mag = Math.pow(10, Math.floor(Math.log10(rough)));
  for (const m of [1, 2, 5, 10]) {
    if (rough <= m * mag) return m * mag;
  }
  return 10 * mag;
}

function fmtTick(v) {
  if (Math.abs(v) < 1e-10) return '0';
  const a = Math.abs(v);
  if (a >= 10000 || a < 0.001) return v.toExponential(0);
  return parseFloat(v.toPrecision(4)).toString();
}

export class Plot {
  constructor(canvas) {
    this.canvas = canvas;
    this.spec = null;
    this.view = null;
    this.hoverX = null;   // data-space x for the crosshair, or null
    this.onHover = null;  // callback: ({x, values:[{label,colorVar,y}]}) | null
    this._pointers = new Map();
    this._dragging = null;
    this._pinch = null;
    this._bind();
    window.addEventListener('resize', () => this.draw());
  }

  visibleCurves() {
    return this.spec ? this.spec.curves.filter(c => !c.hidden) : [];
  }

  setSpec(spec, keepView = false) {
    this.spec = spec;
    if (!spec) this.view = null;
    else if (!keepView || !this.view) this.view = autoView(spec);
    this.draw();
  }

  resetView() {
    if (this.spec) { this.view = autoView(this.spec); this.draw(); }
  }

  draw() {
    const canvas = this.canvas;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 600;
    const h = canvas.clientHeight || 280;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!this.spec || !this.view) return;

    const { xmin, xmax, ymin, ymax } = this.view;
    const X = x => ((x - xmin) / (xmax - xmin)) * w;
    const Y = y => h - ((y - ymin) / (ymax - ymin)) * h;

    const gridCol = cssVar('--plot-grid');
    const axisCol = cssVar('--plot-axis');
    const textCol = cssVar('--muted');

    // grid + ticks
    ctx.lineWidth = 1;
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillStyle = textCol;
    const xstep = niceStep(xmax - xmin, 8);
    const ystep = niceStep(ymax - ymin, 6);
    ctx.strokeStyle = gridCol;
    for (let gx = Math.ceil(xmin / xstep) * xstep; gx <= xmax; gx += xstep) {
      const px = X(gx);
      ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, h); ctx.stroke();
    }
    for (let gy = Math.ceil(ymin / ystep) * ystep; gy <= ymax; gy += ystep) {
      const py = Y(gy);
      ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(w, py); ctx.stroke();
    }

    // axes
    ctx.strokeStyle = axisCol;
    ctx.lineWidth = 1.4;
    if (ymin < 0 && ymax > 0) { const py = Y(0); ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(w, py); ctx.stroke(); }
    if (xmin < 0 && xmax > 0) { const px = X(0); ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, h); ctx.stroke(); }

    // tick labels (drawn after axes so they sit on top)
    const y0 = (ymin < 0 && ymax > 0) ? Y(0) : h - 4;
    for (let gx = Math.ceil(xmin / xstep) * xstep; gx <= xmax; gx += xstep) {
      if (Math.abs(gx) > 1e-10) ctx.fillText(fmtTick(gx), X(gx) + 3, Math.min(Math.max(y0 - 4, 10), h - 4));
    }
    const x0 = (xmin < 0 && xmax > 0) ? X(0) : 4;
    for (let gy = Math.ceil(ymin / ystep) * ystep; gy <= ymax; gy += ystep) {
      if (Math.abs(gy) > 1e-10) ctx.fillText(fmtTick(gy), Math.min(Math.max(x0 + 4, 4), w - 30), Y(gy) - 3);
    }

    // shaded area
    if (this.spec.shade) {
      const { fn, a, b } = this.spec.shade;
      const col = cssVar('--plot-1');
      ctx.beginPath();
      const n = 200;
      let started = false;
      for (let i = 0; i <= n; i++) {
        const x = a + (i / n) * (b - a);
        let y; try { y = fn(x); } catch (e) { y = 0; }
        if (!isFinite(y)) y = 0;
        if (!started) { ctx.moveTo(X(x), Y(0)); started = true; }
        ctx.lineTo(X(x), Y(y));
      }
      ctx.lineTo(X(b), Y(0));
      ctx.closePath();
      ctx.fillStyle = col + '2e'; // hex alpha
      ctx.fill();
    }

    // curves
    const yspan = ymax - ymin;
    this.visibleCurves().forEach(c => {
      ctx.strokeStyle = cssVar(c.colorVar);
      ctx.lineWidth = 2;
      ctx.beginPath();
      const n = Math.max(w * 2, 400);
      let prevOk = false, prevY = 0;
      for (let i = 0; i <= n; i++) {
        const x = xmin + (i / n) * (xmax - xmin);
        let y;
        try { y = c.fn(x); } catch (e) { y = NaN; }
        const ok = isFinite(y) && Math.abs(y) < 1e6;
        if (ok && prevOk && Math.abs(y - prevY) > yspan * 3) prevOk = false; // asymptote break
        if (ok) {
          if (prevOk) ctx.lineTo(X(x), Y(y));
          else ctx.moveTo(X(x), Y(y));
        }
        prevOk = ok;
        if (ok) prevY = y;
      }
      ctx.stroke();
    });

    // points
    (this.spec.points || []).forEach(p => {
      if (!isFinite(p.y)) return;
      ctx.beginPath();
      ctx.arc(X(p.x), Y(p.y), 4.5, 0, Math.PI * 2);
      ctx.fillStyle = cssVar('--plot-pt');
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = cssVar('--card');
      ctx.stroke();
    });

    // hover crosshair
    if (this.hoverX != null && this.hoverX >= xmin && this.hoverX <= xmax) {
      const px = X(this.hoverX);
      ctx.strokeStyle = axisCol;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, h); ctx.stroke();
      ctx.setLineDash([]);
      this.visibleCurves().forEach(c => {
        let y; try { y = c.fn(this.hoverX); } catch (e) { y = NaN; }
        if (!isFinite(y) || y < ymin || y > ymax) return;
        ctx.beginPath();
        ctx.arc(px, Y(y), 3.5, 0, Math.PI * 2);
        ctx.fillStyle = cssVar(c.colorVar);
        ctx.fill();
      });
    }
  }

  downloadPNG(filename) {
    if (!this.spec) return;
    const canvas = this.canvas;
    const out = document.createElement('canvas');
    out.width = canvas.width;
    out.height = canvas.height;
    const ctx = out.getContext('2d');
    ctx.fillStyle = cssVar('--input-bg');
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(canvas, 0, 0);
    out.toBlob(blob => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename || 'graph.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
  }

  _setHover(dataX) {
    this.hoverX = dataX;
    this.draw();
    if (!this.onHover) return;
    if (dataX == null || !this.spec) { this.onHover(null); return; }
    const values = this.visibleCurves().map(c => {
      let y; try { y = c.fn(dataX); } catch (e) { y = NaN; }
      return { label: c.label, colorVar: c.colorVar, y };
    });
    this.onHover({ x: dataX, values });
  }

  _bind() {
    const canvas = this.canvas;

    canvas.addEventListener('pointerdown', e => {
      if (!this.view) return;
      if (this.hoverX != null) this._setHover(null);
      this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      canvas.setPointerCapture(e.pointerId);
      if (this._pointers.size === 2) {
        const [p1, p2] = [...this._pointers.values()];
        this._pinch = {
          view: { ...this.view },
          d0: Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1,
          m0: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 },
        };
        this._dragging = null;
      } else if (this._pointers.size === 1) {
        this._dragging = { px: e.clientX, py: e.clientY, view: { ...this.view } };
        canvas.classList.add('panning');
      }
    });

    canvas.addEventListener('pointermove', e => {
      if (!this.view) return;

      // hover crosshair while no button/touch is active
      if (this._pointers.size === 0) {
        const rect = canvas.getBoundingClientRect();
        const fx = (e.clientX - rect.left) / rect.width;
        this._setHover(this.view.xmin + fx * (this.view.xmax - this.view.xmin));
        return;
      }

      if (!this._pointers.has(e.pointerId)) return;
      this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this._pinch && this._pointers.size === 2) {
        const [p1, p2] = [...this._pointers.values()];
        const d1 = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
        const m1 = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
        const rect = canvas.getBoundingClientRect();
        const v = this._pinch.view;
        const k = this._pinch.d0 / d1;
        // data coords under the starting midpoint stay under the current midpoint
        const fx0 = (this._pinch.m0.x - rect.left) / rect.width;
        const fy0 = 1 - (this._pinch.m0.y - rect.top) / rect.height;
        const cx = v.xmin + fx0 * (v.xmax - v.xmin);
        const cy = v.ymin + fy0 * (v.ymax - v.ymin);
        const sx = (v.xmax - v.xmin) * k;
        const sy = (v.ymax - v.ymin) * k;
        const fx1 = (m1.x - rect.left) / rect.width;
        const fy1 = 1 - (m1.y - rect.top) / rect.height;
        this.view = {
          xmin: cx - fx1 * sx, xmax: cx + (1 - fx1) * sx,
          ymin: cy - fy1 * sy, ymax: cy + (1 - fy1) * sy,
        };
        this.draw();
      } else if (this._dragging) {
        const w = canvas.clientWidth, h = canvas.clientHeight;
        const v = this._dragging.view;
        const dx = (e.clientX - this._dragging.px) / w * (v.xmax - v.xmin);
        const dy = (e.clientY - this._dragging.py) / h * (v.ymax - v.ymin);
        this.view = { xmin: v.xmin - dx, xmax: v.xmax - dx, ymin: v.ymin + dy, ymax: v.ymax + dy };
        this.draw();
      }
    });

    const endPointer = e => {
      this._pointers.delete(e.pointerId);
      this._pinch = null;
      if (this._pointers.size === 1 && this.view) {
        const [p] = [...this._pointers.values()];
        this._dragging = { px: p.x, py: p.y, view: { ...this.view } };
      } else {
        this._dragging = null;
        canvas.classList.remove('panning');
      }
    };
    canvas.addEventListener('pointerup', endPointer);
    canvas.addEventListener('pointercancel', endPointer);
    canvas.addEventListener('pointerleave', () => {
      if (this._pointers.size === 0 && this.hoverX != null) this._setHover(null);
    });

    canvas.addEventListener('wheel', e => {
      if (!this.view) return;
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const fx = (e.clientX - rect.left) / rect.width;
      const fy = 1 - (e.clientY - rect.top) / rect.height;
      const v = this.view;
      const k = e.deltaY > 0 ? 1.18 : 1 / 1.18;
      const cx = v.xmin + fx * (v.xmax - v.xmin);
      const cy = v.ymin + fy * (v.ymax - v.ymin);
      this.view = {
        xmin: cx - (cx - v.xmin) * k,
        xmax: cx + (v.xmax - cx) * k,
        ymin: cy - (cy - v.ymin) * k,
        ymax: cy + (v.ymax - cy) * k,
      };
      this.draw();
    }, { passive: false });

    canvas.addEventListener('dblclick', () => this.resetView());
  }
}
