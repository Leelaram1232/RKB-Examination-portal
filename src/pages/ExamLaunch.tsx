import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BarePanel } from '@/components/layout/Panel';
import { DesktopAppGate } from '@/components/exam/DesktopAppGate';
import { callServer } from '@/lib/supabase';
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
      try {
        storeExamSession(await callServer('exam-login', { exam_id: examId, launch_token: token }, 'The exam could not be opened. Go back to the RKB app and tap Start Exam again.'));
      } catch (e) {
        setError((e as Error).message);
        return;
      }
      markFromApp(appSiteFrom(document.referrer));
      navigate(`/exam/${examId}/instructions`, { replace: true });
    };
    void start();
  }, [examId, token, navigate]);

  return (
    <BarePanel title={error ? 'Exam not opened' : 'Opening your exam'}>
      <p className="text-muted-foreground" role="status">{error ?? 'Please wait a moment.'}</p>
    </BarePanel>
  );
}
