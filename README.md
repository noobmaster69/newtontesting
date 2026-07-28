# Newton — Symbolic Math Solver

A small, dependency-free web app that solves, typesets, and graphs symbolic math. It wraps the
[newton-api](https://github.com/aunyks/newton-api) for symbolic computation, renders input and
results as LaTeX with [KaTeX](https://katex.org/), and plots results on an interactive canvas.

## Features

- **15 operations** across algebra (simplify, factor, zeroes), calculus (derive, integrate,
  tangent line, area under curve), trigonometry, and more
- **Live LaTeX preview** of the expression as you type
- **Interactive graphing** — plots f(x) alongside its derivative/antiderivative/tangent line,
  marks roots, shades definite-integral areas; drag to pan, scroll or pinch to zoom,
  double-click to reset, download as PNG
- **Shareable links** — every solve is encoded in the URL hash, so you can copy a link that
  reproduces it; back/forward navigation re-solves
- **History** — the last 20 solves persist in `localStorage`; click to restore, or press
  <kbd>↑</kbd>/<kbd>↓</kbd> in the expression field to cycle through them shell-style
- **Light/dark theme** with system-preference detection
- **Dedicated grapher page** (`graph.html`) — plot any functions of x with no API involved:
  multiple curves with per-curve colors and show/hide toggles, live re-plot as you type,
  LaTeX previews, hover crosshair with value readout, shareable links, PNG export

## Expression syntax

| Write | Meaning |
| --- | --- |
| `x^2 + 2x` | powers and implicit multiplication |
| `pi`, `e`, `theta` | constants / symbols |
| `(over)` or `/` | fractions, e.g. `pi(over)2` |
| `sqrt(x)`, `abs(x)` | square root, absolute value |
| `sin`, `cos`, `tan`, `arcsin`, `arccos`, `arctan` | trig functions |
| `log(x)`, `ln(x)` | logarithms |

Press <kbd>/</kbd> anywhere to focus the expression input.

## Development

Everything is static — `index.html` (solver), `graph.html` (grapher), `styles.css`, and ES modules:

- [`js/parser.js`](js/parser.js) — tokenizer, LaTeX emitter, and a compiler that turns
  expressions into JS functions for plotting (pure functions, fully unit-tested)
- [`js/plot.js`](js/plot.js) — reusable canvas plotter (pan/zoom/pinch, hover crosshair,
  autoscaling, PNG export) shared by both pages
- [`js/app.js`](js/app.js) — solver UI, API calls, history
- [`js/graph-page.js`](js/graph-page.js) — the interactive grapher page

```sh
npm start        # serve locally (http://localhost:3000)
npm test         # run the parser test suite (vitest)
```

ES modules require a server; opening `index.html` via `file://` won't work.

## Deployment

Deployed on [Vercel](https://vercel.com) as a static site — no build step. Note that the app
calls the community instance of the Newton API at `newton.vercel.app`, which is occasionally
rate-limited; for reliability you can [deploy your own](https://github.com/aunyks/newton-api)
and change `API_BASE` in `js/app.js`.

## Credits

- Symbolic math by [newton-api](https://github.com/aunyks/newton-api)
- Math typesetting by [KaTeX](https://katex.org/)
