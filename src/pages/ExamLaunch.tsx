import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, Loader2 } from 'lucide-react';
import { DesktopAppGate } from '@/components/exam/DesktopAppGate';
import { Card, CardContent } from '@/components/ui/card';
import { invokeExternalFunction } from '@/lib/supabase';
import { markFromApp, storeExamSession } from '@/lib/examSession';
import { appSiteFrom } from '@/lib/rkbApp';

/** Students land here from Start Exam in the RKB app: /exam/:examId/launch#t=<one-time code>. No email or password. */
export default function ExamLaunch() {
  const { examId } = useParams<{ examId: string }>();
  // Kept, because the code leaves the address bar as soon as it is used.
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('t'));
  if (!examId || !token) return <OpenExam examId={examId} token={token} />;
  return (
    <DesktopAppGate exam={{ id: examId, token }}>
      <OpenExam examId={examId} token={token} />
    </DesktopAppGate>
  );
}

function OpenExam({ examId, token }: { examId?: string; token: string | null }) {
  const navigate = useNavigate();
  const started = useRef(false); // the code works once, so never send it twice
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    window.history.replaceState(window.history.state, '', window.location.pathname);

    const start = async () => {
      if (!examId || !token) {
        setError('Open this exam from Tests in the RKB app.');
        return;
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error: failed } = await invokeExternalFunction<any>('exam-login', { exam_id: examId, launch_token: token });
      if (failed || !data?.success) {
        // Refusals come with a reason inside the reply, also when the status is an error.
        const reply = await (failed as { context?: Response } | null)?.context?.json?.().catch(() => null);
        setError(data?.error || reply?.error || 'The exam could not be opened. Check your internet, go back to the RKB app and tap Start Exam again.');
        return;
      }
      storeExamSession(data);
      markFromApp(appSiteFrom(document.referrer));
      navigate(`/exam/${examId}/instructions`, { replace: true });
    };
    void start();
  }, [examId, token, navigate]);

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <Card className="max-w-md w-full">
        <CardContent className="py-10 text-center space-y-4" role="status">
          {error ? (
            <>
              <AlertCircle className="w-12 h-12 text-destructive mx-auto" />
              <h1 className="text-xl font-semibold">Exam not opened</h1>
              <p className="text-muted-foreground">{error}</p>
            </>
          ) : (
            <>
              <Loader2 className="w-10 h-10 animate-spin text-primary mx-auto" />
              <p className="text-muted-foreground">Opening your exam…</p>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
