import { callServer, supabase } from '@/lib/supabase';
import { clipPlaces } from '@/lib/proctoring';

/**
 * Short videos of warnings. The camera and the shared screen are always being recorded in the memory of this computer,
 * in pieces that overlap. A warning keeps the piece that began before it; everything else is thrown away and never sent.
 */
const BEFORE_MS = 10_000, AFTER_MS = 8_000;
/** Outside the exam everything is recorded until the student is back, in videos of at most a minute. */
const OUTSIDE_MS = 50_000, BACK_MS = 4_000, MOST_OUTSIDE = 5; // videos of one time outside
const MOST = 12, MOST_PLAY = 4; // for one student in one exam. Playing leaves room for the warnings.
const TYPES = ['video/mp4;codecs=avc1.42E028', 'video/mp4', 'video/webm;codecs=vp8', 'video/webm'];

/** Playing takes fewer of the places. Outside: goes on until `back`. */
export type ClipReason = 'play' | 'outside';
type Kind = 'camera' | 'screen';
/** A recorder keeps the size of the camera and the screen, so only this makes the files small. */
const BITS: Record<Kind, number> = { camera: 160_000, screen: 300_000 };

interface Piece { recorder: MediaRecorder; since: number; held: boolean; done: Promise<Blob> }

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Records one stream in overlapping pieces. */
class Loop {
  private pieces: Piece[] = [];
  private track: MediaStreamTrack;
  private timer: number;
  constructor(stream: MediaStream, private kind: Kind, private type: string) {
    this.track = stream.getVideoTracks()[0].clone(); // stopping it does not stop the original
    this.next();
    this.timer = window.setInterval(() => this.next(), BEFORE_MS);
  }
  private next() {
    if (this.track.readyState !== 'live') return;
    const now = Date.now();
    this.pieces = this.pieces.filter((p) => {
      if (p.held || now - p.since < 2 * BEFORE_MS - 500) return true;
      if (p.recorder.state !== 'inactive') p.recorder.stop();
      return false;
    });
    try {
      const recorder = new MediaRecorder(new MediaStream([this.track]), { mimeType: this.type, videoBitsPerSecond: BITS[this.kind] });
      const parts: Blob[] = [];
      const done = new Promise<Blob>((resolve) => {
        recorder.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
        recorder.onstop = () => resolve(new Blob(parts, { type: this.type.split(';')[0] }));
        recorder.onerror = () => resolve(new Blob([]));
      });
      recorder.start();
      this.pieces.push({ recorder, since: now, held: false, done });
    } catch (e) { console.warn('[clips] cannot record:', e); }
  }
  /** The oldest piece: it began up to 20 seconds ago. `end` tells when it is enough. */
  async take(end: Promise<void>): Promise<Blob> {
    const piece = this.pieces[0];
    if (!piece) return new Blob([]);
    piece.held = true;
    await Promise.race([end, piece.done]);
    if (piece.recorder.state !== 'inactive') piece.recorder.stop();
    this.pieces = this.pieces.filter((p) => p !== piece);
    return await Promise.race([piece.done, wait(4000).then(() => new Blob([]))]);
  }
  close() {
    clearInterval(this.timer);
    this.pieces.forEach((p) => { if (!p.held && p.recorder.state !== 'inactive') p.recorder.stop(); });
    // A piece that is still needed ends first.
    void Promise.all(this.pieces.filter((p) => p.held).map((p) => p.done)).then(() => this.track.stop());
  }
}

/** Belongs to one exam, not to a page: after submitting the last videos are still sent. */
export class WarningClips {
  private loops: Partial<Record<Kind, Loop>> = {};
  private made = 0;
  private play = 0;
  /** The student is outside. No parts yet: another warning is still being recorded. */
  private outside: { id: string; type: string; parts: number } | null = null;
  private stopped = false;
  private now: Promise<void> | null = null; // the warning that is being recorded
  private endNow = () => {};
  private work = new Set<Promise<void>>();
  private type = typeof MediaRecorder === 'undefined' ? undefined : TYPES.find((t) => MediaRecorder.isTypeSupported(t));

  constructor(private session: string) {}

  source(kind: Kind, stream: MediaStream | null) {
    this.loops[kind]?.close();
    delete this.loops[kind];
    if (stream?.getVideoTracks()[0]?.readyState === 'live' && this.type && !this.stopped) this.loops[kind] = new Loop(stream, kind, this.type);
  }

  /** Keeps what was recorded around now. A second warning during these seconds is in the same video. */
  keep(id: string, type: string, why?: ClipReason) {
    if (why === 'outside' && !this.stopped) this.outside ??= { id, type, parts: this.now ? 0 : 1 };
    if (this.now || this.stopped || this.made >= MOST || (why === 'play' && this.play >= MOST_PLAY) || !Object.keys(this.loops).length) return;
    if (why === 'play') this.play++;
    this.made++;
    const end = new Promise<void>((resolve) => { this.endNow = resolve; setTimeout(resolve, why === 'outside' ? OUTSIDE_MS : AFTER_MS); });
    this.now = end;
    const files = Promise.all((Object.entries(this.loops) as [Kind, Loop][]).map(async ([kind, loop]) => ({ kind, blob: await loop.take(end) })));
    const job = files.then((all) => {
      this.now = null;
      // Still outside: the next video begins where this one ends.
      const o = this.outside;
      if (o && o.parts < MOST_OUTSIDE && ++o.parts) this.keep(o.parts === 1 ? o.id : `${o.id}_${o.parts}`, o.type, 'outside');
      return this.upload(id, type, all.filter((f) => f.blob.size > 1000));
    }).catch((e) => console.warn('[clips] not saved:', e));
    this.work.add(job);
    void job.finally(() => this.work.delete(job));
  }

  /** The student is back in the exam. A few more seconds, then the video ends. */
  back() {
    if (!this.outside) return;
    this.outside = null;
    const end = this.endNow;
    setTimeout(end, BACK_MS);
  }

  private async upload(id: string, type: string, files: { kind: Kind; blob: Blob }[]) {
    if (!files.length) return;
    const ext = files[0].blob.type.includes('webm') ? 'webm' : 'mp4';
    let left = files;
    for (let attempt = 0; attempt < 4 && left.length; attempt++) {
      if (attempt) await wait(attempt * 4000);
      try {
        const places = await clipPlaces(this.session, { id, type, kinds: left.map((f) => f.kind), ext });
        if (!places.length) return; // not wanted, or enough
        const failed: typeof files = [];
        for (const file of left) {
          const place = places.find((p) => p.kind === file.kind);
          if (!place) continue;
          const { error } = await supabase.storage.from('warning-clips').uploadToSignedUrl(place.path, place.token, file.blob, { contentType: file.blob.type, upsert: true });
          if (error) { console.warn('[clips] upload:', error.message); failed.push(file); }
        }
        left = failed;
      } catch (e) { console.warn('[clips] upload:', (e as Error).message); }
    }
  }

  /** The student leaves the exam page. When the exam is over, the videos go to the teacher by mail. */
  async finish() {
    if (this.stopped) return;
    this.stopped = true;
    this.outside = null;
    this.endNow();
    (Object.keys(this.loops) as Kind[]).forEach((k) => this.source(k, null));
    if (!this.made) return;
    await Promise.all([...this.work]);
    await sendWaitingClips({ session_id: this.session }).catch(() => undefined); // the admin's page sends what is left
  }
}

/** Mails what is waiting, one mail after the other. Gives how many files were sent, and what went wrong. */
export async function sendWaitingClips(what: { session_id?: string; exam_id?: string; force?: boolean }): Promise<{ sent: number; problem?: string }> {
  let sent = 0;
  for (let i = 0; i < 60; i++) {
    const reply = await callServer<{ sent: number; more: boolean; problem?: string }>('send-clips', what);
    sent += reply.sent;
    if (reply.problem || !reply.more) return { sent, problem: reply.problem };
  }
  return { sent };
}

/** For the start of the admin pages: a student's browser may have been closed before its videos were mailed. */
export async function sendForgottenClips() {
  const { count } = await supabase.from('warning_clips' as never).select('id', { count: 'exact', head: true }).is('mailed_at', null);
  if (count) await sendWaitingClips({});
}
