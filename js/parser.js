/* ==================================================================
   Expression parsing: shared tokenizer, LaTeX emitter, JS compiler
   ================================================================== */

export const FUNCS = ['arcsin', 'arccos', 'arctan', 'sqrt', 'abs', 'log', 'ln', 'sin', 'cos', 'tan'];
const NAMES = ['theta', 'pi'].concat(FUNCS).sort((a, b) => b.length - a.length);

export function tokenize(str) {
  const tokens = [];
  let i = 0;
  const isDigit = c => c >= '0' && c <= '9';
  const isLetter = c => /[a-zA-Z]/.test(c);
  while (i < str.length) {
    const c = str[i];
    if (c === ' ' || c === '\t') { i++; continue; }
    if (isDigit(c) || (c === '.' && isDigit(str[i + 1]))) {
      let j = i + 1;
      while (j < str.length && /[\d.]/.test(str[j])) j++;
      tokens.push({ t: 'num', v: str.slice(i, j) });
      i = j;
      continue;
    }
    if (isLetter(c)) {
      let j = i + 1;
      while (j < str.length && isLetter(str[j])) j++;
      let run = str.slice(i, j);
      while (run.length) {
        const name = NAMES.find(n => run.startsWith(n));
        if (name) {
          tokens.push({ t: FUNCS.includes(name) ? 'func' : 'var', v: name });
          run = run.slice(name.length);
        } else {
          tokens.push({ t: 'var', v: run[0] });
          run = run.slice(1);
        }
      }
      i = j;
      continue;
    }
    if ('+-*/^(),[]'.includes(c)) { tokens.push({ t: c }); i++; continue; }
    throw new Error('unsupported character: ' + c);
  }
  return tokens;
}

export function parseToLatex(tokens) {
  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  function expr() {
    let out = term();
    while (peek() && (peek().t === '+' || peek().t === '-')) {
      const op = next().t;
      const rhs = term();
      if (op === '+' && rhs.startsWith('-')) out += ' - ' + rhs.slice(1);
      else out += ' ' + op + ' ' + rhs;
    }
    return out;
  }

  function term() {
    const parts = [factor()];
    while (peek()) {
      const p = peek();
      if (p.t === '*') { next(); parts.push(factor()); }
      else if (p.t === '/') {
        next();
        parts[parts.length - 1] = '\\frac{' + parts[parts.length - 1] + '}{' + factor() + '}';
      }
      else if (p.t === 'num' || p.t === 'var' || p.t === 'func' || p.t === '(' || p.t === '[') {
        parts.push(factor());
      }
      else break;
    }
    return parts.join(' ');
  }

  function factor() {
    if (peek() && peek().t === '-') { next(); return '-' + factor(); }
    if (peek() && peek().t === '+') { next(); return factor(); }
    return power();
  }

  function power() {
    const base = atom();
    if (peek() && peek().t === '^') {
      next();
      return base + '^{' + factor() + '}';
    }
    return base;
  }

  function expect(t) {
    const tk = next();
    if (!tk || tk.t !== t) throw new Error('expected ' + t);
  }

  function atom() {
    const tk = next();
    if (!tk) throw new Error('unexpected end of expression');
    if (tk.t === 'num') return tk.v;
    if (tk.t === 'var') {
      if (tk.v === 'pi') return '\\pi';
      if (tk.v === 'theta') return '\\theta';
      return tk.v;
    }
    if (tk.t === 'func') {
      let arg;
      if (peek() && peek().t === '(') { next(); arg = expr(); expect(')'); }
      else arg = factor();
      switch (tk.v) {
        case 'sqrt': return '\\sqrt{' + arg + '}';
        case 'abs':  return '\\left|' + arg + '\\right|';
        case 'log':  return '\\log\\left(' + arg + '\\right)';
        case 'ln':   return '\\ln\\left(' + arg + '\\right)';
        default:     return '\\' + tk.v + '\\left(' + arg + '\\right)';
      }
    }
    if (tk.t === '(') { const inner = expr(); expect(')'); return '\\left(' + inner + '\\right)'; }
    if (tk.t === '[') {
      const items = [expr()];
      while (peek() && peek().t === ',') { next(); items.push(expr()); }
      expect(']');
      return '\\left[' + items.join(',\\ ') + '\\right]';
    }
    throw new Error('unexpected token: ' + tk.t);
  }

  const items = [expr()];
  while (peek() && peek().t === ',') { next(); items.push(expr()); }
  if (pos < tokens.length) throw new Error('unexpected trailing input');
  return items.join(',\\ ');
}

export function toLatex(str) {
  return parseToLatex(tokenize(str.replace(/\(over\)/g, '/')));
}

/* ---- compile a plain-math string into a JS function of x ---- */

const FUNC_JS = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan,
  sqrt: Math.sqrt, abs: Math.abs, log: Math.log, ln: Math.log,
};

export function parseToFn(tokens) {
  let pos = 0;
  let usesX = false;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  function expr() {
    let f = term();
    while (peek() && (peek().t === '+' || peek().t === '-')) {
      const op = next().t;
      const g = term(), h = f;
      f = op === '+' ? (x => h(x) + g(x)) : (x => h(x) - g(x));
    }
    return f;
  }

  function term() {
    let f = factor();
    while (peek()) {
      const p = peek();
      if (p.t === '*') { next(); const g = factor(), h = f; f = x => h(x) * g(x); }
      else if (p.t === '/') { next(); const g = factor(), h = f; f = x => h(x) / g(x); }
      else if (p.t === 'num' || p.t === 'var' || p.t === 'func' || p.t === '(') {
        const g = factor(), h = f;
        f = x => h(x) * g(x);
      }
      else break;
    }
    return f;
  }

  function factor() {
    if (peek() && peek().t === '-') { next(); const g = factor(); return x => -g(x); }
    if (peek() && peek().t === '+') { next(); return factor(); }
    return power();
  }

  function power() {
    const base = atom();
    if (peek() && peek().t === '^') {
      next();
      const exp = factor();
      return x => Math.pow(base(x), exp(x));
    }
    return base;
  }

  function expect(t) {
    const tk = next();
    if (!tk || tk.t !== t) throw new Error('expected ' + t);
  }

  function atom() {
    const tk = next();
    if (!tk) throw new Error('unexpected end');
    if (tk.t === 'num') { const v = parseFloat(tk.v); return () => v; }
    if (tk.t === 'var') {
      if (tk.v === 'x') { usesX = true; return x => x; }
      if (tk.v === 'pi') return () => Math.PI;
      if (tk.v === 'e') return () => Math.E;
      if (tk.v === 'C') return () => 0;
      throw new Error('unknown variable: ' + tk.v);
    }
    if (tk.t === 'func') {
      const fn = FUNC_JS[tk.v];
      let arg;
      if (peek() && peek().t === '(') { next(); arg = expr(); expect(')'); }
      else arg = factor();
      return x => fn(arg(x));
    }
    if (tk.t === '(') { const inner = expr(); expect(')'); return inner; }
    throw new Error('unexpected token: ' + tk.t);
  }

  const f = expr();
  if (pos < tokens.length) throw new Error('unexpected trailing input');
  return { fn: f, usesX };
}

export function compile(str) {
  return parseToFn(tokenize(str.replace(/\(over\)/g, '/').replace(/[\[\]]/g, '')));
}

export function evalConst(str) {
  const c = compile(str);
  const v = c.fn(0);
  if (!isFinite(v)) throw new Error('not a finite constant');
  return v;
}
