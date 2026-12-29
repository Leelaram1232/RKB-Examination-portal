import { toast } from 'sonner';
import { supabase, invokeExternalFunction } from './supabase';

/**
 * One tap approves. The email goes out some seconds later, so Undo still stops it.
 * Emails that wait are remembered on the device: when the page is closed too early, the next admin page sends them.
 */
const UNDO_MS = 7000, KEY = 'rkb-approval-emails';
interface Job { id: string; name: string; at: number }
const read = (): Job[] => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const write = (jobs: Job[]) => { if (jobs.length) localStorage.setItem(KEY, JSON.stringify(jobs)); else localStorage.removeItem(KEY); };
const drop = (id: string) => write(read().filter((j) => j.id !== id));
const timers = new Map<string, ReturnType<typeof setTimeout>>(), sending = new Set<string>();

async function send(job: Job) {
  clearTimeout(timers.get(job.id));
  timers.delete(job.id);
  if (sending.has(job.id) || !read().some((j) => j.id === job.id)) return; // undone, or sent by another tab
  sending.add(job.id);
  const { error } = await invokeExternalFunction('finalize-registration', { type: 'registration_approved', registration_id: job.id });
  sending.delete(job.id);
  drop(job.id);
  if (error) toast.warning(`${job.name} is approved, but the email was not sent. Send it again from the menu of the registration.`);
}
const plan = (job: Job) => { if (!timers.has(job.id)) timers.set(job.id, setTimeout(() => void send(job), Math.max(0, job.at + UNDO_MS - Date.now()))); };

/** For the start of the admin pages: what an earlier page could not send any more. */
export const sendWaitingEmails = () => read().forEach(plan);
// On a phone the page may be gone at any time after this
document.addEventListener('visibilitychange', () => { if (document.hidden) read().filter((j) => timers.has(j.id)).forEach((j) => void send(j)); });

export interface ToApprove { id: string; full_name: string; notify: boolean }

export async function approveNow(r: ToApprove, changed: (status: 'approved' | 'pending') => void): Promise<boolean> {
  const { data, error } = await supabase.from('registrations')
    .update({ approval_status: 'approved', approved_at: new Date().toISOString(), exam_login_enabled: true })
    .eq('id', r.id).neq('approval_status', 'approved').select('id');
  if (error) {
    console.error('[approve]', error);
    toast.error(`${r.full_name} could not be approved`);
    return false;
  }
  changed('approved');
  if (!data?.length) return true; // somebody else was faster, and that sent the email

  const job: Job = { id: r.id, name: r.full_name, at: Date.now() };
  if (r.notify) { write([...read().filter((j) => j.id !== r.id), job]); plan(job); }
  toast.success(`${r.full_name} approved`, {
    id: `approve-${r.id}`, duration: UNDO_MS - 500, description: r.notify ? 'The email goes out in a few seconds.' : undefined,
    action: {
      label: 'Undo',
      onClick: async () => {
        if (r.notify && (sending.has(r.id) || !timers.has(r.id))) { toast.info('The email is already on its way'); return; }
        clearTimeout(timers.get(r.id));
        timers.delete(r.id);
        const { error: failed } = await supabase.from('registrations').update({ approval_status: 'pending', approved_at: null, exam_login_enabled: false }).eq('id', r.id);
        if (failed) { toast.error(`Undo did not work. ${r.full_name} stays approved.`); if (r.notify) void send(job); return; }
        drop(r.id);
        changed('pending');
        toast.success(`${r.full_name} is waiting again. No email was sent.`);
      },
    },
  });
  return true;
}
