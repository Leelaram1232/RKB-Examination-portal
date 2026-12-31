import { useRef, useState, type PointerEvent, type ReactNode, type WheelEvent } from 'react';
import { Minus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const MOST = 5;

/** Something to look at closely, a picture or a video: wheel, two fingers, double tap or the buttons; drag to move it. */
export function ZoomBox({ children, className, extra }: { children: ReactNode; className?: string; /** Stands beside the buttons. */ extra?: ReactNode }) {
  const [view, setView] = useState({ z: 1, x: 0, y: 0 });
  const box = useRef<HTMLDivElement>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const [held, setHeld] = useState(false);

  const fit = (z: number, x: number, y: number) => {
    const zoom = Math.max(1, Math.min(MOST, z)), w = box.current?.clientWidth ?? 0, h = box.current?.clientHeight ?? 0;
    const far = (size: number, at: number) => Math.max(-(size * (zoom - 1)) / 2, Math.min((size * (zoom - 1)) / 2, at));
    return { z: zoom, x: far(w, x), y: far(h, y) };
  };
  /** The point under the finger or the mouse stays where it is. */
  const zoomAt = (by: number, cx?: number, cy?: number) => setView((v) => {
    const r = box.current!.getBoundingClientRect(), z = Math.max(1, Math.min(MOST, v.z * by)), k = z / v.z;
    const px = cx === undefined ? 0 : cx - r.left - r.width / 2, py = cy === undefined ? 0 : cy - r.top - r.height / 2;
    return fit(z, px - (px - v.x) * k, py - (py - v.y) * k);
  });
  const down = (e: PointerEvent) => { e.currentTarget.setPointerCapture(e.pointerId); fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); setHeld(true); };
  const move = (e: PointerEvent) => {
    const all = fingers.current, was = all.get(e.pointerId);
    if (!was) return;
    const now = { x: e.clientX, y: e.clientY }, other = [...all].find(([id]) => id !== e.pointerId)?.[1];
    all.set(e.pointerId, now);
    if (other) zoomAt(Math.hypot(now.x - other.x, now.y - other.y) / Math.max(1, Math.hypot(was.x - other.x, was.y - other.y)), (now.x + other.x) / 2, (now.y + other.y) / 2);
    else setView((v) => fit(v.z, v.x + now.x - was.x, v.y + now.y - was.y));
  };
  const up = (e: PointerEvent) => { fingers.current.delete(e.pointerId); if (!fingers.current.size) setHeld(false); };

  return (
    <>
      <div
        ref={box}
        className={cn('flex h-[68dvh] touch-none select-none items-center justify-center overflow-hidden rounded border bg-white', view.z > 1 ? (held ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in', className)}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onWheel={(e: WheelEvent) => zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX, e.clientY)}
        onDoubleClick={(e) => (view.z > 1 ? setView({ z: 1, x: 0, y: 0 }) : zoomAt(2.5, e.clientX, e.clientY))}
      >
        <div className="h-full w-full" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})`, transition: held ? 'none' : 'transform 0.18s ease-out' }}>{children}</div>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button variant="outline" size="icon" aria-label="Smaller" disabled={view.z <= 1} onClick={() => zoomAt(1 / 1.5)}><Minus className="h-4 w-4" /></Button>
        <span className="w-14 text-center text-sm tabular-nums" aria-live="polite">{Math.round(view.z * 100)}%</span>
        <Button variant="outline" size="icon" aria-label="Larger" disabled={view.z >= MOST} onClick={() => zoomAt(1.5)}><Plus className="h-4 w-4" /></Button>
        {extra}
      </div>
    </>
  );
}
