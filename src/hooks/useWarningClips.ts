import { useCallback, useEffect, useRef } from 'react';
import { WarningClips } from '@/lib/warningClips';

/** Records short videos of warnings while the exam page is open. Gives the function that keeps one. */
export function useWarningClips(on: boolean, sessionId: string | undefined, camera: MediaStream | null, screen: MediaStream | null) {
  const clips = useRef<WarningClips | null>(null);
  useEffect(() => {
    if (!on || !sessionId) return;
    const mine = new WarningClips(sessionId);
    clips.current = mine;
    return () => { clips.current = null; void mine.finish(); };
  }, [on, sessionId]);
  // After the effect above, so there is somebody to give the streams to.
  useEffect(() => { if (camera) { const c = clips.current; c?.source('camera', camera); return () => c?.source('camera', null); } }, [on, sessionId, camera]);
  useEffect(() => { if (screen) { const c = clips.current; c?.source('screen', screen); return () => c?.source('screen', null); } }, [on, sessionId, screen]);
  return useCallback((id: string, type: string) => clips.current?.keep(id, type), []);
}
