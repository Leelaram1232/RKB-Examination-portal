import { useState, useEffect } from 'react';
import { Ring } from '@/components/motion/Ring';
import { cn } from '@/lib/utils';

interface ExamTimerProps {
  endTime: Date;
  onTimeUp: () => void;
  /** The whole time of the exam in seconds, for the ring. */
  total?: number;
}

const secondsTo = (end: Date) => Math.max(0, Math.floor((end.getTime() - Date.now()) / 1000));
const two = (n: number) => String(n).padStart(2, '0');

export function ExamTimer({ endTime, onTimeUp, total }: ExamTimerProps) {
  const [left, setLeft] = useState(() => secondsTo(endTime));

  useEffect(() => {
    const tick = () => {
      const now = secondsTo(endTime);
      setLeft(now);
      if (now <= 0) onTimeUp();
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [endTime, onTimeUp]);

  const hours = Math.floor(left / 3600);
  // The last 10 and the last 5 minutes change the colour slowly. Nothing blinks.
  return (
    <div
      role="timer"
      className={cn(
        'flex items-center gap-2.5 rounded-md border px-3 py-1.5 leading-tight transition-colors duration-1000',
        left <= 300 ? 'border-destructive bg-destructive/10 text-destructive' : left <= 600 && 'border-warning bg-warning/10 text-warning'
      )}
    >
      {!!total && <Ring part={left / total} size={30} width={4} className={cn('hidden transition-colors duration-1000 min-[420px]:block', left > 600 && 'text-gold')} />}
      <span className="text-right">
        <span className="block text-[11px]">Time left</span>
        <span className="block text-lg font-semibold tabular-nums">{hours > 0 && `${two(hours)}:`}{two(Math.floor((left % 3600) / 60))}:{two(left % 60)}</span>
      </span>
    </div>
  );
}
