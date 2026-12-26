/**
 * Safe scientific-calculator evaluator (no eval / Function).
 * Supports: + - * / ^ % ( ), unary minus, constants pi e, functions
 * sin cos tan asin acos atan sqrt cbrt log (base 10) ln abs exp, factorial "!".
 */

type Tok = { t: 'num'; v: number } | { t: 'op'; v: string } | { t: 'fn'; v: string } | { t: '('; } | { t: ')' };

const FUNCS = ['asin', 'acos', 'atan', 'sqrt', 'cbrt', 'sin', 'cos', 'tan', 'log', 'ln', 'abs', 'exp'];

function tokenize(src: string): Tok[] {
  const s = src.replace(/\s+/g, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/π/g, 'pi').replace(/√/g, 'sqrt');
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    const num = s.slice(i).match(/^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i);
    if (num) { out.push({ t: 'num', v: parseFloat(num[0]) }); i += num[0].length; continue; }
    if (s.startsWith('pi', i)) { out.push({ t: 'num', v: Math.PI }); i += 2; continue; }
    const fn = FUNCS.find((f) => s.startsWith(f, i));
    if (fn) { out.push({ t: 'fn', v: fn }); i += fn.length; continue; }
    if (c === 'e') { out.push({ t: 'num', v: Math.E }); i++; continue; }
    if ('+-*/^%!'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue; }
    if (c === '(') { out.push({ t: '(' }); i++; continue; }
    if (c === ')') { out.push({ t: ')' }); i++; continue; }
    throw new Error(`Unexpected "${c}"`);
  }
  // implicit multiplication: 2pi, 2(3), )(, 3sqrt(4)
  const res: Tok[] = [];
  for (const tk of out) {
    const prev = res[res.length - 1];
    const prevEnds = prev && (prev.t === 'num' || prev.t === ')' || (prev.t === 'op' && prev.v === '!'));
    if (prevEnds && (tk.t === 'num' || tk.t === '(' || tk.t === 'fn')) res.push({ t: 'op', v: '*' });
    res.push(tk);
  }
  return res;
}

function factorial(n: number) {
  if (n < 0 || !Number.isInteger(n) || n > 170) throw new Error('Invalid factorial');
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

export function evaluate(expr: string, angle: 'deg' | 'rad' = 'deg'): number {
  const toks = tokenize(expr);
  let pos = 0;
  const peek = () => toks[pos];
  const toRad = (x: number) => (angle === 'deg' ? (x * Math.PI) / 180 : x);
  const fromRad = (x: number) => (angle === 'deg' ? (x * 180) / Math.PI : x);

  // expr := term (('+'|'-') term)*
  const parseExpr = (): number => {
    let v = parseTerm();
    for (let t = peek(); t && t.t === 'op' && (t.v === '+' || t.v === '-'); t = peek()) {
      pos++;
      v = t.v === '+' ? v + parseTerm() : v - parseTerm();
    }
    return v;
  };
  // term := unary (('*'|'/'|'%') unary)*
  const parseTerm = (): number => {
    let v = parseUnary();
    for (let t = peek(); t && t.t === 'op' && '*/%'.includes(t.v); t = peek()) {
      pos++;
      const r = parseUnary();
      v = t.v === '*' ? v * r : t.v === '/' ? v / r : v % r;
    }
    return v;
  };
  const parseUnary = (): number => {
    const t = peek();
    if (t && t.t === 'op' && (t.v === '-' || t.v === '+')) {
      pos++;
      const v = parseUnary();
      return t.v === '-' ? -v : v;
    }
    return parsePow();
  };
  // pow := postfix ('^' unary)?   (right associative)
  const parsePow = (): number => {
    const base = parsePostfix();
    const t = peek();
    if (t && t.t === 'op' && t.v === '^') {
      pos++;
      return Math.pow(base, parseUnary());
    }
    return base;
  };
  const parsePostfix = (): number => {
    let v = parseAtom();
    for (let t = peek(); t && t.t === 'op' && t.v === '!'; t = peek()) {
      pos++;
      v = factorial(v);
    }
    return v;
  };
  const parseAtom = (): number => {
    const t = toks[pos++];
    if (!t) throw new Error('Incomplete expression');
    if (t.t === 'num') return t.v;
    if (t.t === '(') {
      const v = parseExpr();
      if (toks[pos]?.t !== ')') throw new Error('Missing )');
      pos++;
      return v;
    }
    if (t.t === 'fn') {
      const arg = parsePostfixOrGroup();
      switch (t.v) {
        case 'sin': return Math.sin(toRad(arg));
        case 'cos': return Math.cos(toRad(arg));
        case 'tan': return Math.tan(toRad(arg));
        case 'asin': return fromRad(Math.asin(arg));
        case 'acos': return fromRad(Math.acos(arg));
        case 'atan': return fromRad(Math.atan(arg));
        case 'sqrt': return Math.sqrt(arg);
        case 'cbrt': return Math.cbrt(arg);
        case 'log': return Math.log10(arg);
        case 'ln': return Math.log(arg);
        case 'abs': return Math.abs(arg);
        case 'exp': return Math.exp(arg);
      }
    }
    throw new Error('Unexpected token');
  };
  const parsePostfixOrGroup = (): number => parseUnary();

  const v = parseExpr();
  if (pos !== toks.length) throw new Error('Unexpected input');
  if (!Number.isFinite(v)) throw new Error('Math error');
  // trim floating noise like 0.1+0.2
  return Math.abs(v) < 1e-12 ? 0 : parseFloat(v.toPrecision(12));
}
