import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, LayoutGrid, MessageSquare, Pause, Play, Video } from 'lucide-react';
import { toast } from 'sonner';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { ExamHall } from '@/components/admin/ExamHall';
import { Figures } from '@/components/admin/Figures';
import { MessageStudents } from '@/components/admin/MessageStudents';
import { PhotoViewer, type Photo } from '@/components/admin/PhotoViewer';
import { EventLine, eventPhotos, StudentRecord } from '@/components/admin/StudentRecord';
import { WaitingVideos } from '@/components/admin/WarningVideos';
import { LiveWall, WatchLive, type Watched } from '@/components/admin/WatchLive';
import { Loading } from '@/components/Loading';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { allowExam, isOnline, loadLive, pauseExam, signPictures, timeLeft, type LiveStudent } from '@/lib/liveExam';
import type { LiveKind } from '@/hooks/useLiveRoom';
import { calm, useGlide } from '@/lib/motion';
import { cn } from '@/lib/utils';
import { duration, OUTSIDE, TOO_LONG } from '../../../supabase/functions/_shared/warningText';

interface Exam { exam_name: string; max_violations: number | null; proctoring_enabled: boolean | null; screen_recording_enabled: boolean | null }

const EVERY_MS = 10_000;
const RECENT_MS = 10 * 60_000;

const minutes = (ms: number) => (ms <= 0 ? 'Time is over' : ms < 60_000 ? 'Less than a minute left' : `${Math.floor(ms / 60_000)} min left`);

const LiveMonitoring = () => {
  const { examId = '' } = useParams<{ examId: string }>();
  const [exam, setExam] = useState<Exam | null>(null);
  const [students, setStudents] = useState<LiveStudent[] | null>(null);
  const [problem, setProblem] = useState('');
  const [urls, setUrls] = useState<Record<string, string>>({});
  const signed = useRef(new Map<string, { at: string; until: number }>());
  const known = useRef<Set<string> | null>(null);
  const [message, setMessage] = useState<LiveStudent[] | null>(null);
  const [watch, setWatch] = useState<string | null>(null);
  const [wall, setWall] = useState(false);
  const [zoom, setZoom] = useState<{ student: string; photo: string } | null>(null);
  const [record, setRecord] = useState<LiveStudent | null>(null);
  const [busy, setBusy] = useState('');

  // Paused students first, the others stay in their order.
  const writing = (students ?? []).filter((s) => !s.is_completed).sort((a, b) => Number(b.is_blocked) - Number(a.is_blocked));
  const cards = useGlide<HTMLUListElement>(writing.map((s) => s.id).join());

  const load = useCallback(async () => {
    try {
      const list = await loadLive(examId);
      setStudents(list);
      setProblem('');

      // New warnings since the last look
      const counted = list.flatMap((s) => s.events.filter((e) => e.id && e.counted !== false).map((e) => ({ s, e })));
      if (known.current) counted.filter(({ e }) => !known.current!.has(e.id!)).forEach(({ s, e }) => toast.warning(`${s.name}: ${e.type}`));
      known.current = new Set([...(known.current ?? []), ...counted.map(({ e }) => e.id!)]);

      // Only pictures that are new, or whose address stops working soon
      const now = Date.now();
      const wanted: [string, string][] = list.flatMap((s): [string, string][] => [
        ...(s.snapshot_at ? [[`${s.id}/live.jpg`, s.snapshot_at] as [string, string]] : []),
        ...(s.screen_at ? [[`${s.id}/screen.jpg`, s.screen_at] as [string, string]] : []),
        ...s.events.filter((e) => e.picture).map((e): [string, string] => [`${s.id}/${e.picture}`, 'once']),
      ]);
      const fresh = wanted.filter(([path, at]) => { const old = signed.current.get(path); return !old || old.at !== at || old.until < now; });
      if (fresh.length) {
        const next = await signPictures(fresh.map(([path]) => path));
        fresh.forEach(([path, at]) => { if (next[path]) signed.current.set(path, { at, until: now + 8 * 60_000 }); });
        setUrls((u) => ({ ...u, ...next }));
      }
    } catch (e) {
      setProblem((e as Error).message);
    }
  }, [examId]);

  useEffect(() => {
    supabase.from('exams').select('exam_name, max_violations, proctoring_enabled, screen_recording_enabled').eq('id', examId).maybeSingle().then(({ data }) => setExam(data as Exam | null));
    load();
    const timer = setInterval(() => { if (!document.hidden) load(); }, EVERY_MS);
    const back = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', back);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', back); };
  }, [examId, load]);

  const act = async (s: LiveStudent, job: (id: string) => Promise<boolean>, done: string) => {
    setBusy(s.id);
    try {
      if (await job(s.id)) toast.success(done);
      await load();
    } catch (e) { toast.error((e as Error).message); }
    setBusy('');
  };

  const showCard = (id: string) => {
    const card = document.getElementById(`seat-${id}`);
    card?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'center' });
    card?.animate([{ boxShadow: '0 0 0 4px hsl(var(--gold))' }, { boxShadow: '0 0 0 4px hsl(var(--gold) / 0)' }], { duration: 1600, delay: 350, fill: 'backwards' });
  };

  if (!students && !problem) return <AdminLayout title="Live exam"><Loading /></AdminLayout>;

  const now = Date.now();
  const max = exam?.max_violations ?? 3;
  const paused = writing.filter((s) => s.is_blocked);
  const recent = writing.flatMap((s) => s.events
    .filter((e) => (e.counted !== false || e.picture) && !e.cancelled && e.timestamp && now - Date.parse(e.timestamp) < RECENT_MS)
    .map((e) => ({ s, e }))).sort((a, b) => Date.parse(b.e.timestamp!) - Date.parse(a.e.timestamp!)).slice(0, 8);

  const kinds: LiveKind[] = [...(exam?.proctoring_enabled ? ['camera' as const] : []), ...(exam?.screen_recording_enabled ? ['screen' as const] : [])];
  const watched = (s: LiveStudent): Watched => ({
    id: s.id, name: s.name, online: isOnline(s), warnings: s.violation_count, paused: s.is_blocked,
    camera: s.snapshot_at ? urls[`${s.id}/live.jpg`] : undefined, screen: s.screen_at ? urls[`${s.id}/screen.jpg`] : undefined,
  });
  /** ", for 1 min 35 s" once the student is back */
  const outsideOf = (s: LiveStudent) => {
    // The time is written at the warning for leaving, the one before "stayed outside".
    const at = s.events.map((e) => e.type).lastIndexOf(TOO_LONG);
    const seconds = s.events.slice(Math.max(0, at - 3), at + 1).reverse().find((e) => e.seconds && (e.type === TOO_LONG || OUTSIDE.includes(e.type ?? '')))?.seconds;
    return seconds ? `, for ${duration(seconds)}` : ' and is still outside';
  };
  const time = (at: string) => new Date(at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  /** Everything there is of a student: the newest photos, then those of the warnings. */
  const photosOf = (s: LiveStudent): Photo[] => [
    ...(s.snapshot_at && urls[`${s.id}/live.jpg`] ? [{ key: 'live', url: urls[`${s.id}/live.jpg`], title: 'Camera', note: time(s.snapshot_at) }] : []),
    ...(s.screen_at && urls[`${s.id}/screen.jpg`] ? [{ key: 'screen', url: urls[`${s.id}/screen.jpg`], title: 'Screen', note: time(s.screen_at) }] : []),
    ...eventPhotos(s.id, [...s.events].reverse(), urls),
  ];
  const zoomed = zoom && (students ?? []).find((s) => s.id === zoom.student), watching = (students ?? []).find((s) => s.id === watch);

  return (
    <AdminLayout title="Live exam" description={exam?.exam_name}>
      <div className="space-y-6">
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm"><Link to={`/admin/exams/${examId}`}><ArrowLeft className="mr-1.5 h-4 w-4" />Exam details</Link></Button>
          <Button asChild variant="outline" size="sm"><Link to={`/admin/exams/${examId}/sessions`}>Students writing</Link></Button>
          {kinds.length > 0 && <Button size="sm" className="sm:ml-auto" disabled={!writing.some(isOnline)} onClick={() => setWall(true)}><LayoutGrid className="mr-1.5 h-4 w-4" />Watch all live</Button>}
          <Button size="sm" variant={kinds.length ? 'outline' : 'default'} className={kinds.length ? undefined : 'sm:ml-auto'} disabled={!writing.length} onClick={() => setMessage(writing)}><MessageSquare className="mr-1.5 h-4 w-4" />Message to all</Button>
        </div>

        {exam && !exam.screen_recording_enabled && <p className="text-sm text-muted-foreground">Screens are not shared in this exam. To see them, turn on Screen sharing in <Link className="underline" to={`/admin/exams/${examId}/edit`}>Edit exam</Link> before the students start.</p>}

        {problem && <p role="alert" className="rounded border border-destructive/40 bg-destructive/10 p-3 text-sm">{problem}</p>}

        <WaitingVideos examId={examId} refresh={students} />

        <Figures items={[['Writing now', writing.length], ['Connected', writing.filter(isOnline).length], ['Paused', paused.length], ['Finished', (students ?? []).length - writing.length]]} />

        {writing.length > 0 && <ExamHall onOpen={showCard} seats={writing.map((s) => ({ id: s.id, name: s.name, warnings: s.violation_count, state: s.is_blocked ? 'paused' : !isOnline(s) || (s.camera_ok === false && exam?.proctoring_enabled) ? 'off' : 'ok' }))} />}

        {(paused.length > 0 || recent.length > 0) && (
          <section aria-labelledby="attention" className="rounded border bg-card">
            <h2 id="attention" className="border-b px-4 py-3 font-semibold">Needs your attention</h2>
            <ul className="divide-y">
              {paused.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 bg-warning/10 px-4 py-3 text-sm">
                  <span><strong>{s.name}</strong> is paused {s.block_reason === 'teacher' ? 'by you' : s.block_reason === 'outside' ? `because the student left the exam${outsideOf(s)}` : `after ${s.violation_count} warning${s.violation_count === 1 ? '' : 's'}`}. The time stands still.</span>
                  <span className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => setRecord(s)}>See the warnings</Button>
                    <Button size="sm" disabled={busy === s.id} onClick={() => act(s, allowExam, `${s.name} can continue`)}>Allow to continue</Button>
                  </span>
                </li>
              ))}
              {recent.map(({ s, e }) => (
                <li key={`${s.id}${e.id ?? e.timestamp}`} className="px-4 py-3">
                  <p className="mb-1 text-sm font-semibold">{s.name}</p>
                  <EventLine sessionId={s.id} event={e} url={e.picture ? urls[`${s.id}/${e.picture}`] : undefined} onZoom={() => setZoom({ student: s.id, photo: e.picture! })} onChange={load} />
                </li>
              ))}
            </ul>
          </section>
        )}

        {students && !writing.length && (
          <div className="rounded border border-dashed p-10 text-center">
            <p className="font-medium">No one is writing now</p>
            <p className="mt-1 text-sm text-muted-foreground">Students appear here when they start the exam.</p>
          </div>
        )}

        <ul ref={cards} className="relative grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {writing.map((s) => {
            const online = isOnline(s);
            const picture = urls[`${s.id}/live.jpg`];
            const screen = urls[`${s.id}/screen.jpg`];
            const left = timeLeft(s, now);
            return (
              <li key={s.id} id={`seat-${s.id}`} className={cn('scroll-mt-4 overflow-hidden rounded border bg-card transition-[border-color,box-shadow] duration-300', s.is_blocked && 'border-warning ring-1 ring-warning')}>
                <div className="relative aspect-[4/3] bg-muted">
                  {picture && s.snapshot_at
                    ? <button type="button" aria-label={`Show the camera photo of ${s.name} large`} onClick={() => setZoom({ student: s.id, photo: 'live' })} className="block h-full w-full cursor-zoom-in"><img src={picture} alt={`Camera of ${s.name}`} className={cn('h-full w-full object-cover', !online && 'opacity-50')} /></button>
                    : <p className="flex h-full items-center justify-center p-4 text-center text-sm text-muted-foreground">{exam?.proctoring_enabled ? 'No camera picture yet' : 'The camera is switched off for this exam'}</p>}
                  <Badge className="absolute left-2 top-2" variant={!online || s.camera_ok === false ? 'destructive' : 'secondary'}>{!online ? 'Not connected' : s.camera_ok === false && exam?.proctoring_enabled ? 'Camera off' : 'Connected'}</Badge>
                  {s.is_blocked && <Badge className="absolute right-2 top-2 bg-warning">Paused</Badge>}
                </div>
                {screen && s.screen_at && <button type="button" aria-label={`Show the screen photo of ${s.name} large`} onClick={() => setZoom({ student: s.id, photo: 'screen' })} className="block w-full cursor-zoom-in border-t bg-muted"><img src={screen} alt={`Screen of ${s.name}`} className="aspect-video w-full object-contain" /></button>}
                <div className="space-y-3 p-4">
                  <div>
                    <h3 className="truncate font-semibold">{s.name}</h3>
                    <p className="text-sm text-muted-foreground">{s.number}{left !== null && `, ${minutes(left)}`}</p>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <button type="button" className="underline" onClick={() => setRecord(s)}>Warnings: <strong key={s.violation_count} className={cn('inline-block', s.violation_count > 0 && 'pop text-destructive')}>{s.violation_count} of {max}</strong></button>
                    {s.message && <span className="text-muted-foreground" title={s.message.body}>Message {s.message.read_at ? 'read' : s.message.delivered_at ? 'delivered' : 'sent'}</span>}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {kinds.length > 0 && <Button size="sm" variant="outline" className="col-span-2" disabled={!online} onClick={() => setWatch(s.id)}><Video className="mr-1.5 h-4 w-4" />Watch live</Button>}
                    <Button size="sm" variant="outline" onClick={() => setMessage([s])}><MessageSquare className="mr-1.5 h-4 w-4" />Message</Button>
                    {s.is_blocked
                      ? <Button size="sm" disabled={busy === s.id} onClick={() => act(s, allowExam, `${s.name} can continue`)}><Play className="mr-1.5 h-4 w-4" />Allow</Button>
                      : <Button size="sm" variant="outline" disabled={busy === s.id} onClick={() => act(s, pauseExam, `${s.name} is paused`)}><Pause className="mr-1.5 h-4 w-4" />Pause</Button>}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {message && <MessageStudents to={message} onClose={() => setMessage(null)} onSent={load} />}
      {watching && <WatchLive examId={examId} student={watched(watching)} kinds={kinds} onClose={() => setWatch(null)} />}
      {wall && <LiveWall examId={examId} students={writing.map(watched)} kinds={kinds} onClose={() => setWall(false)} />}
      {zoomed && <PhotoViewer name={zoomed.name} photos={photosOf(zoomed)} at={zoom!.photo} onChange={(photo) => setZoom({ student: zoomed.id, photo })} onClose={() => setZoom(null)} />}
      {record && <StudentRecord sessionId={record.id} name={record.name} onClose={() => setRecord(null)} onChange={load} />}
    </AdminLayout>
  );
};

export default LiveMonitoring;
