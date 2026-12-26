import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface Props {
  button: string;
  /** Throws an Error with the reason when the login is refused. */
  onLogin: (email: string, password: string) => Promise<void>;
}

/** Email and password, the same for the exam, the hall ticket and the result. */
export function StudentLogin({ button, onLogin }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      await onLogin(String(form.get('email')).trim().toLowerCase(), String(form.get('password')).trim());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Login failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required />
        <p className="text-sm text-muted-foreground">The one you registered with.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">Password</Label>
        <Input id="password" name="password" type="password" autoComplete="off" required minLength={4} maxLength={64} />
        <p className="text-sm text-muted-foreground">Your date of birth as DDMMYY, or the password in your email. For 7 July 2007 it is 070707.</p>
      </div>
      {error && <p className="text-sm font-medium text-destructive" role="alert">{error}</p>}
      <Button type="submit" className="w-full" size="lg" disabled={busy}>{busy ? 'Please wait...' : button}</Button>
    </form>
  );
}
