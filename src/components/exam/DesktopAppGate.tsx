import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { BarePanel } from '@/components/layout/Panel';
import { EXAM_NEEDS_INSTALLED_APP, desktopLink, installDesktopApp, isLaptopOrDesktop, useDesktopApp } from '@/lib/desktopApp';

interface Props {
  /** What to open in the installed window. Without it, this only gets the computer ready. */
  exam?: { id: string; token?: string };
  /** Shown only on a laptop or desktop, and only in the installed window while EXAM_NEEDS_INSTALLED_APP is on. */
  children: ReactNode;
}

export function DesktopAppGate({ exam, children }: Props) {
  const { inWindow, canInstall, justInstalled } = useDesktopApp();

  if (!isLaptopOrDesktop()) {
    return (
      <BarePanel title="Use a laptop or desktop">
        <p className="text-muted-foreground">
          Exams cannot be written on a phone or tablet. On a laptop or desktop computer, open this address in Google Chrome or Microsoft Edge:
        </p>
        {/* Students who registered on this website log in here; RKB app students start from the app. */}
        <p className="font-semibold break-all">{window.location.host}{exam && !exam.token ? `/exam/${exam.id}/login` : '/open'}</p>
      </BarePanel>
    );
  }
  if (inWindow || !EXAM_NEEDS_INSTALLED_APP) return <>{children}</>;

  return (
    <BarePanel title={exam ? 'Open your exam in RKB Exam' : 'Install RKB Exam'}>
      {justInstalled ? (
        <p className="text-muted-foreground" role="status">
          RKB Exam is installed. {exam ? 'Now open your exam in it.' : 'You will find its icon on this computer.'}
        </p>
      ) : (
        <p className="text-muted-foreground">
          Exams are written in the RKB Exam app. Install it once on this computer. It is free and takes a few seconds.
        </p>
      )}
      <div className="flex flex-col gap-3">
        {canInstall && (
          <Button size="lg" className="gap-2" onClick={() => void installDesktopApp()}>
            Install RKB Exam
          </Button>
        )}
        {exam && (
          <Button size="lg" variant={canInstall ? 'outline' : 'default'} className="gap-2" asChild>
            <a href={desktopLink(exam.id, exam.token)}>
              {canInstall ? 'Already installed? Open it' : 'Open RKB Exam'}
            </a>
          </Button>
        )}
      </div>
      {!canInstall && (exam || !justInstalled) && (
        <div className="rounded-lg bg-muted/50 p-4 text-left text-sm text-muted-foreground space-y-2">
          <p className="font-medium text-foreground">{justInstalled ? 'Nothing opens?' : 'No Install button, or nothing opens?'}</p>
          <ol className="list-decimal pl-5 space-y-1">
            <li>Use Google Chrome or Microsoft Edge, in a normal window (not Incognito, InPrivate or Guest).</li>
            {exam && (
              <li>
                Already installed? Stay on this page and click the open-in-app icon at the right end of the address bar, or choose
                {' '}<strong>Open in RKB Exam</strong> in the browser menu. Your exam moves into the app.
              </li>
            )}
            {!justInstalled && <li>Not installed? Click the install icon at the right end of the address bar, or choose to install RKB Exam in the browser menu.</li>}
          </ol>
        </div>
      )}
    </BarePanel>
  );
}
