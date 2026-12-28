import { useEffect, useRef } from 'react';
import { toast } from 'sonner';

const EVERY_MS = 10 * 60_000, AT_MOST_MS = 60_000;
const MAIN_FILE = /\/assets\/index-[\w-]+\.js/;

/**
 * The app on a phone or tablet stays open for days. When the website has a new version, the next page the admin goes to
 * opens with it. The page they are on is never reloaded by itself: something may be half written there.
 */
export function useNewVersion(pathname: string) {
  const ready = useRef(false), page = useRef(pathname);

  useEffect(() => {
    const mine = [...document.scripts].map((s) => s.src.match(MAIN_FILE)?.[0]).find(Boolean);
    if (!mine) return; // while developing
    let last = 0;
    const look = async () => {
      if (ready.current || document.hidden || Date.now() - last < AT_MOST_MS) return;
      last = Date.now();
      try {
        const answer = await fetch('/', { cache: 'no-store' });
        const live = answer.ok ? (await answer.text()).match(MAIN_FILE)?.[0] : undefined;
        if (!live || live === mine || sessionStorage.getItem('rkb-tried-version') === live) return;
        ready.current = true;
        sessionStorage.setItem('rkb-tried-version', live); // once, also when the reload brings an old copy
        toast('A new version is ready', { id: 'new-version', duration: 20_000, action: { label: 'Update', onClick: () => window.location.reload() } });
      } catch { /* no connection: at the next look */ }
    };
    void look();
    const timer = setInterval(look, EVERY_MS);
    document.addEventListener('visibilitychange', look);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', look); };
  }, []);

  useEffect(() => {
    if (page.current === pathname) return;
    page.current = pathname;
    if (ready.current) window.location.reload(); // the address is already the new page's
  }, [pathname]);
}
