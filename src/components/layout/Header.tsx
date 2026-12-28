import { Link, NavLink } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Logo } from '@/components/Logo';
import { useAuth } from '@/contexts/AuthContext';
import { CENTRE } from '@/lib/centre';
import { cn } from '@/lib/utils';

const link = ({ isActive }: { isActive: boolean }) =>
  cn('border-b-2 px-1 py-5 text-sm font-medium transition-colors', isActive ? 'border-gold text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground');

export const Header = () => {
  const { user, isAdmin, signOut } = useAuth();

  return (
    <header className="no-print border-b bg-card">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
        <Link to="/" className="flex min-w-0 items-center gap-3">
          <Logo />
          <span className={cn('min-w-0 leading-tight', user && 'hidden sm:block')}>
            <span className="hidden truncate font-semibold sm:block">{CENTRE.name}</span>
            <span className="font-semibold sm:hidden">RKB Teja</span>
            <span className="block text-xs text-muted-foreground">Online exams</span>
          </span>
        </Link>
        <nav className="flex shrink-0 items-center gap-3 sm:gap-5" aria-label="Main">
          <NavLink to="/" end className={link}>Exams</NavLink>
          <NavLink to="/results" className={link}>Results</NavLink>
          {user && isAdmin && <NavLink to="/admin/dashboard" className={link}>Admin</NavLink>}
          {user && <Button variant="ghost" size="sm" onClick={signOut}>Sign out</Button>}
        </nav>
      </div>
    </header>
  );
};
