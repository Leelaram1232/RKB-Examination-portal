import { useEffect, useRef, useState } from 'react';
import type { RemoteParticipant, RemoteTrack, RemoteTrackPublication, Room } from 'livekit-client';
import { callServer } from '@/lib/supabase';
import { watchStudent } from '@/lib/liveExam';

export type LiveKind = 'camera' | 'screen';
export type LiveViews = Record<string, Partial<Record<LiveKind, RemoteTrack>>>;

const RENEW_MS = 30_000; // a student's page stops sending 75 seconds after the last renewal
const kindOf = (pub: { trackName: string; source: string }): LiveKind => (pub.trackName === 'screen' || pub.source === 'screen_share' ? 'screen' : 'camera');

/**
 * The teacher's side of live video. The students in `ids` send while this is open; `wants` are the pictures that are
 * loaded ("id:camera"). It stops by itself after `limitMs`, so a forgotten window does not use up the free minutes.
 */
export function useLiveRoom(examId: string, ids: string[], wants: string[], limitMs: number) {
  const [on, setOn] = useState(true);
  const [problem, setProblem] = useState('');
  const [views, setViews] = useState<LiveViews>({});
  const [room, setRoom] = useState<Room | null>(null);
  const wanted = useRef(new Set<string>());
  const watched = useRef(new Set<string>());
  const idKey = ids.join(), wantKey = wants.join();
  wanted.current = new Set(wants);

  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => setOn(false), limitMs);
    return () => clearTimeout(timer);
  }, [on, limitMs]);

  useEffect(() => {
    if (!on) return;
    let mine: Room | null = null, over = false;
    const fail = (e: unknown) => { if (!over) setProblem((e as Error)?.message || 'unknown problem'); };
    const change = (id: string, kind: LiveKind, track?: RemoteTrack) => { if (!over) setViews((v) => ({ ...v, [id]: { ...v[id], [kind]: track } })); };
    setProblem('');
    (async () => {
      const [{ Room, RoomEvent }, { url, token }] = await Promise.all([
        import('livekit-client'),
        callServer<{ url: string; token: string }>('get-stream-token', { exam_id: examId, session_id: `admin-${crypto.randomUUID()}`, role: 'admin' }),
      ]);
      if (over) return;
      mine = new Room();
      mine.on(RoomEvent.TrackPublished, (pub: RemoteTrackPublication, who: RemoteParticipant) => { if (wanted.current.has(`${who.identity}:${kindOf(pub)}`)) pub.setSubscribed(true); });
      mine.on(RoomEvent.TrackSubscribed, (track, pub, who) => change(who.identity, kindOf(pub), track));
      mine.on(RoomEvent.TrackUnsubscribed, (_track, pub, who) => change(who.identity, kindOf(pub)));
      mine.on(RoomEvent.Disconnected, () => { if (!over) setProblem('the connection was lost'); });
      await mine.connect(url, token, { autoSubscribe: false });
      if (over) return void mine.disconnect();
      setRoom(mine);
    })().catch(fail);
    return () => { over = true; setRoom(null); setViews({}); void mine?.disconnect(); };
  }, [examId, on]);

  // Loads only the pictures that are on the screen.
  useEffect(() => {
    room?.remoteParticipants.forEach((who) => who.trackPublications.forEach((pub) => {
      const want = wanted.current.has(`${who.identity}:${kindOf(pub)}`), p = pub as RemoteTrackPublication;
      if (p.isDesired !== want) p.setSubscribed(want);
    }));
  }, [room, wantKey]);

  // Asks the students' pages to send, and to stop.
  useEffect(() => {
    const next = new Set(on && idKey ? idKey.split(',') : []);
    const fail = (e: unknown) => setProblem((e as Error)?.message || 'unknown problem');
    for (const id of next) if (!watched.current.has(id)) watchStudent(id, true).catch(fail);
    for (const id of watched.current) if (!next.has(id)) watchStudent(id, false).catch(() => undefined);
    watched.current = next;
    if (!next.size) return;
    const renew = setInterval(() => { next.forEach((id) => { watchStudent(id, true, false).catch(fail); }); }, RENEW_MS);
    return () => clearInterval(renew);
  }, [idKey, on]);
  useEffect(() => () => {
    watched.current.forEach((id) => { watchStudent(id, false).catch(() => undefined); });
    watched.current = new Set();
  }, []);

  return { views, problem, stopped: !on, resume: () => setOn(true) };
}
