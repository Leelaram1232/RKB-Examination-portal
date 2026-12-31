import { useEffect, useRef, useState } from 'react';
import type { RemoteTrack } from 'livekit-client';
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import { ZoomBox } from '@/components/ZoomBox';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useLiveRoom, type LiveKind, type LiveViews } from '@/hooks/useLiveRoom';
import { cn } from '@/lib/utils';

const PATIENCE_MS = 45_000;
const ONE_MS = 15 * 60_000, ALL_MS = 5 * 60_000;
const PER_PAGE = 12;

export interface Watched { id: string; name: string; online: boolean; warnings: number; paused: boolean; camera?: string; screen?: string }

function Video({ track, className, label }: { track: RemoteTrack; className?: string; label: string }) {
  const el = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = el.current!;
    track.attach(video);
    return () => { track.detach(video); };
  }, [track]);
  return <video ref={el} autoPlay playsInline muted aria-label={label} className={cn('pointer-events-none h-full w-full object-contain', className)} />;
}

/** The live picture; until it comes, the last photo. */
function Picture({ student, kind, views, cover }: { student: Watched; kind: LiveKind; views: LiveViews; cover?: boolean }) {
  const track = views[student.id]?.[kind], photo = student[kind], what = kind === 'screen' ? 'Screen' : 'Camera';
  if (track) return <Video track={track} label={`${what} of ${student.name}, live`} className={cover && kind === 'camera' ? 'object-cover' : undefined} />;
  if (photo) return <img src={photo} alt={`${what} of ${student.name}, last photo`} draggable={false} className={cn('h-full w-full opacity-70', cover && kind === 'camera' ? 'object-cover' : 'object-contain')} />;
  return <p className="flex h-full items-center justify-center p-3 text-center text-sm text-white/80">{kind === 'screen' ? 'No screen yet' : 'No camera picture yet'}</p>;
}

const Tag = ({ live }: { live: boolean }) => <Badge variant={live ? 'destructive' : 'secondary'}>{live ? 'Live' : 'Last photo'}</Badge>;

const Stopped = ({ onResume }: { onResume: () => void }) => (
  <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded border border-gold/60 bg-gold/15 p-3 text-sm">
    <span>Live video stopped by itself to save your free minutes.</span>
    <Button size="sm" onClick={onResume}>Continue live</Button>
  </div>
);
const Problem = ({ text }: { text: string }) => <p role="alert" className="rounded border border-destructive/40 bg-destructive/10 p-3 text-sm">Live video does not work: {text}</p>;

/** One student large, with the camera or the shared screen in front. A tap on the small one changes them. */
function Stage({ student, views, kinds, start }: { student: Watched; views: LiveViews; kinds: LiveKind[]; start: LiveKind }) {
  const [front, setFront] = useState<LiveKind>(start);
  const back: LiveKind = front === 'camera' ? 'screen' : 'camera';
  return (
    <div>
      <div className="relative">
        <ZoomBox key={front} className="h-[60dvh] bg-black"><Picture student={student} kind={front} views={views} /></ZoomBox>
        <span className="pointer-events-none absolute left-2 top-2"><Tag live={!!views[student.id]?.[front]} /></span>
        {kinds.length > 1 && (
          <button type="button" onClick={() => setFront(back)} aria-label={back === 'screen' ? 'Show the screen large' : 'Show the camera large'} className="absolute right-2 top-2 h-20 w-28 overflow-hidden rounded border-2 border-white/80 bg-black shadow-lg sm:h-28 sm:w-40">
            <Picture student={student} kind={back} views={views} />
          </button>
        )}
      </div>
    </div>
  );
}

const all = (id: string, kinds: LiveKind[]) => kinds.map((k) => `${id}:${k}`);

/** Live camera and screen of one student. They are sent only while this is open, so the free LiveKit minutes last. */
export function WatchLive({ examId, student, kinds, onClose }: { examId: string; student: Watched; kinds: LiveKind[]; onClose: () => void }) {
  const { views, problem, stopped, resume } = useLiveRoom(examId, [student.id], all(student.id, kinds), ONE_MS);
  const [late, setLate] = useState(false);
  const coming = !Object.values(views[student.id] ?? {}).some(Boolean);
  useEffect(() => {
    setLate(false);
    if (!coming || stopped) return;
    const timer = setTimeout(() => setLate(true), PATIENCE_MS);
    return () => clearTimeout(timer);
  }, [coming, stopped]);
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-5xl gap-3">
        <DialogHeader className="pr-8">
          <DialogTitle>{student.name}, live</DialogTitle>
          <DialogDescription>{coming && !stopped && !problem ? (late ? 'No video yet. The student may be offline or not be sharing.' : 'Connecting') : 'Close this when you have seen enough. It uses 2 free LiveKit minutes each minute.'}</DialogDescription>
        </DialogHeader>
        {problem && <Problem text={problem} />}
        {stopped && <Stopped onResume={resume} />}
        <Stage student={student} views={views} kinds={kinds} start={kinds[0]} />
      </DialogContent>
    </Dialog>
  );
}

/** All students at once. A tap on one shows it large. */
export function LiveWall({ examId, students, kinds, onClose }: { examId: string; students: Watched[]; kinds: LiveKind[]; onClose: () => void }) {
  const [kind, setKind] = useState<LiveKind>(kinds[0]);
  const [page, setPage] = useState(0);
  const [big, setBig] = useState<string | null>(null);
  const pages = Math.max(1, Math.ceil(students.length / PER_PAGE)), here = Math.min(page, pages - 1);
  const shown = students.slice(here * PER_PAGE, (here + 1) * PER_PAGE), online = shown.filter((s) => s.online);
  const large = students.find((s) => s.id === big);
  const { views, problem, stopped, resume } = useLiveRoom(examId, online.map((s) => s.id), large ? all(large.id, kinds) : online.map((s) => `${s.id}:${kind}`), ALL_MS);
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        className="flex h-dvh max-h-none w-screen max-w-none flex-col gap-3 rounded-none p-3 sm:rounded-none sm:p-5"
        onEscapeKeyDown={(e) => { if (big) { e.preventDefault(); setBig(null); } }}
      >
        <DialogHeader className="pr-10 text-left">
          <DialogTitle>{large ? `${large.name}, live` : 'All students, live'}</DialogTitle>
          <DialogDescription>
            {`Uses about ${online.length + 1} of your free LiveKit minutes each minute, and stops by itself after 5 minutes.`}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          {large && <Button variant="outline" size="sm" onClick={() => setBig(null)}><ArrowLeft className="mr-1.5 h-4 w-4" />All students</Button>}
          {!large && kinds.length > 1 && kinds.map((k) => <Button key={k} size="sm" variant={k === kind ? 'default' : 'outline'} aria-pressed={k === kind} onClick={() => setKind(k)}>{k === 'camera' ? 'Cameras' : 'Screens'}</Button>)}
          {!large && pages > 1 && (
            <span className="ml-auto flex items-center gap-2 text-sm">
              <Button size="icon" variant="outline" aria-label="Students before" disabled={!here} onClick={() => setPage(here - 1)}><ChevronLeft className="h-4 w-4" /></Button>
              {here + 1} of {pages}
              <Button size="icon" variant="outline" aria-label="Next students" disabled={here + 1 >= pages} onClick={() => setPage(here + 1)}><ChevronRight className="h-4 w-4" /></Button>
            </span>
          )}
        </div>
        {problem && <Problem text={problem} />}
        {stopped && <Stopped onResume={resume} />}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {large ? <Stage key={large.id} student={large} views={views} kinds={kinds} start={kind} /> : (
            <ul className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-3 xl:grid-cols-4">
              {shown.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => setBig(s.id)} aria-label={`Show ${s.name} large`} className={cn('block w-full overflow-hidden rounded border bg-card text-left', s.paused && 'border-warning ring-1 ring-warning')}>
                    <span className={cn('relative block bg-black', kind === 'screen' ? 'aspect-video' : 'aspect-[4/3]')}>
                      <Picture student={s} kind={kind} views={views} cover />
                      <span className="absolute left-1.5 top-1.5">{s.online ? <Tag live={!!views[s.id]?.[kind]} /> : <Badge variant="outline" className="bg-background">Not connected</Badge>}</span>
                    </span>
                    <span className="flex items-center justify-between gap-2 px-2 py-1.5 text-sm">
                      <span className="truncate font-medium">{s.name}</span>
                      <span className={cn('shrink-0 text-xs', s.warnings ? 'font-semibold text-destructive' : 'text-muted-foreground')}>{s.paused ? 'Paused' : `${s.warnings} warning${s.warnings === 1 ? '' : 's'}`}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
