import { useMemo } from 'react';
import { CountUp } from '@/components/motion/CountUp';
import { Scene3D } from '@/components/motion/Scene3D';
import type { PodiumProps } from '@/three/podium';
import { cn } from '@/lib/utils';

const load = () => import('@/three/podium');
export interface Winner { name: string; marks: number }

/** The three best students. `party` goes up when the results are published. */
export function Podium({ winners, total, party }: { winners: Winner[]; total: number; party: number }) {
  const props = useMemo<PodiumProps>(() => ({ places: winners.length, party }), [winners.length, party]);
  const order = [1, 0, 2]; // the second stands on the left, the first in the middle
  return (
    <section aria-label="The best three" className="mb-6 overflow-hidden rounded border bg-gradient-to-b from-card to-muted">
      <Scene3D load={load} props={props} className="h-48 sm:h-60" simple={
        <div className="mx-auto flex h-full max-w-md items-end justify-center gap-2 px-4 pt-4" aria-hidden="true">
          {order.map((i) => winners[i] && <div key={i} className={cn('flex flex-1 items-start justify-center rounded-t bg-foreground pt-3 text-2xl font-bold', i ? 'text-background' : 'text-gold', ['h-36', 'h-24', 'h-16'][i])}>{i + 1}</div>)}
        </div>
      } />
      <ol className="mx-auto grid max-w-md grid-cols-3 gap-2 border-t border-transparent px-3 pb-4 pt-2 text-center">
        {winners.map((w, i) => (
          <li key={i} className="row-start-1 min-w-0" style={{ gridColumn: order.indexOf(i) + 1 }}>
            <p className="line-clamp-2 text-sm font-semibold">{w.name}</p>
            <p className="text-sm tabular-nums text-muted-foreground"><CountUp value={`${w.marks} / ${total}`} /></p>
          </li>
        ))}
      </ol>
    </section>
  );
}
