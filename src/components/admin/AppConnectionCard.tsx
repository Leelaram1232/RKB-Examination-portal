import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle, Loader2, Play, RefreshCw, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { tellAppExamChanged } from '@/lib/appSync';
import { invokeExternalFunction } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

interface Props {
  exam: { id: string; app_test_id?: string | null; public_registration?: boolean | null; status?: string; total_marks: number; passing_marks: number | null; results_published?: boolean | null };
  /** Change this to read the sync state again (after publishing). */
  refreshKey?: number;
  /** Called after the exam is opened to students. */
  onOpened?: (changes: { status: string; total_marks: number; passing_marks: number | null }) => void;
}

/** Shown only for exams that were created from a test in the RKB app. */
export function AppConnectionCard({ exam, refreshKey = 0, onOpened }: Props) {
  const [sync, setSync] = useState<Tables<'app_exam_sync'> | null>(null);
  const [busy, setBusy] = useState(false);
  const [toOpen, setToOpen] = useState<{ questions: number; marks: number } | null>(null);
  const linked = !!exam.app_test_id;

  const loadSync = useCallback(async () => {
    if (!linked) return;
    const { data } = await supabase.from('app_exam_sync').select('*').eq('exam_id', exam.id).maybeSingle();
    setSync(data);
  }, [exam.id, linked]);
  useEffect(() => { void loadSync(); }, [loadSync, refreshKey]);

  if (!linked) return null;

  const askToOpen = async () => {
    setBusy(true);
    const { data, error } = await supabase.from('questions').select('marks').eq('exam_id', exam.id);
    setBusy(false);
    if (error) return void toast.error('Could not read the questions. Please try again.');
    if (!data.length) return void toast.error('Add the questions first.');
    setToOpen({ questions: data.length, marks: data.reduce((sum, q) => sum + Number(q.marks || 0), 0) });
  };

  const open = async () => {
    if (!toOpen) return;
    setBusy(true);
    const total_marks = Math.round(toOpen.marks) || exam.total_marks;
    const passing_marks = exam.passing_marks === null ? null : Math.round((exam.passing_marks / (exam.total_marks || 1)) * total_marks);
    const status = exam.public_registration ? 'registration_open' : 'registration_closed'; // closed: only the app's students
    const { data, error } = await supabase.from('exams')
      .update({ status, total_marks, passing_marks }).eq('id', exam.id).select('id');
    setBusy(false);
    setToOpen(null);
    if (error || !data?.length) return void toast.error('The exam could not be opened. Please try again.');
    toast.success('Exam opened. Students can start it from the RKB app at the start time.');
    onOpened?.({ status, total_marks, passing_marks });
    await tellAppExamChanged(exam.id);
    void loadSync();
  };

  const resend = async () => {
    setBusy(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await invokeExternalFunction<any>('publish-results', { exam_id: exam.id, action: exam.results_published ? 'resend' : 'details' });
    setBusy(false);
    if (error || !data?.success) toast.error(data?.error || 'The RKB app could not be updated.');
    else toast.success('The RKB app is up to date.');
    void loadSync();
  };

  const showSync = !!sync && (exam.results_published || !sync.ok);
  return (
    <Card className="border-primary/40">
      <CardContent className="py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <Smartphone className="w-5 h-5 mt-0.5 text-primary shrink-0" />
          <div className="text-sm space-y-1">
            <p className="font-medium">Connected to the RKB app</p>
            {showSync ? (
              <p className={sync.ok ? 'text-muted-foreground' : 'text-destructive'}>
                {sync.ok
                  ? <><CheckCircle className="inline w-4 h-4 mr-1 text-green-600" />Results are in the app: {sync.sent} with marks, {sync.absent} absent.</>
                  : <><AlertCircle className="inline w-4 h-4 mr-1" />The app does not have the latest changes.</>}
                {sync.message ? ` ${sync.message}` : ''}
              </p>
            ) : (
              <p className="text-muted-foreground">
                {exam.status === 'draft'
                  ? 'First choose the exam format (JEE, EAPCET) or your own marks in Edit Exam. Then add the questions and open the exam. Choose its students in the app. Name, date and time can be changed in either place.'
                  : exam.public_registration
                    ? 'RKB app students start this exam from the app; everyone else registers and logs in on this website. Publishing the results sends the app students\' marks to the app.'
                    : 'Only the students chosen in the app can write this exam, so it is not listed on this website. To list it, turn on "Also open to everyone on this website" in Edit Exam.'}
              </p>
            )}
            {showSync && sync.unfinished > 0 && (
              <p className="text-amber-700 dark:text-amber-400">
                {sync.unfinished} student(s) started but have no result, so the app shows nothing for them. Check Manage Sessions, then send again.
              </p>
            )}
          </div>
        </div>
        {exam.status === 'draft' && (
          <Button onClick={askToOpen} disabled={busy}>
            {busy ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Play className="w-4 h-4 mr-2" />}
            Open exam to students
          </Button>
        )}
        <Button variant="outline" onClick={resend} disabled={busy}>
          <RefreshCw className={`w-4 h-4 mr-2 ${busy ? 'animate-spin' : ''}`} />
          Send to app again
        </Button>
      </CardContent>
      <AlertDialog open={!!toOpen} onOpenChange={(o) => !o && setToOpen(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Open this exam to students?</AlertDialogTitle>
            <AlertDialogDescription>
              It has {toOpen?.questions} question(s) worth {toOpen?.marks} marks in all
              {toOpen && Math.round(toOpen.marks) !== exam.total_marks ? ` (the test said ${exam.total_marks}; the total will change to match the questions)` : ''}.
              Students can start only between the start and end time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Not yet</AlertDialogCancel>
            <AlertDialogAction onClick={open} disabled={busy}>Open exam</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
