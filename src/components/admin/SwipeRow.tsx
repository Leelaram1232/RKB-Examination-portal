import { useRef, type ComponentProps, type TouchEvent } from 'react';
import { TableRow } from '@/components/ui/table';

const FAR = 96;
/** On a phone the row slides under the finger: right for yes, left for no. The buttons stay for everybody else. */
export function SwipeRow({ onRight, onLeft, ...props }: ComponentProps<typeof TableRow> & { onRight?: () => void; onLeft?: () => void }) {
  const from = useRef<{ x: number; y: number; dx: number; side: boolean } | null>(null);
  if (!onRight && !onLeft) return <TableRow {...props} />;
  const put = (row: HTMLElement, dx: number) => {
    row.style.transform = dx ? `translateX(${dx}px)` : '';
    row.style.transition = dx ? 'none' : '';
    if (dx) row.dataset.swipe = dx > 0 ? 'yes' : 'no'; else delete row.dataset.swipe;
    row.style.setProperty('--far', String(Math.min(1, Math.abs(dx) / FAR)));
  };
  return (
    <TableRow
      {...props}
      className={`swipe-row ${props.className ?? ''}`}
      onTouchStart={(e: TouchEvent<HTMLTableRowElement>) => { from.current = innerWidth < 768 && e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, side: false } : null; }}
      onTouchMove={(e) => {
        const f = from.current;
        if (!f) return;
        const dx = e.touches[0].clientX - f.x, dy = e.touches[0].clientY - f.y;
        if (!f.side && Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { from.current = null; return; } // scrolling
        if (!f.side && Math.abs(dx) < 14) return;
        f.side = true;
        f.dx = Math.max(-150, Math.min(150, dx));
        put(e.currentTarget, f.dx);
      }}
      onTouchEnd={(e) => {
        const f = from.current;
        from.current = null;
        put(e.currentTarget, 0);
        if (f?.side && f.dx >= FAR) onRight?.();
        else if (f?.side && f.dx <= -FAR) onLeft?.();
      }}
      onTouchCancel={(e) => { from.current = null; put(e.currentTarget, 0); }}
    />
  );
}
