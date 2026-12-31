import { useEffect, useRef, useState } from 'react';
import { AWAY_MS } from '@/lib/awayClock';

/** After a reload there is a moment to come back, but the clock does not start again. */
const RELOAD_MS = 10_000;
/** After the teacher allowed the exam: this much longer to come back, the student may not be at the computer. */
const ALLOWED_MS = 40_000;
interface Away { since: number; late: boolean; id?: string }
/** `until` is empty while the student is still outside. */
export interface TimeOutside { since: number; until?: number }

interface Handlers {
  pickerOpen: () => boolean;
  /** Outside for too long. */
  onLate: () => void;
  /** Back again. `id` is the warning for leaving. */
  onBack: (id: string | undefined, seconds: number) => void;
}

/**
 * Measures how long the student is outside: not in full screen, in another tab, or in another window. When the exam is paused
 * because of it, the clock goes on until the student looks at the page again. Gives the time outside, also for a while after it.
 */
export function useAwayClock(on: boolean, paused: boolean, sessionId: string | undefined, handlers: Handlers) {
  const [outside, setOutside] = useState<TimeOutside | null>(null);
  const away = useRef<Away | null>(null);
  const tell = useRef(handlers);
  tell.current = handlers;
  const isPaused = useRef(paused);
  isPaused.current = paused;
  /** The warning for leaving, so its length can be written down later. */
  const left = useRef<{ id: string; at: number } | null>(null);

  useEffect(() => {
    if (!on || !sessionId) return;
    const key = `exam_away_${sessionId}`;
    const read = <T,>(name: string): T | null => { try { return JSON.parse(sessionStorage.getItem(name) || 'null'); } catch { return null; } };
    const keep = (name: string, value: unknown) => { try { sessionStorage.setItem(name, JSON.stringify(value)); } catch { /* only for a reload */ } };
    // The page was reloaded on the pause screen
    if (isPaused.current) setOutside(read<TimeOutside>(`${key}_last`));

    const link = (a: Away) => { if (!a.id && left.current && left.current.at >= a.since - 3000) a.id = left.current.id; };
    const end = () => {
      const a = away.current;
      if (!a) return;
      const until = Date.now();
      link(a);
      tell.current.onBack(a.id, (until - a.since) / 1000);
      sessionStorage.removeItem(key);
      away.current = null;
      setOutside({ since: a.since, until });
      keep(`${key}_last`, { since: a.since, until });
    };
    let last = Date.now(), wasPaused = isPaused.current;
    const look = () => {
      const now = Date.now(), passed = now - last, pause = isPaused.current;
      last = now;
      // The teacher allowed the exam while the student is still outside: a new chance to come back.
      const allowed = wasPaused && !pause;
      if (allowed) end();
      wasPaused = pause;
      const here = !document.hidden && document.hasFocus() && (pause || !!document.fullscreenElement || !document.documentElement.requestFullscreen); // the pause screen needs no full screen, some browsers have none
      if (here) return end();
      if (!away.current) {
        const old = read<Away>(key);
        if (pause && !old) return; // during a pause nobody has to stay
        // Paused already: the whole time counts. Otherwise a slow reload is not held against the student,
        // and a page reloaded before the server knew of the pause is late again.
        away.current = old ? { ...old, since: pause ? old.since : Math.max(old.since, now - RELOAD_MS), late: pause } : { since: allowed ? now + ALLOWED_MS : now, late: false };
        setOutside({ since: away.current.since });
      }
      const a = away.current;
      // Choosing the screen to share takes as long as it takes.
      if (tell.current.pickerOpen()) { a.since += passed; setOutside({ since: a.since }); }
      link(a);
      if (!a.late && !pause && now - a.since >= AWAY_MS) { a.late = true; tell.current.onLate(); }
      keep(key, a);
    };
    look();
    const timer = setInterval(look, 500);
    // Also a short look at another tab, between two looks of the timer
    document.addEventListener('fullscreenchange', look);
    document.addEventListener('visibilitychange', look);
    window.addEventListener('focus', look);
    window.addEventListener('blur', look);
    // Submitted or another page: the time outside ends here. A reload does not run this.
    return () => { clearInterval(timer); document.removeEventListener('fullscreenchange', look); document.removeEventListener('visibilitychange', look); window.removeEventListener('focus', look); window.removeEventListener('blur', look); end(); };
  }, [on, sessionId]);

  return { outside, leftWith: (id: string) => { left.current = { id, at: Date.now() }; } };
}
