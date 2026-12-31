import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { shortDate } from '@/lib/dates';
import { cn } from '@/lib/utils';

interface Hit { key: string; kind: 'Page' | 'Exam' | 'Student'; title: string; text?: string; to: string }
const PAGES: [string, string][] = [
  ['Dashboard', '/admin/dashboard'], ['Exams', '/admin/exams'], ['New exam', '/admin/exams/new'], ['Registrations', '/admin/registrations'], ['Question bank', '/admin/questions'],
  ['Write new questions', '/admin/questions/generate'], ['Read questions from PDF', '/admin/questions/ai-assistant'], ['Paste questions', '/admin/questions/smart-paste'], ['Results', '/admin/results'], ['Activity log', '/admin/audit'], ['Settings and admins', '/admin/settings'],
];

/** One field for every student, exam and page. Ctrl K opens it. */
export function SearchEverywhere() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [busy, setBusy] = useState(false);
  const [at, setAt] = useState(0);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(true); } };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  useEffect(() => {
    const words = text.trim(), pages = PAGES.filter(([name]) => !words || name.toLowerCase().includes(words.toLowerCase())).map(([title, to]): Hit => ({ key: to, kind: 'Page', title, to }));
    setHits(pages); setAt(0);
    const safe = words.replace(/[,()%*\\"]/g, ' ').trim(); // these mean something else to the server
    if (!open || safe.length < 2) { setBusy(false); return; }
    let old = false;
    setBusy(true);
    const timer = setTimeout(async () => {
      const like = `%${safe}%`, digits = safe.replace(/\D/g, '');
      const [exams, students, numbers] = await Promise.all([
        supabase.from('exams').select('id, exam_name, exam_code, exam_date').or(`exam_name.ilike.${like},exam_code.ilike.${like}`).order('exam_date', { ascending: false }).limit(6),
        supabase.from('profiles').select('id, full_name, email, mobile').or(`full_name.ilike.${like},email.ilike.${like}${digits.length > 3 ? `,mobile.ilike.%${digits}%` : ''}`).limit(8),
        supabase.from('registrations').select('id, registration_number').ilike('registration_number', like).limit(5),
      ]);
      if (old) return;
      const students_ = (students.data ?? []) as { id: string; full_name: string; email: string | null; mobile: string | null }[];
      setHits([
        ...((exams.data ?? []) as { id: string; exam_name: string; exam_code: string; exam_date: string }[]).map((e): Hit => ({ key: e.id, kind: 'Exam', title: e.exam_name, text: `${e.exam_code}, ${shortDate(e.exam_date)}`, to: `/admin/exams/${e.id}` })),
        ...students_.map((s): Hit => ({ key: s.id, kind: 'Student', title: s.full_name, text: [s.mobile, s.email].filter(Boolean).join(', '), to: `/admin/registrations?q=${encodeURIComponent(s.email || s.mobile || s.full_name)}` })),
        ...((numbers.data ?? []) as { id: string; registration_number: string }[]).map((r): Hit => ({ key: r.id, kind: 'Student', title: r.registration_number, text: 'Registration number', to: `/admin/registrations?q=${encodeURIComponent(r.registration_number)}` })),
        ...pages,
      ]);
      setBusy(false);
    }, 250);
    return () => { old = true; clearTimeout(timer); };
  }, [text, open]);

  const go = (hit?: Hit) => { if (!hit) return; setOpen(false); setText(''); navigate(hit.to); };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); go(hits[at]); }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const next = Math.max(0, Math.min(hits.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)));
    setAt(next);
    list.current?.children[next]?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <>
      <Button variant="outline" size="sm" className="ml-auto shrink-0 gap-2 text-muted-foreground max-sm:border-0 max-sm:px-2" aria-label="Search everything" onClick={() => setOpen(true)}>
        <Search className="h-4 w-4" /><span className="hidden sm:inline">Search</span><kbd className="hidden rounded border px-1.5 text-[11px] lg:inline">Ctrl K</kbd>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="top-4 max-w-lg translate-y-0 gap-0 p-0 sm:top-[12vh]">
          <DialogTitle className="sr-only">Search everything</DialogTitle>
          <DialogDescription className="sr-only">Students by name, phone, email or number, exams and pages</DialogDescription>
          <div className="flex items-center gap-3 border-b px-4 pr-12">
            {busy ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : <Search className="h-4 w-4 shrink-0 text-muted-foreground" />}
            <input autoFocus value={text} onChange={(e) => setText(e.target.value)} onKeyDown={key} placeholder="Student, phone, exam or page" aria-label="Search" role="combobox" aria-expanded aria-controls="search-hits" className="h-14 min-w-0 flex-1 bg-transparent text-base outline-none" />
          </div>
          <ul ref={list} id="search-hits" role="listbox" className="max-h-[60dvh] overflow-y-auto py-2">
            {hits.map((h, i) => (
              <li key={h.kind + h.key} role="option" aria-selected={i === at}>
                <button type="button" tabIndex={-1} onMouseMove={() => setAt(i)} onClick={() => go(h)} className={cn('flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm', i === at && 'bg-muted')}>
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{h.title}</span>{h.text && <span className="block truncate text-xs text-muted-foreground">{h.text}</span>}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{h.kind}</span>
                </button>
              </li>
            ))}
            {!hits.length && <li className="px-4 py-6 text-center text-sm text-muted-foreground">{busy ? 'Searching' : 'Nothing found'}</li>}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}
