import type { Category, Direction } from '@/lib/proctorRules';

const TURN: Record<Direction, { x: number; y: number; arrow: number }> = {
  left: { x: -9, y: 0, arrow: 0 }, right: { x: 9, y: 0, arrow: 180 }, up: { x: 0, y: -7, arrow: 90 }, down: { x: 0, y: 8, arrow: -90 },
};

/** A small drawing of what the camera sees: the head turned the way it is turned, with an arrow back to the screen. */
export const WatchFigure = ({ category, where, solved, className = 'h-14 w-14' }: { category?: Category; where?: Direction; solved?: boolean; className?: string }) => {
  const turn = !solved && (category === 'looking_away' || category === 'looking_down_often') ? TURN[where ?? 'down'] : null;
  const missing = !solved && category === 'no_face';
  return (
    <svg viewBox="0 0 64 64" className={`${className} shrink-0 ${solved ? 'text-success' : 'text-destructive'}`} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="3" width="58" height="58" rx="10" className="text-border" stroke="currentColor" strokeWidth="2" />
      {!solved && category === 'multiple_people' && <g opacity=".55"><circle cx="46" cy="25" r="7" /><path d="M36 54c0-9 4-15 10-15s10 5 10 13" /></g>}
      <g strokeDasharray={missing ? '3 5' : undefined}>
        <path d="M14 55c1-10 8-14 18-14s17 4 18 14" />
        <circle cx="32" cy="26" r="13" fill="hsl(var(--card))" />
        {!missing && (
          <g style={{ transform: `translate(${turn?.x ?? 0}px, ${turn?.y ?? 0}px)`, transition: 'transform .35s ease' }}>
            <path d="M27 24v1M37 24v1" />
            <path d={solved ? 'M27 31c2 2.5 8 2.5 10 0' : 'M28 32h8'} />
          </g>
        )}
      </g>
      {turn && (
        <g style={{ transform: `rotate(${turn.arrow}deg)`, transformOrigin: '32px 26px' }}>
          <g className="exam-back text-warning" stroke="currentColor"><path d="M8 26h9M13 21l5 5-5 5" /></g>
        </g>
      )}
      {!solved && category === 'phone' && <g><rect x="42" y="33" width="13" height="22" rx="2.5" fill="hsl(var(--card))" /><path d="M39 57l19-27" /></g>}
    </svg>
  );
};
