import { useEffect, useRef, useState } from 'react';
import { calm } from '@/lib/motion';

const MS = 700;
const NUMBER = /\d[\d,]*(?:\.\d+)?/;
const first = (text: string) => { const m = text.match(NUMBER); return m ? Number(m[0].replace(/,/g, '')) : null; };

/** Counts from the old number to the new one, "120.5 / 300" too: only the first number moves. It ends with exactly `value`. */
export function CountUp({ value }: { value: string | number }) {
  const text = typeof value === 'number' ? value.toLocaleString('en-IN') : value;
  const from = useRef(0);
  const [shown, setShown] = useState<string | null>(() => (calm() || document.hidden ? null : text.replace(NUMBER, '0')));

  useEffect(() => {
    const to = first(text), start = from.current;
    if (to === null || to === start || calm() || document.hidden) { from.current = to ?? 0; setShown(null); return; }
    const decimals = text.match(NUMBER)![0].split('.')[1]?.length ?? 0;
    const began = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const part = Math.min(1, Math.max(0, (now - began) / MS));
      const at = start + (to - start) * (1 - (1 - part) ** 3);
      from.current = at;
      if (part === 1) { from.current = to; return setShown(null); }
      setShown(text.replace(NUMBER, at.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })));
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    // A tab in the background draws no frames, so the number must not wait for them.
    const done = setTimeout(() => { cancelAnimationFrame(frame); from.current = to; setShown(null); }, MS + 300);
    return () => { cancelAnimationFrame(frame); clearTimeout(done); };
  }, [text]);

  return <>{shown ?? text}</>;
}
