import { describe, it, expect } from 'vitest';
import { tokenize, toLatex, compile, evalConst } from '../js/parser.js';

describe('tokenize', () => {
  it('splits numbers, variables, and operators', () => {
    expect(tokenize('2x+1')).toEqual([
      { t: 'num', v: '2' },
      { t: 'var', v: 'x' },
      { t: '+' },
      { t: 'num', v: '1' },
    ]);
  });

  it('recognizes multi-letter names greedily (arcsin before sin)', () => {
    expect(tokenize('arcsin(x)')).toEqual([
      { t: 'func', v: 'arcsin' },
      { t: '(' },
      { t: 'var', v: 'x' },
      { t: ')' },
    ]);
  });

  it('splits adjacent single-letter variables', () => {
    expect(tokenize('ab')).toEqual([
      { t: 'var', v: 'a' },
      { t: 'var', v: 'b' },
    ]);
  });

  it('treats pi and theta as variables, not functions', () => {
    expect(tokenize('pitheta')).toEqual([
      { t: 'var', v: 'pi' },
      { t: 'var', v: 'theta' },
    ]);
  });

  it('handles decimals with a leading dot', () => {
    expect(tokenize('.5x')).toEqual([
      { t: 'num', v: '.5' },
      { t: 'var', v: 'x' },
    ]);
  });

  it('throws on unsupported characters', () => {
    expect(() => tokenize('x$')).toThrow(/unsupported character/);
  });
});

describe('toLatex', () => {
  it('renders powers and implicit multiplication', () => {
    expect(toLatex('x^2+2x')).toBe('x^{2} + 2 x');
  });

  it('renders (over) and / as fractions', () => {
    expect(toLatex('pi(over)2')).toBe('\\frac{\\pi}{2}');
    expect(toLatex('1/x')).toBe('\\frac{1}{x}');
  });

  it('renders functions with wrapped arguments', () => {
    expect(toLatex('sqrt(x+1)')).toBe('\\sqrt{x + 1}');
    expect(toLatex('abs(x)')).toBe('\\left|x\\right|');
    expect(toLatex('ln(x)')).toBe('\\ln\\left(x\\right)');
    expect(toLatex('sin(x)cos(x)')).toBe('\\sin\\left(x\\right) \\cos\\left(x\\right)');
  });

  it('handles unary minus and plus-minus folding', () => {
    expect(toLatex('-x^2')).toBe('-x^{2}');
    expect(toLatex('1+-2')).toBe('1 - 2');
  });

  it('renders parentheses and bracket lists', () => {
    expect(toLatex('(x+1)(x-1)')).toBe('\\left(x + 1\\right) \\left(x - 1\\right)');
    expect(toLatex('[1,2]')).toBe('\\left[1,\\ 2\\right]');
  });

  it('renders comma-separated top-level expressions', () => {
    expect(toLatex('1,2')).toBe('1,\\ 2');
  });

  it('throws on malformed input', () => {
    expect(() => toLatex('x+')).toThrow();
    expect(() => toLatex('(x')).toThrow(/expected/);
  });
});

describe('compile', () => {
  const f = (src, x = 0) => compile(src).fn(x);

  it('evaluates polynomials', () => {
    expect(f('x^2+2x', 3)).toBe(15);
    expect(f('x^2-1', -2)).toBe(3);
  });

  it('supports implicit multiplication', () => {
    expect(f('2x', 4)).toBe(8);
    expect(f('2(x+1)', 2)).toBe(6);
  });

  it('makes exponentiation right-associative', () => {
    expect(f('2^3^2')).toBe(512);
  });

  it('applies unary minus', () => {
    expect(f('-x', 2)).toBe(-2);
    expect(f('-x^2', 3)).toBe(-9); // -(x^2), not (-x)^2
  });

  it('knows constants', () => {
    expect(f('pi')).toBeCloseTo(Math.PI);
    expect(f('e')).toBeCloseTo(Math.E);
    expect(f('x^2/2 + C', 2)).toBe(2); // integration constant treated as 0
  });

  it('evaluates functions', () => {
    expect(f('sin(pi(over)2)')).toBeCloseTo(1);
    expect(f('sqrt(x)', 16)).toBe(4);
    expect(f('abs(-3)')).toBe(3);
    expect(f('ln(e)')).toBeCloseTo(1);
  });

  it('reports whether x is used', () => {
    expect(compile('x+1').usesX).toBe(true);
    expect(compile('pi').usesX).toBe(false);
  });

  it('strips brackets from API list results', () => {
    expect(f('[2]')).toBe(2);
  });

  it('throws on unknown variables', () => {
    expect(() => compile('y+1')).toThrow(/unknown variable/);
  });
});

describe('evalConst', () => {
  it('evaluates constant expressions', () => {
    expect(evalConst('pi(over)2')).toBeCloseTo(Math.PI / 2);
    expect(evalConst('2^3')).toBe(8);
  });

  it('rejects non-finite values', () => {
    expect(() => evalConst('1/0')).toThrow(/finite/);
  });
});
