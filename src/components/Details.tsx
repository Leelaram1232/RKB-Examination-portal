import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Label and value rows. Rows without a value are left out. */
export const Details = ({ rows, className }: { rows: [string, ReactNode][]; className?: string }) => (
  <dl className={cn('divide-y border-y text-sm', className)}>
    {rows.filter(([, value]) => value !== null && value !== undefined && value !== '').map(([label, value]) => (
      <div key={label} className="flex flex-wrap justify-between gap-x-6 gap-y-0.5 py-2.5">
        <dt className="text-muted-foreground">{label}</dt>
        <dd className="min-w-0 break-words font-medium sm:text-right">{value}</dd>
      </div>
    ))}
  </dl>
);
