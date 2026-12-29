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
}

export function ExamHeader({
  examName,
  studentName,
  registrationNumber,
  endTime,
  onTimeUp,
  violationCount = 0,
  maxViolations = 3,
  syncStatus = 'synced',
  unsyncedCount = 0,
}: ExamHeaderProps) {
  const saving = {
    synced: ['All answers saved', 'text-muted-foreground'],
    syncing: [`Saving ${unsyncedCount} answer${unsyncedCount === 1 ? '' : 's'}`, 'text-muted-foreground'],
    offline: [unsyncedCount ? `No internet. ${unsyncedCount} answer${unsyncedCount === 1 ? '' : 's'} waiting, kept on this computer.` : 'No internet. All answers so far are saved.', 'text-warning font-medium'],
    error: [`${unsyncedCount} answer${unsyncedCount === 1 ? '' : 's'} not saved yet. Trying again.`, 'text-destructive font-medium'],
  }[syncStatus];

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
          <div className={`text-right text-xs ${syncStatus === 'offline' || syncStatus === 'error' ? 'max-w-[9rem] sm:max-w-none' : 'hidden sm:block'}`} role="status">
            <p className={saving[1]}>{saving[0]}</p>
            {violationCount > 0 && (
              <p className="font-medium text-destructive">Warnings: {violationCount} of {maxViolations}</p>
            )}
          </div>
          <ExamTimer endTime={endTime} onTimeUp={onTimeUp} />
        </div>
      </div>
    </header>
  );
}
