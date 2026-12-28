import { useEffect, useRef } from 'react';

const AWAY_MS = 15_000; // choosing a file or a photo also hides the page for a moment

/** Runs when the admin comes back to the page after a while, so what others changed meanwhile is there without a reload. */
export function useOnReturn(refresh: () => void) {
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    let left = document.hidden ? Date.now() : 0;
    const change = () => {
      if (document.hidden) { left = Date.now(); return; }
      if (left && Date.now() - left >= AWAY_MS) latest.current();
      left = 0;
    };
    document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change);
  }, []);
}
