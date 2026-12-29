import { Check, CloudOff, RefreshCw } from 'lucide-react';
import { ExamTimer } from './ExamTimer';
import { Logo } from '@/components/Logo';

interface ExamHeaderProps {
  examName: string;
  studentName: string;
  registrationNumber: string;
  endTime: Date;
  onTimeUp: () => void;
  violationCount?: number;
  maxViolations?: number;
  syncStatus?: 'synced' | 'syncing' | 'offline' | 'error';
  unsyncedCount?: number;
  totalSeconds?: number;
}

export function ExamHeader({
  examName,
  studentName,
  registrationNumber,
  endTime,
  onTimeUp,
  violationCount = 0,
  maxViolations = 3,
  syncStatus: status = 'synced',
  unsyncedCount = 0,
  totalSeconds,
}: ExamHeaderProps) {
  // Back online with nothing waiting: all is saved.
  const syncStatus = status === 'syncing' && !unsyncedCount ? 'synced' : status;
  const saving = {
    synced: ['All answers saved', 'text-muted-foreground'],
    syncing: [`Saving ${unsyncedCount} answer${unsyncedCount === 1 ? '' : 's'}`, 'text-muted-foreground'],
    offline: [unsyncedCount ? `No internet. ${unsyncedCount} answer${unsyncedCount === 1 ? '' : 's'} waiting, kept on this computer.` : 'No internet. All answers so far are saved.', 'text-warning font-medium'],
    error: [`${unsyncedCount} answer${unsyncedCount === 1 ? '' : 's'} not saved yet. Trying again.`, 'text-destructive font-medium'],
  }[syncStatus];
  const trouble = syncStatus === 'offline' || syncStatus === 'error';
  const Icon = trouble ? CloudOff : syncStatus === 'syncing' ? RefreshCw : Check;

  return (
    <header className="fixed inset-x-0 top-0 z-50 h-16 border-b bg-card">
      <div className="flex h-full items-center justify-between gap-4 px-4 lg:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Logo />
          <div className="min-w-0">
            <h1 className="truncate text-base font-semibold leading-tight">{examName}</h1>
            <p className="truncate text-xs text-muted-foreground">{studentName}, {registrationNumber}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-4">
          <div className={`text-right text-xs ${trouble ? 'max-w-[9rem] sm:max-w-none' : ''}`} role="status">
            <p key={syncStatus} className={`flex items-center justify-end gap-1.5 ${trouble ? 'title-in rounded bg-warning/10 px-2 py-1' : ''} ${saving[1]}`}>
              <Icon className={`h-4 w-4 shrink-0 ${syncStatus === 'synced' ? 'saved-tick text-success' : syncStatus === 'syncing' ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span className={trouble ? '' : 'sr-only sm:not-sr-only'}>{saving[0]}</span>
            </p>
            {violationCount > 0 && (
              <p className="font-medium text-destructive">Warnings: {violationCount} of {maxViolations}</p>
            )}
          </div>
          <ExamTimer endTime={endTime} onTimeUp={onTimeUp} total={totalSeconds} />
        </div>
      </div>
    </header>
  );
}
