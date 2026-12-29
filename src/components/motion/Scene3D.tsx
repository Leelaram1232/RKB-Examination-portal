import { useEffect, useRef, useState, type ReactNode } from 'react';
import { calm } from '@/lib/motion';
import type { OpenScene, Show } from '@/three/stage';
import { cn } from '@/lib/utils';

let works: boolean | undefined;
/** Is this device strong enough, and does the person want movement? */
function strongEnough() {
  if (calm()) return false;
  const n = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if ((n.hardwareConcurrency ?? 4) < 4 || (n.deviceMemory ?? 4) < 3 || n.connection?.saveData) return false;
  if (works === undefined) {
    const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
    works = !!gl;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }
  return works;
}

interface Props<P> { load: () => Promise<{ default: OpenScene<P> }>; props: P; /** The simple picture, for weak devices and until the scene is there. */ simple: ReactNode; className?: string }

/** A real 3D scene. Its code comes after the page is ready, only here, and the simple picture stays when it cannot run. */
export function Scene3D<P>({ load, props, simple, className }: Props<P>) {
  const box = useRef<HTMLDivElement>(null);
  const show = useRef<Show<P> | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const [on, setOn] = useState(false);

  useEffect(() => {
    if (!strongEnough()) return;
    let gone = false;
    const stop = () => { show.current?.close(); show.current = null; if (!gone) setOn(false); };
    const start = async () => {
      try {
        const { default: open } = await load();
        if (gone || !box.current?.clientWidth) return;
        show.current = open(box.current, latest.current, () => { works = false; stop(); });
        setOn(true);
      } catch (e) { console.warn('[3d] the simple picture stays:', e); stop(); }
    };
    const later = window.requestIdleCallback ? requestIdleCallback(start, { timeout: 2500 }) : window.setTimeout(start, 600);
    return () => { gone = true; if (window.cancelIdleCallback) cancelIdleCallback(later); else clearTimeout(later); stop(); };
  }, []);
  useEffect(() => { show.current?.update(props); }, [props]);

  return (
    <div className={cn('relative', className)}>
      <div ref={box} className={cn('absolute inset-0 transition-opacity duration-500', on ? 'opacity-100' : 'opacity-0')} data-scene={on ? 'on' : 'off'} />
      {!on && simple}
    </div>
  );
}
