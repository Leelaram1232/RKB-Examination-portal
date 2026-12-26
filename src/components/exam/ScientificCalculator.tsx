import { useState } from 'react';
import { X } from 'lucide-react';
import { evaluate } from '@/lib/calcEval';

const KEYS: string[][] = [
  ['sin(', 'cos(', 'tan(', 'log(', 'ln('],
  ['asin(', 'acos(', 'atan(', '√(', '^'],
  ['7', '8', '9', '÷', '('],
  ['4', '5', '6', '×', ')'],
  ['1', '2', '3', '-', 'π'],
  ['0', '.', '!', '+', 'e'],
];

/** Floating scientific calculator for exams that allow it (all maths runs locally, no eval). */
export function ScientificCalculator({ onClose }: { onClose: () => void }) {
  const [expr, setExpr] = useState('');
  const [result, setResult] = useState<string>('');
  const [angle, setAngle] = useState<'deg' | 'rad'>('deg');

  const calc = () => {
    try {
      const v = evaluate(expr, angle);
      setResult(String(v));
    } catch (e) {
      setResult(e instanceof Error ? e.message : 'Error');
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Scientific calculator"
      className="fixed bottom-24 left-4 z-[55] w-72 rounded-xl border bg-card shadow-2xl p-3 select-none"
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); calc(); }
        if (e.key === 'Escape') onClose();
      }}
    >
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-semibold">Calculator</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="text-xs px-2 py-0.5 rounded border"
            onClick={() => setAngle((a) => (a === 'deg' ? 'rad' : 'deg'))}
            aria-label={`Angle unit: ${angle}. Click to switch`}
          >
            {angle.toUpperCase()}
          </button>
          <button type="button" onClick={onClose} aria-label="Close calculator" className="p-1 rounded hover:bg-muted">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
      <input
        value={expr}
        onChange={(e) => setExpr(e.target.value)}
        className="w-full rounded border bg-background px-2 py-1 font-mono text-sm"
        aria-label="Expression"
        autoFocus
      />
      <output className="block text-right font-mono text-lg min-h-7 mt-1 break-all" aria-live="polite">{result}</output>
      <div className="grid grid-cols-5 gap-1 mt-2">
        {KEYS.flat().map((k) => (
          <button key={k} type="button" className="rounded border py-1.5 text-sm hover:bg-muted" onClick={() => setExpr((x) => x + k)}>
            {k.replace('(', '')}
          </button>
        ))}
        <button type="button" className="rounded border py-1.5 text-sm hover:bg-muted col-span-2" onClick={() => { setExpr(''); setResult(''); }}>AC</button>
        <button type="button" className="rounded border py-1.5 text-sm hover:bg-muted" onClick={() => setExpr((x) => x.slice(0, -1))} aria-label="Delete">⌫</button>
        <button type="button" className="rounded bg-primary text-primary-foreground py-1.5 text-sm col-span-2" onClick={calc}>=</button>
      </div>
    </div>
  );
}
