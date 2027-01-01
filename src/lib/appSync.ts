import { toast } from 'sonner';
import { invokeExternalFunction } from '@/lib/supabase';

/**
 * Exams from a test in the RKB app: call after saving a change here, so the app shows the same
 * name, date, time, duration and marks. The change itself is already saved, so a failure can be retried.
 */
export async function tellAppExamChanged(examId: string): Promise<boolean> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await invokeExternalFunction<any>('publish-results', { exam_id: examId, action: 'details' });
  if (!error && data?.success) return true;
  toast.error(`Saved here, but the RKB app was not updated. ${data?.error || ''} Open the exam and press "Send to app again".`, { duration: 10000 });
  return false;
}

/** After an exam from the app is deleted here. */
export async function tellAppExamDeleted(appTestId: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await invokeExternalFunction<any>('publish-results', { app_test_id: appTestId, action: 'deleted' });
  if (error || !data?.success) toast.error('The RKB app could not be told that this exam was deleted. Delete the test in the app too.', { duration: 10000 });
}

export interface SendExam { id: string; exam_name: string; exam_date: string; exam_time: string; duration_minutes: number; app_test_id?: string | null; results_published?: boolean | null; is_active?: boolean | null }

/** Only an exam that is still to come and not in the app yet can be sent. The server checks it again. */
export const canSendToApp = (e: SendExam) =>
  !e.app_test_id && !e.results_published && e.is_active !== false && Date.parse(`${e.exam_date.slice(0, 10)}T${e.exam_time.slice(0, 5)}:00+05:30`) + e.duration_minutes * 60_000 > Date.now();
