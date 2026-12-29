import { useEffect, useState } from 'react';
import { calm } from '@/lib/motion';

const STEP = 480;

/** 3, 2, 1 when the exam opens. The exam is ready behind it: the first key or tap ends it and works at once. */
export function StartCount({ onDone }: { onDone: () => void }) {
  const [n, setN] = useState(() => (calm() ? 0 : 3));
  useEffect(() => {
    if (!n) return onDone();
    const timer = setTimeout(() => setN(n - 1), STEP), stop = () => setN(0);
    addEventListener('pointerdown', stop);
    addEventListener('keydown', stop);
    return () => { clearTimeout(timer); removeEventListener('pointerdown', stop); removeEventListener('keydown', stop); };
  }, [n, onDone]);
  if (!n) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-[60] flex items-center justify-center" aria-hidden="true">
      <div className="start-count">
        <svg viewBox="0 0 120 120" fill="none" className="absolute inset-0 -rotate-90"><circle key={n} cx="60" cy="60" r="55" pathLength={1} /></svg>
        <span key={n}>{n}</span>
      </div>
    </div>
  );
}
