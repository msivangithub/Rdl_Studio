// Evaluates a report ratio, written in SQL over sums (e.g. "SUM([GrossProfit]) / NULLIF(SUM([PurRate]), 0)"),
// on sums already added up in memory. Same NULL rules as SQL: anything with NULL is NULL, NULLIF(a, b) is NULL when a = b.
// Supports numbers, SUM([x]) or [x], + - * /, unary minus, ( ), NULLIF, ISNULL / COALESCE, CAST(... AS type).
export function ratioFn(text) {
  const toks = String(text).match(/\d+(?:\.\d+)?|\[\w+\]|[A-Za-z_]\w*|[-+*/(),]/g) || [];
  let i = 0;
  const peek = () => toks[i], eat = (x) => { if (x && toks[i]?.toUpperCase() !== x) throw new Error(`ratio: expected ${x} in ${text}`); return toks[i++]; };
  const bin = (a, b, f) => (env) => { const x = a(env), y = b(env); return x == null || y == null ? null : f(x, y); };
  function expr() { let a = term(); while (peek() === '+' || peek() === '-') { const op = eat(), b = term(); a = op === '+' ? bin(a, b, (x, y) => x + y) : bin(a, b, (x, y) => x - y); } return a; }
  function term() { let a = unary(); while (peek() === '*' || peek() === '/') { const op = eat(), b = unary(); a = op === '*' ? bin(a, b, (x, y) => x * y) : bin(a, b, (x, y) => (y === 0 ? null : x / y)); } return a; }
  function unary() { if (peek() === '-') { eat(); const a = unary(); return (e) => { const v = a(e); return v == null ? null : -v; }; } if (peek() === '+') { eat(); return unary(); } return atom(); }
  function args() { eat('('); const list = [expr()]; while (peek() === ',') { eat(); list.push(expr()); } eat(')'); return list; }
  function atom() {
    const tk = eat();
    if (tk === undefined) throw new Error(`ratio: unexpected end of ${text}`);
    if (tk === '(') { const a = expr(); eat(')'); return a; }
    if (/^\d/.test(tk)) { const v = Number(tk); return () => v; }
    if (tk[0] === '[') { const n = tk.slice(1, -1); return (e) => (e[n] == null ? null : Number(e[n])); }
    const fn = tk.toUpperCase();
    if (fn === 'SUM') { const [a] = args(); return a; }
    if (fn === 'CAST') { eat('('); const a = expr(); eat('AS'); eat(); let d = 0; while (i < toks.length && !(d === 0 && peek() === ')')) { const x = eat(); if (x === '(') d++; else if (x === ')') d--; } eat(')'); return a; }
    if (fn === 'NULLIF') { const [a, b] = args(); return (e) => { const x = a(e), y = b(e); return x != null && y != null && x === y ? null : x; }; }
    if (fn === 'ISNULL' || fn === 'COALESCE') { const list = args(); return (e) => { for (const f of list) { const v = f(e); if (v != null) return v; } return null; }; }
    throw new Error(`ratio: ${tk} is not supported in ${text}`);
  }
  try {
    const f = expr();
    if (i !== toks.length) throw new Error(`ratio: could not read ${text}`);
    return (env) => { const v = f(env); return v == null || !Number.isFinite(v) ? null : Math.round(v * 1e8) / 1e8; };
  } catch (e) {
    return () => null; // unsupported expression: the ratio shows blank rather than a wrong number
  }
}
