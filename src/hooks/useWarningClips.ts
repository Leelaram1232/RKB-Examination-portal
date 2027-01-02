import { useCallback, useEffect, useRef } from 'react';
import { WarningClips, type ClipReason } from '@/lib/warningClips';

/** Records short videos of warnings while the exam page is open. Gives the functions to keep one, and to end one. */
export function useWarningClips(on: boolean, sessionId: string | undefined, camera: MediaStream | null, screen: MediaStream | null, microphone: MediaStream | null) {
  const clips = useRef<WarningClips | null>(null);
  useEffect(() => {
    if (!on || !sessionId) return;
    const mine = new WarningClips(sessionId);
    clips.current = mine;
    return () => { clips.current = null; void mine.finish(); };
  }, [on, sessionId]);
  // After the effect above, so there is somebody to give the streams to.
  useEffect(() => { if (microphone) { const c = clips.current; c?.listen(microphone); return () => c?.listen(null); } }, [on, sessionId, microphone]);
  useEffect(() => { if (camera) { const c = clips.current; c?.source('camera', camera); return () => c?.source('camera', null); } }, [on, sessionId, camera]);
  useEffect(() => { if (screen) { const c = clips.current; c?.source('screen', screen); return () => c?.source('screen', null); } }, [on, sessionId, screen]);
  const keep = useCallback((id: string, type: string, why?: ClipReason) => clips.current?.keep(id, type, why), []);
  /** The student is back: a video of the time outside may end. */
  const over = useRef(() => { clips.current?.back(); });
  return { keep, over };
}
