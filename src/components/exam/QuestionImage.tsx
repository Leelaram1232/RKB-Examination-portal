import { useRef, useState, type PointerEvent, type WheelEvent } from 'react';
import { Minus, Plus, ZoomIn } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

interface QuestionImageProps {
  imageUrl: string;
  altText?: string;
  className?: string;
  /** The picture of an option: smaller, and a tap on it chooses the option. */
  compact?: boolean;
}

const MOST = 5;

/** A picture to look at closely: wheel, two fingers, double tap or the buttons; drag to move it. */
function Closer({ src, alt }: { src: string; alt: string }) {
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
        className={cn('flex h-[68dvh] touch-none select-none items-center justify-center overflow-hidden rounded border bg-white', view.z > 1 ? (held ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in')}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onWheel={(e: WheelEvent) => zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX, e.clientY)}
        onDoubleClick={(e) => (view.z > 1 ? setView({ z: 1, x: 0, y: 0 }) : zoomAt(2.5, e.clientX, e.clientY))}
      >
        <img src={src} alt={alt} draggable={false} className="h-full w-full object-contain p-3" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})`, transition: held ? 'none' : 'transform 0.18s ease-out' }} />
      </div>
      <div className="flex items-center justify-center gap-2">
        <Button variant="outline" size="icon" aria-label="Smaller" disabled={view.z <= 1} onClick={() => zoomAt(1 / 1.5)}><Minus className="h-4 w-4" /></Button>
        <span className="w-14 text-center text-sm tabular-nums" aria-live="polite">{Math.round(view.z * 100)}%</span>
        <Button variant="outline" size="icon" aria-label="Larger" disabled={view.z >= MOST} onClick={() => zoomAt(1.5)}><Plus className="h-4 w-4" /></Button>
      </div>
    </>
  );
}

export function QuestionImage({ imageUrl, altText = 'Question diagram', className = '', compact = false }: QuestionImageProps) {
  const [open, setOpen] = useState(false);
  const [broken, setBroken] = useState(false);
  if (broken) return null;

  return (
    <>
      <div className={cn('relative overflow-hidden rounded-lg border bg-muted/30', className)}>
        <img
          src={imageUrl}
          alt={altText}
          className={cn('mx-auto h-auto max-w-full object-contain', compact ? 'max-h-32 md:max-h-40' : 'max-h-64 cursor-zoom-in md:max-h-80')}
          onClick={compact ? undefined : () => setOpen(true)}
          onError={() => setBroken(true)}
          loading="lazy"
        />
        <Button
          type="button"
          variant="secondary"
          size={compact ? 'icon' : 'sm'}
          aria-label="Enlarge the picture"
          className={cn('absolute bottom-1 right-1 opacity-85 hover:opacity-100', compact && 'h-8 w-8')}
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(true); }}
        >
          <ZoomIn className={cn('h-4 w-4', !compact && 'mr-1')} />{!compact && 'Enlarge'}
        </Button>
      </div>
      {/* A tap beside the picture closes it. It must not reach the option underneath, or it would be chosen. */}
      <span className="contents" onClick={(e) => e.stopPropagation()}>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-5xl">
          <DialogTitle>{compact ? 'Picture of the option' : 'Picture of the question'}</DialogTitle>
          <DialogDescription className="sr-only">Zoom with the buttons, the mouse wheel or two fingers.</DialogDescription>
          <Closer src={imageUrl} alt={altText} />
        </DialogContent>
      </Dialog>
      </span>
    </>
  );
}

export default QuestionImage;
