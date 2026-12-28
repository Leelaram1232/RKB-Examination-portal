import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import { Logo } from '@/components/Logo';
import { Button } from '@/components/ui/button';
import { appLink, inAndroidBrowser } from '@/lib/androidApp';

const KEY = 'rkb-no-app';

/** For admins who come here from the RKB app: that opens a browser, and from there one tap goes to the RKB Exams app. */
export function OpenInApp() {
  const here = useLocation();
  const { pathname, search } = here.state?.from ?? here; // on the sign-in page: the page that was asked for
  const [hidden, setHidden] = useState(() => !inAndroidBrowser() || !!sessionStorage.getItem(KEY));
  if (hidden) return null;
  return (
    <div className="no-print flex items-center gap-3 border-b bg-muted px-4 py-2 text-sm">
      <Logo className="h-7 w-7" />
      <p className="min-w-0 flex-1">RKB Exams app installed?</p>
      <Button asChild size="sm"><a href={appLink(pathname + search)}>Open in app</a></Button>
      <Button variant="ghost" size="icon" className="-mr-2" aria-label="Stay in the browser" onClick={() => { sessionStorage.setItem(KEY, '1'); setHidden(true); }}><X className="h-4 w-4" /></Button>
    </div>
  );
}
