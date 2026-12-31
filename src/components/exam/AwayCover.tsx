import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import type { TimeOutside } from '@/hooks/useAwayClock';
import { AWAY_MS, clockText } from '@/lib/awayClock';

const useNow = (on: boolean) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!on) return; const timer = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(timer); }, [on]);
  return now;
};

/** Lies over the exam while it is not in full screen. The clock runs down to the pause. */
export const AwayCover = ({ outside, warns, max, afterLast, onBack }: { outside: TimeOutside | null; warns: boolean; max: number; /** "submitted", or "paused until ..." */ afterLast: string; onBack: () => void }) => {
  const now = useNow(true), left = outside && !outside.until ? Math.max(0, AWAY_MS - (now - outside.since)) : null;
  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardContent className="space-y-4 pt-6">
          <h2 className="text-xl font-semibold">Come back to full screen</h2>
          {warns && left !== null && (
            <div className="flex items-center gap-4 rounded-md border p-4">
              <p className={`font-mono text-4xl font-semibold tabular-nums ${left < 10_000 ? 'text-destructive' : ''}`} role="timer">{clockText(Math.ceil(left / 1000) * 1000)}</p>
              <p className="text-sm">Then your exam is paused, and only your teacher can let you continue.</p>
            </div>
          )}
          <p className="text-muted-foreground">
            Your time is running.{' '}
            {warns && `Leaving full screen, switching tabs or opening another window counts as a warning. After ${max} warnings your exam is ${afterLast}.`}
          </p>
          <Button onClick={onBack} className="w-full">Enter Fullscreen and Continue</Button>
        </CardContent>
      </Card>
    </div>
  );
};

/** On the pause screen: how long the student was outside. */
export const OutsideTime = ({ outside }: { outside: TimeOutside }) => {
  const now = useNow(!outside.until);
  return (
    <div className="mt-4 flex items-center gap-4 rounded-md border border-destructive p-4">
      <p className="font-mono text-4xl font-semibold tabular-nums text-destructive" role="timer">{clockText((outside.until ?? now) - outside.since)}</p>
      <p className="text-sm">{outside.until ? 'This long you were outside the exam.' : 'You are still outside. The clock goes on until you are back on this page.'} Your teacher sees it, with the recording.</p>
    </div>
  );
};
