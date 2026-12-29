/** A small calculator for the working of the AI. AIs often have the right formula and then calculate wrong. No eval. */
const FUNCTIONS: Record<string, (x: number) => number> = {
  sqrt: Math.sqrt, cbrt: Math.cbrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
  ln: Math.log, log: Math.log10, log10: Math.log10, exp: Math.exp, abs: Math.abs,
};
const factorial = (n: number) => { if (!Number.isInteger(n) || n < 0 || n > 170) return NaN; let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };

/** "2*sqrt(3)^2 + 5!/60" gives 8. Null when it is not plain arithmetic. */
export function calculate(expression: unknown): number | null {
  const text = String(expression ?? '').replace(/\s+/g, '').replace(/\*\*/g, '^').replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-').replace(/π/g, 'pi');
  if (!text || text.length > 400) return null;
  const parts = text.match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?|[a-z]+\d*|[-+*/^()!]/gi);
  if (!parts || parts.join('') !== text) return null;
  let at = 0;
  const bad = () => { throw new Error('not arithmetic'); };
  const sum = (): number => { let v = product(); while (parts[at] === '+' || parts[at] === '-') v = parts[at++] === '+' ? v + product() : v - product(); return v; };
  const product = (): number => { let v = sign(); while (parts[at] === '*' || parts[at] === '/') v = parts[at++] === '*' ? v * sign() : v / sign(); return v; };
  const sign = (): number => (parts[at] === '-' ? (at++, -sign()) : parts[at] === '+' ? (at++, sign()) : power());
  const power = (): number => { let v = value(); while (parts[at] === '!') { at++; v = factorial(v); } if (parts[at] === '^') { at++; v = v ** sign(); } return v; };
  const value = (): number => {
    const p = parts[at++];
    if (p === undefined) return bad();
    if (p === '(') { const v = sum(); if (parts[at++] !== ')') bad(); return v; }
    if (/^[\d.]/.test(p)) return Number(p);
    if (p === 'pi') return Math.PI;
    if (p === 'e') return Math.E;
    const f = Object.hasOwn(FUNCTIONS, p.toLowerCase()) ? FUNCTIONS[p.toLowerCase()] : bad();
    if (parts[at++] !== '(') bad();
    const v = sum();
    if (parts[at++] !== ')') bad();
    return f(v);
  };
  try {
    const v = sum();
    return at === parts.length && Number.isFinite(v) ? v : null;
  } catch { return null; }
}
