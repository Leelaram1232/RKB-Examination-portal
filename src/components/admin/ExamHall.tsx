import { useMemo, useRef } from 'react';
import { Scene3D } from '@/components/motion/Scene3D';
import type { HallProps, Seat, SeatState } from '@/three/hall';
import { cn } from '@/lib/utils';

const load = () => import('@/three/hall');
const KEY: [SeatState, string, string][] = [['ok', 'Writing', 'bg-success'], ['paused', 'Paused', 'bg-[#e0a100]'], ['off', 'Not connected or camera off', 'bg-destructive']];

/** The exam hall from above. A tap on a desk goes to the student in the list below. */
export function ExamHall({ seats, onOpen }: HallProps) {
  const open = useRef(onOpen);
  open.current = onOpen;
  // A new list comes every few seconds. Only a real change goes to the scene.
  const same = JSON.stringify(seats);
  const props = useMemo<HallProps>(() => ({ seats: JSON.parse(same) as Seat[], onOpen: (id) => open.current(id) }), [same]);
  return (
    <section aria-label="Exam hall" className="overflow-hidden rounded border bg-card">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b px-4 py-3 text-sm">
        <h2 className="mr-auto font-semibold">Exam hall</h2>
        {KEY.map(([state, text, look]) => <span key={state} className="flex items-center gap-1.5 text-muted-foreground"><span className={cn('h-2.5 w-2.5 rounded-sm', look)} />{text} {seats.filter((s) => s.state === state).length}</span>)}
      </div>
      <Scene3D load={load} props={props} className="h-[clamp(220px,38vh,380px)] bg-gradient-to-b from-background to-muted" simple={
        <div className="flex h-full flex-wrap content-start gap-2 overflow-auto p-4">
          {seats.map((s) => <button key={s.id} type="button" title={s.name} aria-label={s.name} onClick={() => onOpen(s.id)} className={cn('h-9 w-11 rounded-sm transition-transform hover:scale-110', KEY.find(([k]) => k === s.state)![2])} />)}
        </div>
      } />
    </section>
  );
}
