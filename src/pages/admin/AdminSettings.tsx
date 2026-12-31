import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Loader2, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { WaitingVideos } from '@/components/admin/WarningVideos';
import { Loading } from '@/components/Loading';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { callServer } from '@/lib/supabase';

interface Member { user_id: string; email: string; is_owner: boolean; is_pending: boolean; invited_at: string; gets_clips: boolean }
interface Reply { admins: Member[]; me: string; owner: boolean }

/** Who may use the admin pages, and who gets the videos of warnings. */
export default function AdminSettings() {
  const [data, setData] = useState<Reply | null>(null);
  const [problem, setProblem] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState('');
  const [ask, setAsk] = useState<{ what: 'remove' | 'again'; who: Member } | null>(null);

  const load = useCallback(async () => {
    try { setData(await callServer<Reply>('manage-admins', { action: 'list' })); setProblem(''); } catch (e) { setProblem((e as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const run = async <T,>(key: string, body: object, done?: (reply: T) => void) => {
    setBusy(key);
    try { const reply = await callServer<T>('manage-admins', body); done?.(reply); await load(); return true; } catch (e) { toast.error((e as Error).message); return false; } finally { setBusy(''); }
  };
  const invited = (to: string) => (r: { mailed?: boolean }) => (r.mailed
    ? toast.success(`${to} is invited`, { description: 'The mail has the login page and the first password.' })
    : toast.warning(`${to} is added, but the mail could not be sent`, { description: 'Tell this person the login page and the first password yourself.', duration: 12000 }));

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const to = email.trim();
    if (await run('add', { action: 'add', email: to }, invited(to))) setEmail('');
  };
  const confirmed = () => {
    const { what, who } = ask!;
    setAsk(null);
    if (what === 'remove') void run(who.user_id, { action: 'remove', user_id: who.user_id }, () => toast.success(`${who.email} is no longer an admin`));
    else void run(who.user_id, { action: 'add', email: who.email, again: true }, invited(who.email));
  };

  return (
    <AdminLayout title="Settings" description="Admins and warning videos">
      <div className="mx-auto max-w-3xl space-y-6">
        <WaitingVideos />
        {problem && <p role="alert" className="rounded border border-destructive/40 bg-destructive/10 p-3 text-sm">{problem} <Button variant="link" className="h-auto p-0" onClick={() => void load()}>Try again</Button></p>}
        {!data && !problem && <Loading />}
        {data && (
          <section aria-labelledby="admins" className="rounded border bg-card">
            <div className="border-b p-4 sm:p-5">
              <h2 id="admins" className="font-semibold">Admins</h2>
              <p className="mt-1 text-sm text-muted-foreground">They can use all admin pages. {data.owner ? 'Only main admins can add or remove others.' : 'Ask a main admin to add or remove somebody.'}</p>
              {data.owner && (
                <form onSubmit={(e) => void add(e)} className="mt-4 space-y-2">
                  <Label htmlFor="new-admin">Email of the new admin</Label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Input id="new-admin" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="teacher@example.com" autoComplete="off" className="h-11 sm:flex-1" />
                    <Button type="submit" className="h-11" disabled={!!busy || !email.trim()}>{busy === 'add' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <UserPlus className="mr-2 h-4 w-4" />}Add admin</Button>
                  </div>
                  <p className="text-sm text-muted-foreground">They get a mail with the first password. At the first login they choose their own password, and only then the admin pages open for them.</p>
                </form>
              )}
            </div>
            <ul className="divide-y">
              {data.admins.map((a) => {
                const me = a.user_id === data.me;
                return (
                  <li key={a.user_id} className="space-y-3 p-4 sm:px-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 break-all font-medium">{a.email}</span>
                      {me && <Badge variant="outline">You</Badge>}
                      {a.is_owner && <Badge variant="secondary">Main admin</Badge>}
                      {a.is_pending && <Badge className="bg-warning">Has not logged in yet</Badge>}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <label className="flex min-h-9 items-center gap-3 text-sm">
                        <Switch checked={a.gets_clips} disabled={!!busy || (!me && !data.owner)} onCheckedChange={(on) => void run(a.user_id, { action: 'clips', user_id: a.user_id, on })} aria-label={`Warning videos by mail for ${a.email}`} />
                        Warning videos by mail
                      </label>
                      {data.owner && !a.is_owner && !me && (
                        <span className="flex gap-2">
                          <Button size="sm" variant="outline" disabled={!!busy} onClick={() => setAsk({ what: 'again', who: a })}>{a.is_pending ? 'Invite again' : 'Reset password'}</Button>
                          <Button size="sm" variant="outline" className="text-destructive" disabled={!!busy} onClick={() => setAsk({ what: 'remove', who: a })}>Remove</Button>
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>

      <AlertDialog open={!!ask} onOpenChange={(open) => { if (!open) setAsk(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{ask?.what === 'remove' ? 'Remove this admin?' : ask?.who.is_pending ? 'Send the invitation again?' : 'Reset the password?'}</AlertDialogTitle>
            <AlertDialogDescription className="break-words">{ask?.what === 'remove'
              ? `${ask.who.email} can no longer open the admin pages. You can add this person again later.`
              : `${ask?.who.email} gets a mail with the first password and has to choose an own password. Until then the admin pages stay closed for this person.`}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmed}>{ask?.what === 'remove' ? 'Remove' : 'Send the mail'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminLayout>
  );
}
