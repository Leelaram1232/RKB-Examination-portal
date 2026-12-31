import type { TimeOutside } from '@/hooks/useAwayClock';
import { CENTRE } from '@/lib/centre';
import { OutsideTime } from './AwayCover';

interface ExamBlockedOverlayProps {
  /** 'teacher' when the teacher paused it, 'outside' after too long outside the exam, otherwise the warnings did. */
  reason?: string | null;
  violationCount: number;
  maxViolations: number;
  lastWarning?: string;
  outside?: TimeOutside | null;
  message?: string;
  onMessageRead: () => void;
}

export const ExamBlockedOverlay = ({ reason, violationCount, maxViolations, lastWarning, outside, message, onMessageRead }: ExamBlockedOverlayProps) => (
  <div className="fixed inset-0 z-[200] flex items-center justify-center overflow-y-auto bg-background p-4">
    <main className="w-full max-w-lg rounded-md border border-t-4 border-t-destructive bg-card p-6 sm:p-8" role="alert">
      <h1 className="text-2xl font-semibold">Your exam is paused</h1>
      <p className="mt-3">
        {reason === 'teacher' ? 'Your teacher paused it.' : reason === 'outside' ? 'You left the exam and did not come back in time.' : `You have ${violationCount} warnings, and ${maxViolations} are the limit.`} Your answers are kept and your time has stopped.
      </p>
      {reason === 'outside' && outside && <OutsideTime outside={outside} />}
      {reason !== 'teacher' && reason !== 'outside' && lastWarning && <p className="mt-3 text-sm"><span className="text-muted-foreground">Last warning:</span> <span className="font-medium">{lastWarning}</span></p>}
      {message && (
        <div className="mt-4 rounded-md border bg-muted p-4 text-sm">
          <p className="font-medium">Message from your teacher</p>
          <p className="mt-1 whitespace-pre-wrap">{message}</p>
          <button type="button" className="mt-2 underline" onClick={onMessageRead}>I have read it</button>
        </div>
      )}
      <div className="mt-6 border-t pt-5 text-sm">
        <p className="font-medium">Keep this page open and tell your teacher, or call {CENTRE.phone}.</p>
        <p className="mt-1 text-muted-foreground">You can't continue by yourself. When your teacher allows it, you continue here with the time you had left.</p>
      </div>
    </main>
  </div>
);
