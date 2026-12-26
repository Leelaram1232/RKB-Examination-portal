import { CENTRE } from '@/lib/centre';

interface ExamBlockedOverlayProps {
  violationCount: number;
  maxViolations: number;
  reason?: string;
  recentViolations?: { type: string; timestamp: string }[];
}

export const ExamBlockedOverlay = ({ violationCount, maxViolations, reason, recentViolations = [] }: ExamBlockedOverlayProps) => (
  <div className="fixed inset-0 z-[200] flex items-center justify-center overflow-y-auto bg-background p-4">
    <main className="w-full max-w-lg rounded-md border border-t-4 border-t-destructive bg-card p-6 sm:p-8">
      <h1 className="text-2xl font-semibold">Your exam is blocked</h1>
      <p className="mt-3">
        You reached {violationCount} of {maxViolations} warnings. Your answers up to now are saved.
      </p>
      {reason && <p className="mt-3 text-sm"><span className="text-muted-foreground">Last warning:</span> <span className="font-medium">{reason}</span></p>}
      {recentViolations.length > 1 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-medium">All warnings</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">{recentViolations.map((v, i) => <li key={i}>{v.type}</li>)}</ul>
        </details>
      )}
      <div className="mt-6 border-t pt-5 text-sm">
        <p className="font-medium">Was this a mistake? Keep this page open and call {CENTRE.phone}.</p>
        <p className="mt-1 text-muted-foreground">Your teacher can unblock you, and you continue where you stopped.</p>
      </div>
    </main>
  </div>
);
