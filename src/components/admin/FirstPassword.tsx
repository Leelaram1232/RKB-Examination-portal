import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/contexts/AuthContext';
import { callServer } from '@/lib/supabase';

/** A new admin chooses an own password. Before that the server gives no access at all. */
export function FirstPassword({ email }: { email: string }) {
  const { signIn, signOut } = useAuth();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (password !== again) return setProblem('The two passwords are not the same.');
    setBusy(true);
    setProblem('');
    try {
      await callServer('manage-admins', { action: 'first_password', password });
      // The change ends the login with the first password.
      const { error } = await signIn(email, password);
      if (error) { setProblem('Your password is saved. Please log in with it.'); await signOut(); }
    } catch (err) { setProblem((err as Error).message); }
    setBusy(false);
  };
  return (
    <form onSubmit={(e) => void save(e)} className="space-y-4">
      <p className="text-sm text-muted-foreground">Welcome, {email}. Choose your own password. Then the admin pages open.</p>
      <input type="hidden" name="username" value={email} autoComplete="username" />
      <div className="space-y-2">
        <Label htmlFor="own-password">New password</Label>
        <Input id="own-password" type={show ? 'text' : 'password'} autoComplete="new-password" minLength={8} maxLength={72} required value={password} onChange={(e) => setPassword(e.target.value)} />
        <p className="text-sm text-muted-foreground">At least 8 characters, with letters and numbers.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="own-password-again">The same password again</Label>
        <Input id="own-password-again" type={show ? 'text' : 'password'} autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} />
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} className="h-4 w-4" />Show the password</label>
      {problem && <p role="alert" className="text-sm font-medium text-destructive">{problem}</p>}
      <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Please wait...' : 'Save and open the admin pages'}</Button>
      <Button type="button" variant="ghost" className="w-full" onClick={() => void signOut()}>Use another account</Button>
    </form>
  );
}
