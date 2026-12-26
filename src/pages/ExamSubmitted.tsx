import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, CheckCircle, Home } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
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
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <Card className="max-w-lg w-full">
          <CardContent className="pt-8 pb-8 text-center space-y-6">
            <AlertTriangle className="w-14 h-14 text-warning mx-auto" />
            <div className="space-y-2">
              <h1 className="text-2xl font-bold text-foreground">Your exam is not submitted yet</h1>
              <p className="text-muted-foreground">
                We could not reach the server. Check the internet and press Try again. If it still does not work, tell your teacher before you leave.
              </p>
              {problem && <p className="text-sm text-destructive" role="alert">{problem}</p>}
            </div>
            <Button size="lg" onClick={tryAgain} disabled={trying}>{trying ? 'Submitting...' : 'Try again'}</Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <Card className="max-w-lg w-full">
        <CardContent className="pt-8 pb-8 text-center space-y-6">
          <CheckCircle className="w-14 h-14 text-success mx-auto" />
          <div className="space-y-2">
            <h1 className="text-2xl font-bold text-foreground">Thank you. Your exam is submitted.</h1>
            <p className="text-muted-foreground">Your answers are saved. You cannot change them now.</p>
          </div>

          <div className="rounded-lg border p-4 text-left space-y-1">
            <p className="font-medium">Results will be published 15 to 20 minutes after the exam time is over.</p>
            <p className="text-sm text-muted-foreground">
              {appSite
                ? 'Your marks and rank will be in Results in the RKB app. We also email them if your email address is in the app.'
                : 'Open Results on this website to see your marks and rank.'}
            </p>
          </div>

          {appSite ? (
            <div className="space-y-3">
              <Button size="lg" className="gap-2" onClick={() => window.location.replace(backToApp)}>
                <ArrowLeft className="w-5 h-5" />
                Back to the RKB app
              </Button>
              <p className="text-sm text-muted-foreground">You will be taken back in {Math.max(seconds, 0)} seconds.</p>
            </div>
          ) : (
            <Button size="lg" className="gap-2" onClick={() => navigate('/')}>
              <Home className="w-5 h-5" />
              Back to Home
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
