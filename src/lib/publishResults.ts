import { toast } from 'sonner';
import { invokeExternalFunction } from '@/lib/supabase';

interface Exam { id: string; app_test_id?: string | null; public_registration?: boolean | null }
interface Reply { success?: boolean; error?: string; ranks_updated?: number; results_published_at?: string; app_sync?: { linked?: boolean; ok?: boolean; message?: string } }

/** Ranks first, on the server. Nothing is published if that fails. Gives the time of publishing, or null. */
export async function publishResults(exam: Exam): Promise<string | null> {
  const { data, error } = await invokeExternalFunction<Reply>('publish-results', { exam_id: exam.id });
  if (error || !data?.success) {
    console.error('[Results] Publish failed:', error || data?.error);
    toast.error(data?.error || 'The results could not be published. Check your internet and try again.');
    return null;
  }
  toast.success(`Results published. Ranks calculated for ${data.ranks_updated} students.`);
  if (data.app_sync?.linked && !data.app_sync.ok) toast.error(`The results did not reach the RKB app. ${data.app_sync.message}`);

  // Students of the RKB app are told by the app; they have no email here.
  if (!exam.app_test_id || exam.public_registration) {
    void invokeExternalFunction('send-result-emails', { exam_id: exam.id }).then(({ error }) => {
      if (error) {
        console.error('[Results] Failed to send emails:', error);
        toast.error('The results are published, but the emails could not be sent.');
      } else toast.info('The students are getting their results by email.');
    });
  }
  return data.results_published_at ?? new Date().toISOString();
}

export async function unpublishResults(exam: Exam): Promise<boolean> {
  const { data, error } = await invokeExternalFunction<Reply>('publish-results', { exam_id: exam.id, action: 'unpublish' });
  if (error || !data?.success) {
    toast.error(data?.error || 'The results could not be unpublished. Check your internet and try again.');
    return false;
  }
  if (data.app_sync?.linked && !data.app_sync.ok) toast.error(`The RKB app still shows the old results. ${data.app_sync.message}`);
  toast.success('Results unpublished. You can make changes and publish again.');
  return true;
}
