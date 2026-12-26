import type { ReactNode } from 'react';
import { Download, Laptop, MonitorCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EXAM_NEEDS_INSTALLED_APP, desktopLink, installDesktopApp, isLaptopOrDesktop, useDesktopApp } from '@/lib/desktopApp';

export function GateCard({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <Card className="max-w-lg w-full">
        <CardContent className="py-10 text-center space-y-5">
          <img src="/icon-192.png" alt="RKB" width={72} height={72} className="mx-auto rounded-xl" />
          <h1 className="text-xl font-semibold flex items-center justify-center gap-2">{icon}{title}</h1>
          {children}
        </CardContent>
      </Card>
    </div>
  );
}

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
      <GateCard icon={<Laptop className="w-6 h-6" />} title="Use a laptop or desktop">
        <p className="text-muted-foreground">
          Exams cannot be written on a phone or tablet. On a laptop or desktop computer, open this address in Google Chrome or Microsoft Edge:
        </p>
        {/* Students who registered on this website log in here; RKB app students start from the app. */}
        <p className="font-semibold break-all">{window.location.host}{exam && !exam.token ? `/exam/${exam.id}/login` : '/open'}</p>
      </GateCard>
    );
  }
  if (inWindow || !EXAM_NEEDS_INSTALLED_APP) return <>{children}</>;

  return (
    <GateCard icon={<Download className="w-6 h-6" />} title={exam ? 'Open your exam in RKB Exam' : 'Install RKB Exam'}>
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
            <Download className="w-5 h-5" /> Install RKB Exam
          </Button>
        )}
        {exam && (
          <Button size="lg" variant={canInstall ? 'outline' : 'default'} className="gap-2" asChild>
            <a href={desktopLink(exam.id, exam.token)}>
              <MonitorCheck className="w-5 h-5" /> {canInstall ? 'Already installed? Open it' : 'Open RKB Exam'}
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
    </GateCard>
  );
}
