import { createContext, Suspense, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { BarChart3, BookOpen, ExternalLink, FileText, LayoutDashboard, LogOut, Menu, Plus, ScrollText, Settings, Users } from 'lucide-react';
import { QuickExam } from '@/components/admin/QuickExam';
import { SearchEverywhere } from '@/components/admin/SearchEverywhere';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { OpenInApp } from '@/components/admin/OpenInApp';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { Loading } from '@/components/Loading';
import { Logo } from '@/components/Logo';
import { GoldBar } from '@/components/motion/GoldBar';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';
import { useNewVersion } from '@/hooks/useNewVersion';
import { sendWaitingEmails } from '@/lib/approve';
import { loadAdminPagesQuietly } from '@/lib/adminPages';
import { cn } from '@/lib/utils';
import { sendForgottenClips } from '@/lib/warningClips';

const navItems = [
  { title: 'Dashboard', url: '/admin/dashboard', icon: LayoutDashboard },
  { title: 'Exams', url: '/admin/exams', icon: BookOpen },
  { title: 'Registrations', url: '/admin/registrations', icon: Users },
  { title: 'Questions', url: '/admin/questions', icon: FileText },
  { title: 'Results', url: '/admin/results', icon: BarChart3, also: '/admin/session' },
  { title: 'Activity log', url: '/admin/audit', icon: ScrollText },
  { title: 'Settings', url: '/admin/settings', icon: Settings },
];

/** Four ways to add questions, one menu item. */
const questionTabs = [
  { title: 'Question bank', url: '/admin/questions' },
  { title: 'Write new questions', url: '/admin/questions/generate' },
  { title: 'Read from PDF or chat', url: '/admin/questions/ai-assistant' },
  { title: 'Paste text', url: '/admin/questions/smart-paste' },
];

const mainClass = 'min-h-0 flex-1 overflow-auto p-4 lg:p-6 print:overflow-visible print:p-0';

interface Head { title: string; description?: string }
const HeadContext = createContext<(head: Head) => void>(() => {});

/** 'side': narrow with icons on a tablet, wide on a computer. 'menu': the drawer on a phone. 'bottom': the bar on a phone. */
function AdminNav({ kind, onGo }: { kind: 'side' | 'menu' | 'bottom'; onGo?: () => void }) {
  const { pathname } = useLocation();
  const bottom = kind === 'bottom', side = kind === 'side';
  return (
    <nav aria-label={bottom ? 'Main pages' : 'Admin'} className={cn('relative', bottom ? 'grid grid-cols-5' : 'flex-1 space-y-0.5 overflow-y-auto py-4')}>
      {(bottom ? navItems.slice(0, 5) : navItems).map(({ title, url, icon: Icon, also }) => {
        const active = pathname.startsWith(url) || (!!also && pathname.startsWith(also));
        return (
          <Link
            key={url}
            to={url}
            aria-current={active ? 'page' : undefined}
            onClick={onGo}
            className={cn(
              'group flex items-center transition-colors',
              bottom ? 'min-h-14 min-w-0 flex-col justify-center gap-1 px-0.5 text-[11px]'
                : side ? 'flex-col gap-1 px-1 py-2.5 text-[11px] lg:flex-row lg:gap-3 lg:px-4 lg:text-sm' : 'gap-3 px-4 py-3 text-sm',
              active ? 'font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground',
              !bottom && (active ? 'bg-muted' : 'hover:bg-muted'),
            )}
          >
            <Icon className={cn('shrink-0 transition-transform duration-200 group-active:scale-90', bottom ? 'h-5 w-5' : side ? 'h-5 w-5 lg:h-4 lg:w-4' : 'h-4 w-4', active && bottom && '-translate-y-0.5')} />
            <span className="max-w-full truncate">{title}</span>
          </Link>
        );
      })}
      <GoldBar at={pathname} side={bottom ? 'top' : 'left'} />
    </nav>
  );
}

/** On a phone the things done most are one thumb away. */
function PlusButton() {
  const [newExam, setNewExam] = useState(false);
  return (
    <div className="fixed right-4 z-30 md:hidden" style={{ bottom: 'calc(4.5rem + env(safe-area-inset-bottom))' }}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button size="icon" className="group h-14 w-14 rounded-full shadow-lg" aria-label="Add"><Plus className="h-6 w-6 transition-transform group-data-[state=open]:rotate-45" /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" side="top" className="min-w-52">
          <DropdownMenuItem className="py-3" onSelect={() => setNewExam(true)}>New exam</DropdownMenuItem>
          <DropdownMenuItem className="py-3" asChild><Link to="/admin/questions/generate">Write questions</Link></DropdownMenuItem>
          <DropdownMenuItem className="py-3" asChild><Link to="/admin/questions/ai-assistant">Read questions from PDF</Link></DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <QuickExam open={newExam} onClose={() => setNewExam(false)} />
    </div>
  );
}

/** Stays on the screen while the admin goes from page to page. Only the part in the middle changes. */
export function AdminShell() {
  const { user, signOut } = useAuth();
  const { pathname, search } = useLocation();
  const [head, setHead] = useState<Head>({ title: '' });
  const [menuOpen, setMenuOpen] = useState(false);
  const tabs = useRef<HTMLElement>(null);
  const exam = new URLSearchParams(search).get('exam');

  useEffect(() => { void loadAdminPagesQuietly(); sendWaitingEmails(); sendForgottenClips().catch(() => undefined); }, []);
  useNewVersion(pathname);

  const menu = (kind: 'side' | 'menu') => {
    const side = kind === 'side';
    const foot = cn('w-full', side ? 'h-auto flex-col gap-1 px-1 py-2 text-[11px] lg:h-9 lg:flex-row lg:justify-start lg:gap-3 lg:px-2 lg:text-sm' : 'justify-start gap-3 px-2');
    return (
      <div className="flex h-full flex-col">
        <Link to="/admin/dashboard" onClick={() => setMenuOpen(false)} className={cn('flex h-16 shrink-0 items-center gap-3 border-b px-4', side && 'justify-center lg:justify-start')}>
          <Logo className="h-9 w-9" />
          <span className={cn('leading-tight', side && 'hidden lg:block')}>
            <span className="block text-sm font-semibold">RKB Exams</span>
            <span className="block text-xs text-muted-foreground">Admin</span>
          </span>
        </Link>
        <AdminNav kind={kind} onGo={() => setMenuOpen(false)} />
        <div className={cn('space-y-1 border-t p-3', side && 'px-1 lg:px-3')}>
          <p className={cn('truncate px-2 pb-1 text-xs text-muted-foreground', side && 'hidden lg:block')} title={user?.email}>{user?.email}</p>
          <Button asChild variant="ghost" size="sm" className={foot}><Link to="/"><ExternalLink className="h-4 w-4" />{side ? <><span className="lg:hidden">Website</span><span className="hidden lg:inline">Open website</span></> : 'Open website'}</Link></Button>
          <Button variant="ghost" size="sm" onClick={signOut} className={foot}><LogOut className="h-4 w-4" />Sign out</Button>
        </div>
      </div>
    );
  };

  return (
    <HeadContext.Provider value={setHead}>
      <div className="flex h-dvh overflow-hidden bg-background print:block print:h-auto print:overflow-visible">
        <aside className="no-print hidden w-20 shrink-0 border-r bg-card md:block lg:w-56">{menu('side')}</aside>

        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetContent side="left" className="w-64 p-0">
            <SheetTitle className="sr-only">Menu</SheetTitle>
            {menu('menu')}
          </SheetContent>
        </Sheet>

        <div className="flex min-w-0 flex-1 flex-col">
          <OpenInApp />
          <header className="no-print shrink-0 border-b bg-card">
            <div className="flex min-h-14 items-center gap-2 px-4 py-2 md:min-h-16 lg:px-6">
              <Button variant="ghost" size="icon" className="-ml-2 md:hidden" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
                <Menu className="h-5 w-5" />
              </Button>
              <div key={head.title} className="title-in min-w-0">
                <h1 className="truncate text-lg font-semibold">{head.title}</h1>
                {head.description && <p className="hidden truncate text-sm text-muted-foreground sm:block">{head.description}</p>}
              </div>
              <SearchEverywhere />
            </div>
            {pathname.startsWith('/admin/questions') && (
              <nav ref={tabs} className="relative flex gap-6 overflow-x-auto px-4 [scrollbar-width:none] lg:px-6" aria-label="Questions">
                {questionTabs.map((tab) => (
                  <Link
                    key={tab.url}
                    to={exam ? `${tab.url}?exam=${exam}` : tab.url}
                    aria-current={pathname === tab.url ? 'page' : undefined}
                    ref={(el) => { if (el && pathname === tab.url && tabs.current) tabs.current.scrollLeft = el.offsetLeft - 48; }}
                    className={cn('shrink-0 py-2.5 text-sm transition-colors md:pt-0', pathname === tab.url ? 'font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground')}
                  >
                    {tab.title}
                  </Link>
                ))}
                <GoldBar at={pathname} side="bottom" />
              </nav>
            )}
          </header>

          <Suspense fallback={<main className={mainClass}><Loading /></main>}>
            <main key={pathname} className={cn('arrive', mainClass)}><ErrorBoundary><Outlet /></ErrorBoundary></main>
          </Suspense>

          {/^\/admin\/(dashboard|exams)$/.test(pathname) && <PlusButton />}
          <div className="no-print shrink-0 border-t bg-card pb-[env(safe-area-inset-bottom)] md:hidden [@media(max-height:500px)]:hidden"><AdminNav kind="bottom" /></div>
        </div>
      </div>
    </HeadContext.Provider>
  );
}

/** What an admin page shows inside the frame above. */
export function AdminLayout({ title, description, children }: Head & { children: ReactNode }) {
  const setHead = useContext(HeadContext);
  useLayoutEffect(() => { setHead({ title, description }); }, [setHead, title, description]);
  return <>{children}</>;
}
