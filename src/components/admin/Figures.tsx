import { ReactNode } from 'react';
import { CountUp } from '@/components/motion/CountUp';
import { cn } from '@/lib/utils';

const cols: Record<number, string> = { 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3', 4: 'sm:grid-cols-4', 5: 'sm:grid-cols-5' };

/** A row of numbers: [label, value]. */
export const Figures = ({ items, className }: { items: [string, ReactNode][]; className?: string }) => (
  <dl className={cn('grid grid-cols-2 gap-px overflow-hidden rounded border bg-border', cols[items.length], className)}>
    {items.map(([label, value]) => (
      <div key={label} className="bg-card px-4 py-3">
        <dt className="text-sm text-muted-foreground">{label}</dt>
        <dd className="mt-0.5 text-xl font-semibold tabular-nums">{typeof value === 'number' ? <CountUp value={value} /> : value}</dd>
      </div>
    ))}
  </dl>
);
