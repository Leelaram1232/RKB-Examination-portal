import { forwardRef, useState } from 'react';
import { addDays, format, isSameDay, isValid, parseISO, startOfDay } from 'date-fns';
import { CalendarIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

interface DateFieldProps {
  /** A day as YYYY-MM-DD, or empty. */
  value: string;
  onChange: (value: string) => void;
  /** First and last day that can be chosen, as YYYY-MM-DD. */
  min?: string;
  max?: string;
  id?: string;
  className?: string;
}

const day = (value?: string) => {
  const d = value ? parseISO(value) : undefined;
  return d && isValid(d) ? d : undefined;
};

const QUICK = [['Today', 0], ['Tomorrow', 1], ['In a week', 7]] as const;

/** A date: one tap opens the calendar on that month, one tap on a day chooses it and closes. */
export const DateField = forwardRef<HTMLButtonElement, DateFieldProps>(({ value, onChange, min, max, className, ...props }, ref) => {
  const [open, setOpen] = useState(false);
  const chosen = day(value), from = day(min), to = day(max);
  const today = startOfDay(new Date());
  const outside = (d: Date) => (!!from && d < from) || (!!to && d > to);
  const pick = (d: Date) => { onChange(format(d, 'yyyy-MM-dd')); setOpen(false); };
  const years = [today.getFullYear(), ...(chosen ? [chosen.getFullYear()] : [])];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button ref={ref} type="button" variant="outline" className={cn('w-full justify-start px-3 text-left font-normal', !chosen && 'text-muted-foreground', className)} {...props}>
          <span className="truncate">{chosen ? format(chosen, 'EEE, d MMM yyyy') : 'Pick a date'}</span>
          <CalendarIcon className="ml-auto h-4 w-4 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start" collisionPadding={8}>
        <Calendar
          mode="single"
          initialFocus
          selected={chosen}
          defaultMonth={chosen ?? (from && from > today ? from : today)}
          fromYear={Math.min(...years) - 1}
          toYear={Math.max(...years) + 3}
          disabled={outside}
          onSelect={(_, clicked) => pick(clicked)}
        />
        <div className="flex gap-2 border-t p-3">
          {QUICK.map(([name, days]) => {
            const d = addDays(today, days);
            return (
              <Button key={name} type="button" size="sm" variant={chosen && isSameDay(d, chosen) ? 'secondary' : 'outline'} className="flex-1 px-2" disabled={outside(d)} onClick={() => pick(d)}>
                {name}
              </Button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
});
DateField.displayName = 'DateField';
