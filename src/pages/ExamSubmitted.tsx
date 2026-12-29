import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { BarePanel } from '@/components/layout/Panel';
import { SealScene } from '@/components/motion/SealScene';
import { Button } from '@/components/ui/button';
import { cameFromApp } from '@/lib/examSession';
import { invokeExternalFunction } from '@/lib/supabase';

const RETURN_AFTER_SECONDS = 15;

export default function ExamSubmitted() {
  const navigate = useNavigate();
  const [appSite] = useState(cameFromApp);
  const [seconds, setSeconds] = useState(RETURN_AFTER_SECONDS);
  // Set when the server did not answer: the student must not walk away thinking all is done.
  const [unconfirmed, setUnconfirmed] = useState<string | undefined>(useLocation().state?.unconfirmed);
  const [trying, setTrying] = useState(false);
  const [problem, setProblem] = useState('');
  const backToApp = `${appSite}/#/tests`;

  useEffect(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }, []);

  // App students go back to the app by themselves.
  useEffect(() => {
    if (!appSite || unconfirmed) return;
    if (seconds <= 0) {
      window.location.replace(backToApp);
      return;
    }
    const timer = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [appSite, backToApp, seconds, unconfirmed]);

  const tryAgain = async () => {
    setTrying(true);
    const { data } = await invokeExternalFunction<{ success?: boolean; error?: string }>('submit-exam', { session_id: unconfirmed, is_auto_submit: true });
    setTrying(false);
    if (data?.success) setUnconfirmed(undefined);
    else setProblem(data?.error || 'Still no answer. Check the internet and try again.');
  };

  if (unconfirmed) {
    return (
      <BarePanel title="Your exam is not submitted yet">
        <p>
          We could not reach the server. Check the internet and press Try again. If it still does not work, tell your teacher before you leave.
        </p>
        {problem && <p className="text-sm font-medium text-destructive" role="alert">{problem}</p>}
        <Button size="lg" onClick={tryAgain} disabled={trying}>{trying ? 'Submitting...' : 'Try again'}</Button>
      </BarePanel>
    );
  }

  return (
    <BarePanel top={<SealScene />} title="Thank you. Your exam is submitted.">
      <p>Your answers are saved. You cannot change them now.</p>
      <div className="border-l-2 border-gold pl-4">
        <p className="font-medium">Results will be published 15 to 20 minutes after the exam time is over.</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {appSite
            ? 'Your marks and rank will be in Results in the RKB app. We also email them if your email address is in the app.'
            : 'Open Results on this website to see your marks and rank. We also email them to you.'}
        </p>
      </div>
      {appSite ? (
        <div className="space-y-2">
          <Button size="lg" onClick={() => window.location.replace(backToApp)}>Back to the RKB app</Button>
          <p className="text-sm text-muted-foreground">You will be taken back in {Math.max(seconds, 0)} seconds.</p>
        </div>
      ) : (
        <Button size="lg" onClick={() => navigate('/')}>Back to the website</Button>
      )}
    </BarePanel>
  );
}
