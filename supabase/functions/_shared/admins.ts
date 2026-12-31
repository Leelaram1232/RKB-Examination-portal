// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- untyped rows from Supabase */
import { sendEmail } from './mailer.ts';
import { adminInvite } from './mails.ts';

export class Refused extends Error {}
/** The first password works for seven days. */
export const INVITE_DAYS = 7;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface Caller { id: string; email: string }

/** What is wrong with a new password, or null. */
export function passwordProblem(password: unknown, first: string, email: string): string | null {
  const p = String(password ?? '');
  if (p.length < 8) return 'Use at least 8 characters.';
  if (p.length > 72) return 'Use at most 72 characters.';
  if (p.toLowerCase() === first.toLowerCase()) return 'Choose another password than the first one.';
  if (p.toLowerCase() === email.toLowerCase()) return 'Do not use your email as the password.';
  if (!/[a-z]/i.test(p) || !/\d/.test(p)) return 'Use letters and numbers.';
  return null;
}

const member = async (db: any, id: string) => {
  const { data, error } = await db.from('admin_members').select('*').eq('user_id', id).maybeSingle();
  if (error) throw error;
  return data;
};
const setRole = async (db: any, id: string, role: 'admin' | 'student') => {
  // One line for each person: the sign-in expects that.
  const { data, error } = await db.from('user_roles').update({ role }).eq('user_id', id).select('id');
  if (error) throw error;
  if (!data.length) {
    const { error: failed } = await db.from('user_roles').insert({ user_id: id, role });
    if (failed) throw failed;
  }
};

/** Only for signed-in people. `isAdmin`: the caller has the admin role now. */
export async function manageAdmins(db: any, caller: Caller, isAdmin: boolean, body: any, first: string): Promise<Record<string, unknown>> {
  const action = String(body?.action || ''), me = await member(db, caller.id);

  // The two things a new admin can do before having access
  if (action === 'me') return { pending: !!me?.is_pending };
  if (action === 'first_password') {
    if (!me?.is_pending) throw new Refused('This account does not wait for a new password.');
    if (Date.now() - Date.parse(me.invited_at) > INVITE_DAYS * 86_400_000) throw new Refused('The first password is too old. Ask the main admin to invite you again.');
    const wrong = passwordProblem(body.password, first, caller.email);
    if (wrong) throw new Refused(wrong);
    const { error } = await db.auth.admin.updateUserById(caller.id, { password: String(body.password) });
    if (error) throw new Refused(error.message);
    const { data, error: failed } = await db.from('admin_members').update({ is_pending: false }).eq('user_id', caller.id).eq('is_pending', true).select('user_id');
    if (failed) throw failed;
    if (data.length) await setRole(db, caller.id, 'admin');
    return {};
  }

  if (!isAdmin) throw new Refused('Only an admin can do this.');
  if (action === 'list') {
    const { data, error } = await db.from('admin_members').select('user_id, email, is_owner, is_pending, invited_at, gets_clips').order('invited_at');
    if (error) throw error;
    return { admins: data, me: caller.id, owner: !!me?.is_owner };
  }
  if (action === 'clips') {
    const id = String(body.user_id || '');
    if (id !== caller.id && !me?.is_owner) throw new Refused('Only the main admin can change this for others.');
    const { error } = await db.from('admin_members').update({ gets_clips: !!body.on }).eq('user_id', id);
    if (error) throw error;
    return {};
  }

  if (!me?.is_owner) throw new Refused('Only the main admin can add or remove admins.');
  if (action === 'add') {
    const email = String(body.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email) || email.length > 200) throw new Refused('Enter a correct email address.');
    if (first.length < 8) throw new Refused('The first password is not set up yet. Run the command for ADMIN_FIRST_PASSWORD, then try again.');
    const { data: known, error } = await db.from('admin_members').select('*').eq('email', email).maybeSingle();
    if (error) throw error;
    if (known?.is_owner) throw new Refused('This is a main admin already.');
    if (known && !known.is_pending && !body.again) throw new Refused('This person is an admin already.');

    let id: string | undefined = known?.user_id;
    if (!id) {
      const { data: made, error: refused } = await db.auth.admin.createUser({ email, password: first, email_confirm: true, user_metadata: { full_name: String(body.name || '').trim().slice(0, 80) || email.split('@')[0] } });
      id = made?.user?.id;
      if (!id) {
        // A student of the portal has an account already.
        const { data: old } = await db.from('profiles').select('id').ilike('email', email.replace(/[\\%_]/g, '\\$&')).limit(2);
        for (const p of old ?? []) {
          const { data: found } = await db.auth.admin.getUserById(p.id);
          if (found?.user?.email?.toLowerCase() === email) id = p.id;
        }
        if (!id) throw new Refused(refused?.message || 'The account could not be made.');
      }
    }
    if (id === caller.id) throw new Refused('This is you.');
    // First without access, then the known password. Never the other way round.
    const { error: failed } = await db.from('admin_members').upsert({ user_id: id, email, is_owner: false, is_pending: true, invited_at: new Date().toISOString() });
    if (failed) throw failed;
    await setRole(db, id!, 'student');
    const { error: unset } = await db.auth.admin.updateUserById(id, { password: first, email_confirm: true });
    if (unset) throw new Refused(unset.message);
    const mail = adminInvite(email, first, INVITE_DAYS);
    const mailed = await sendEmail(email, mail.subject, mail.html).catch(() => false);
    return { mailed };
  }
  if (action === 'remove') {
    const id = String(body.user_id || ''), other = await member(db, id);
    if (!other) return {};
    if (other.is_owner || id === caller.id) throw new Refused('A main admin cannot be removed here.');
    await setRole(db, id, 'student');
    const { error } = await db.from('admin_members').delete().eq('user_id', id);
    if (error) throw error;
    // The account itself stays, because a student's registrations may hang on it. Nobody knows this password.
    await db.auth.admin.updateUserById(id, { password: crypto.randomUUID() + crypto.randomUUID().slice(0, 30) });
    return {};
  }
  throw new Refused('Unknown action');
}
