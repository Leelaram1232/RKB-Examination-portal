import { useCallback, useEffect, useRef, type MutableRefObject } from 'react';
import { supabase } from '@/lib/supabase';
import { pulse as sendPulse, saveRecord, type ExamState, type Frames, type ProctorRecord } from '@/lib/proctoring';

const EVERY_MS = 30_000;
const GAP_MS = 3_000; // however often somebody knocks

/**
 * Tells the server every half minute that the student is here, with a new camera picture, and brings back the state
 * of the exam. The teacher's page knocks when there is news, so a message or a pause arrives at once.
 */
export function useExamPulse(sessionId: string | undefined, frames: MutableRefObject<Frames>, onState: (state: ExamState) => void) {
  const now = useRef({ busy: false, again: false, last: 0, count: 0, changes: 0 });
  const waiting = useRef<ProctorRecord[]>([]); // not on the server yet
  const read = useRef(new Set<string>());
  const ends = useRef(new Map<string, number>());
  const tell = useRef(onState);
  tell.current = onState;

  const send = useCallback(async (record: ProctorRecord) => {
    const state = await saveRecord(sessionId!, record);
    waiting.current = waiting.current.filter((r) => r.id !== record.id);
    now.current.changes++;
    return state;
  }, [sessionId]);

  const pulse = useCallback(async () => {
    const n = now.current;
    if (!sessionId) return;
    if (n.busy) { n.again = true; return; }
    n.busy = true;
    n.last = Date.now();
    try {
      for (const record of [...waiting.current]) await send(record).catch(() => null);
      const before = n.changes;
      const ids = [...read.current], over = [...ends.current].map(([id, seconds]) => ({ id, seconds }));
      const state = await sendPulse(sessionId, {
        camera_ok: frames.current.cameraOk?.(),
        picture: frames.current.camera?.(),
        screen: n.count++ % 2 === 0 ? frames.current.screen?.() : undefined,
        read: ids.length ? ids : undefined,
        ends: over.length ? over : undefined,
      });
      if (state) {
        ids.forEach((id) => read.current.delete(id));
        over.forEach(({ id }) => ends.current.delete(id));
        // An answer from before the newest warning must not take that warning back.
        const stale = waiting.current.some((r) => r.counted) || before !== n.changes;
        tell.current(stale && !state.is_completed ? { ...state, violation_count: undefined, is_blocked: state.is_blocked || undefined } : state);
      }
    } finally {
      n.busy = false;
      if (n.again) { n.again = false; setTimeout(pulse, GAP_MS); }
    }
  }, [sessionId, frames, send]);

  /** Pulse now, or a moment later when one was just sent. */
  const soon = useCallback(() => {
    const wait = now.current.last + GAP_MS - Date.now();
    if (wait <= 0) pulse();
    else setTimeout(pulse, wait);
  }, [pulse]);

  /** Kept until the server has it. Resolves to null when it could not be sent yet. */
  const record = useCallback(async (given: ProctorRecord) => {
    if (!sessionId) return null;
    const item = { ...given, made: Date.now() };
    waiting.current.push(item);
    now.current.changes++;
    try {
      const state = await send(item);
      if (!waiting.current.length) tell.current(state);
      return state;
    } catch (e) {
      console.warn('[exam] warning not sent yet:', (e as Error).message);
      return null;
    }
  }, [sessionId, send]);

  /** A warning or note is over. Goes with the next pulse. */
  const ended = useCallback((id: string, seconds: number) => { ends.current.set(id, Math.max(1, Math.round(seconds))); soon(); }, [soon]);

  const markRead = useCallback((id: string) => { read.current.add(id); soon(); }, [soon]);

  useEffect(() => {
    if (!sessionId) return;
    pulse();
    const timer = setInterval(pulse, EVERY_MS);
    // The knock has no content: what is new is asked from the server, so nobody can send false messages.
    const channel = supabase.channel(`exam_${sessionId}`).on('broadcast', { event: 'knock' }, soon).subscribe();
    window.addEventListener('online', soon);
    return () => {
      clearInterval(timer);
      supabase.removeChannel(channel);
      window.removeEventListener('online', soon);
    };
  }, [sessionId, pulse, soon]);

  return { record, ended, markRead };
}
