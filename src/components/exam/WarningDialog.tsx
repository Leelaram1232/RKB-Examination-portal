import { Check, X } from 'lucide-react';
import { AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import type { LiveState } from '@/lib/proctorRules';
import { warningHelp } from '@/lib/warningHelp';
import { WatchFigure } from './WatchFigure';

export interface Warning { type: string; picture?: string | null; message?: string; /** Not counted: only has to be accepted. */ soft?: boolean; cloud?: boolean }

interface WarningDialogProps {
  open: boolean;
  warning: Warning | null;
  count: number;
  max: number;
  /** "submitted", or "paused until ..." */
  afterLast: string;
  /** What the camera check sees at this moment. Null: it does not run. */
  live: LiveState | null;
  onClose: () => void;
}

/** A warning about one thing: the picture that caused it, what to do, and whether it is over. */
export const WarningDialog = ({ open, warning, count, max, afterLast, live, onClose }: WarningDialogProps) => {
  if (!warning) return null;
  const help = warningHelp(warning.type), left = max - count, soft = warning.soft;
  const still = !!help.category && !!live?.now.includes(help.category);
  return (
    <AlertDialog open={open}>
      <AlertDialogContent className="max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle className={soft ? '' : 'text-destructive'}>{soft ? 'Please follow the exam rules' : left === 1 ? 'Last warning' : `Warning ${count} of ${max}`}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-4 text-left text-base text-foreground">
              <div className="flex items-center gap-4">
                {warning.picture
                  ? <img src={warning.picture} alt="What the camera saw" className="w-32 shrink-0 -scale-x-100 rounded-md border sm:w-40" />
                  : help.category && <WatchFigure category={help.category} where={live?.where} solved={!still} className="h-20 w-20" />}
                <div>
                  <p className="font-semibold">{warning.message || help.what}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{help.todo}</p>
                </div>
              </div>
              {help.category && live && (
                <p role="status" className={`flex items-center gap-2 rounded-md border px-3 py-2 text-sm font-medium ${still ? 'border-destructive text-destructive' : 'border-success text-success'}`}>
                  {still ? <X className="h-4 w-4 shrink-0" /> : <Check className="h-4 w-4 shrink-0" />}{still ? help.still : help.gone}
                </p>
              )}
              {soft ? <p className="text-sm">This does not count yet. The next time it does.</p> : (
                <div>
                  <div className="flex gap-1" aria-hidden="true">
                    {Array.from({ length: max }, (_, i) => <span key={i} className={`h-2 flex-1 rounded-full ${i < count ? 'bg-destructive' : 'bg-muted'} ${i === count - 1 ? 'exam-newest' : ''}`} />)}
                  </div>
                  <p className="mt-2 text-sm">{left <= 1 ? 'With the next warning' : `${left} more warnings and`} your exam is {afterLast}.</p>
                </div>
              )}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter><AlertDialogAction onClick={onClose}>{soft ? 'I understand' : 'Continue exam'}</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
