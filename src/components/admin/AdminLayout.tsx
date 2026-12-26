import { ReactNode, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BarChart3, BookOpen, ExternalLink, FileText, LayoutDashboard, LogOut, Menu, ScrollText, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Logo } from '@/components/Logo';
import { useAuth } from '@/contexts/AuthContext';
import { cn } from '@/lib/utils';

interface AdminLayoutProps {
  children: ReactNode;
  title: string;
  description?: string;
  /** Override main area layout (e.g. overflow-hidden + flex column for full-height tools pages) */
  mainClassName?: string;
}

const navItems = [
  { title: 'Dashboard', url: '/admin/dashboard', icon: LayoutDashboard },
  { title: 'Exams', url: '/admin/exams', icon: BookOpen },
  { title: 'Registrations', url: '/admin/registrations', icon: Users },
  { title: 'Questions', url: '/admin/questions', icon: FileText },
  { title: 'Results', url: '/admin/results', icon: BarChart3, also: '/admin/session' },
  { title: 'Activity log', url: '/admin/audit', icon: ScrollText },
];

/** Four ways to add questions, one menu item. */
const questionTabs = [
  { title: 'Question bank', url: '/admin/questions' },
  { title: 'Write new questions', url: '/admin/questions/generate' },
  { title: 'Read from PDF or chat', url: '/admin/questions/ai-assistant' },
  { title: 'Paste text', url: '/admin/questions/smart-paste' },
];

export const AdminLayout = ({ children, title, description, mainClassName }: AdminLayoutProps) => {
  const { user, signOut } = useAuth();
  const { pathname, search } = useLocation();
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const exam = new URLSearchParams(search).get('exam');

  const menu = (
    <div className="flex h-full flex-col">
      <Link to="/admin/dashboard" className="flex h-16 shrink-0 items-center gap-3 border-b px-4">
        <Logo className="h-9 w-9" />
        <span className="leading-tight">
          <span className="block text-sm font-semibold">RKB Exams</span>
          <span className="block text-xs text-muted-foreground">Admin</span>
        </span>
      </Link>
      <nav className="flex-1 space-y-0.5 overflow-y-auto py-4" aria-label="Admin">
        {navItems.map(({ title, url, icon: Icon, also }) => {
          const active = pathname.startsWith(url) || (!!also && pathname.startsWith(also));
          return (
            <Link
              key={url}
              to={url}
              aria-current={active ? 'page' : undefined}
              onClick={() => setIsMobileOpen(false)}
              className={cn(
                'flex items-center gap-3 border-l-[3px] px-4 py-2.5 text-sm transition-colors',
                active ? 'border-gold bg-muted font-semibold text-foreground' : 'border-transparent text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {title}
            </Link>
          );
        })}
      </nav>
      <div className="space-y-1 border-t p-3">
        <p className="truncate px-2 pb-1 text-xs text-muted-foreground" title={user?.email}>{user?.email}</p>
        <Button asChild variant="ghost" size="sm" className="w-full justify-start gap-3 px-2">
          <Link to="/"><ExternalLink className="h-4 w-4" />Open website</Link>
        </Button>
        <Button variant="ghost" size="sm" onClick={signOut} className="w-full justify-start gap-3 px-2">
          <LogOut className="h-4 w-4" />Sign out
        </Button>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-background print:block print:h-auto print:overflow-visible">
      <aside className="no-print hidden w-56 shrink-0 border-r bg-card lg:block">{menu}</aside>

      <Sheet open={isMobileOpen} onOpenChange={setIsMobileOpen}>
        <SheetContent side="left" className="w-64 p-0">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          {menu}
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print shrink-0 border-b bg-card">
          <div className="flex min-h-16 items-center gap-2 px-4 py-2 lg:px-6">
            <Button variant="ghost" size="icon" className="-ml-2 lg:hidden" aria-label="Open menu" onClick={() => setIsMobileOpen(true)}>
              <Menu className="h-5 w-5" />
            </Button>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-semibold">{title}</h1>
              {description && <p className="hidden truncate text-sm text-muted-foreground sm:block">{description}</p>}
            </div>
          </div>
          {pathname.startsWith('/admin/questions') && (
            <nav className="flex gap-6 overflow-x-auto px-4 lg:px-6" aria-label="Questions">
              {questionTabs.map((tab) => (
                <Link
                  key={tab.url}
                  to={exam ? `${tab.url}?exam=${exam}` : tab.url}
                  aria-current={pathname === tab.url ? 'page' : undefined}
                  className={cn(
                    'shrink-0 border-b-2 pb-2.5 text-sm transition-colors',
                    pathname === tab.url ? 'border-gold font-semibold text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
                  )}
                >
                  {tab.title}
                </Link>
              ))}
            </nav>
          )}
        </header>

        <main className={cn('min-h-0 flex-1 overflow-auto p-4 lg:p-6 print:overflow-visible print:p-0', mainClassName)}>{children}</main>
      </div>
    </div>
  );
};
