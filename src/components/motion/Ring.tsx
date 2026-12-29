import { cn } from '@/lib/utils';

/** A ring that shows how much is done, or how much is left (0 to 1). */
export const Ring = ({ part, size = 18, width = 3, className }: { part: number; size?: number; width?: number; className?: string }) => {
  const r = (size - width) / 2, p = Math.max(0, Math.min(1, part));
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} fill="none" strokeWidth={width} aria-hidden="true" className={cn('shrink-0 -rotate-90', className)}>
      <circle cx={size / 2} cy={size / 2} r={r} stroke="currentColor" opacity={0.18} />
      <circle cx={size / 2} cy={size / 2} r={r} stroke="currentColor" strokeLinecap={p ? 'round' : 'butt'} pathLength={1} strokeDasharray={`${p} 2`} style={{ transition: 'stroke-dasharray 0.5s ease-out' }} />
    </svg>
  );
};
