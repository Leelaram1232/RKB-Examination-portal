import { useLayoutEffect, useRef } from 'react';
import { cn } from '@/lib/utils';

interface Props {
  /** What the current item depends on. */
  at: unknown;
  side: 'left' | 'top' | 'bottom';
}

/** One gold bar that slides to the current item of the menu it stands in. The menu needs `relative`, its current item aria-current. */
export function GoldBar({ at, side }: Props) {
  const bar = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = bar.current, menu = el?.parentElement;
    if (!menu || !el) return;
    let placed = false;
    const place = () => {
      const item = menu.querySelector<HTMLElement>('[aria-current]');
      el.style.opacity = item ? '1' : '0';
      if (!item || !item.offsetWidth) return;
      // The first time it is just there. After that it slides.
      if (!placed && !el.dataset.placed) { el.style.transition = 'none'; requestAnimationFrame(() => { el.style.transition = ''; }); }
      placed = true;
      el.dataset.placed = '1';
      if (side === 'left') { el.style.transform = `translateY(${item.offsetTop}px)`; el.style.height = `${item.offsetHeight}px`; }
      else {
        el.style.transform = `translate(${item.offsetLeft}px, ${side === 'bottom' ? item.offsetTop + item.offsetHeight - 2 : item.offsetTop}px)`;
        el.style.width = `${item.offsetWidth}px`;
      }
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(menu);
    return () => watch.disconnect();
  }, [at, side]);
  return (
    <span ref={bar} aria-hidden="true" className={cn('pointer-events-none absolute left-0 top-0 !m-0 bg-gold transition-[transform,width,height,opacity] duration-300 ease-out', side === 'left' ? 'w-[3px]' : 'h-0.5')} />
  );
}
