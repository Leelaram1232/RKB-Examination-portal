import { useEffect } from 'react';
import { MonitorCheck } from 'lucide-react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { DesktopAppGate, GateCard } from '@/components/exam/DesktopAppGate';
import { Button } from '@/components/ui/button';
import { EXAM_NEEDS_INSTALLED_APP, pageForDesktopLink } from '@/lib/desktopApp';

const RKB_APP_URL = (import.meta.env.VITE_RKB_APP_URL as string | undefined) || 'https://rkbtejacoachingcenter.vercel.app';

/** The student's tests in the RKB app, where Start Exam is. */
function GoToMyTests() {
  useEffect(() => window.location.replace(`${RKB_APP_URL}/#/tests`), []);
  return <p className="p-8 text-center text-muted-foreground" role="status">Opening your tests…</p>;
}

/** /open: the link in invitation emails, and where the installed app starts. */
export default function OpenDesktopApp() {
  const page = pageForDesktopLink(new URLSearchParams(useLocation().hash.slice(1)).get('u'));
  if (page) return <Navigate to={page} replace />;
  if (!EXAM_NEEDS_INSTALLED_APP) return <DesktopAppGate><GoToMyTests /></DesktopAppGate>;

  return (
    <DesktopAppGate>
      <GateCard icon={<MonitorCheck className="w-6 h-6 text-green-600" />} title="This computer is ready">
        <p className="text-muted-foreground">
          At the exam time, sign in to the RKB app in your browser on this computer and press Start Exam. The exam then opens in this app.
        </p>
        <Button size="lg" asChild>
          <a href={`${RKB_APP_URL}/#/tests`} target="_blank" rel="noopener noreferrer">Go to my tests in the RKB app</a>
        </Button>
        <p className="text-sm text-muted-foreground">
          Registered for the exam on this website, not in the RKB app? <Link to="/" className="underline">Find your exam here</Link> and log in.
        </p>
      </GateCard>
    </DesktopAppGate>
  );
}
