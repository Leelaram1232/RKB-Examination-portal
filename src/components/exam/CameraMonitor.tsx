import { useState, useEffect, useRef, useCallback, type MutableRefObject } from 'react';
import { Camera, AlertTriangle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { grab, type Frames } from '@/lib/proctoring';
import { createProctorRules, normalizeSensitivity, type Category, type ProctorAction } from '@/lib/proctorRules';
import type { ProctorDetector } from '@/lib/faceDetector';
import { useLiveVideo } from '@/hooks/useLiveVideo';

export interface CameraEvent { type: string; message: string; picture: string | null; id: string }

interface CameraMonitorProps {
  examId: string;
  sessionId: string;
  /** exams.liberty_level: 'strict' | 'moderate' | 'relaxed' */
  sensitivity?: string | null;
  /** Off: the student sees nothing, the teacher gets a note with a picture. */
  autoWarnings: boolean;
  /** The exam is paused: the camera stays on, nothing is reported. */
  paused: boolean;
  /** A teacher is watching live. */
  watched: boolean;
  frames: MutableRefObject<Frames>;
  /** Counts as a warning. */
  onViolation: (event: CameraEvent) => void;
  /** Has to be accepted by the student, does not count. */
  onAccept: (event: CameraEvent) => void;
  /** Only for the record. */
  onNote: (event: CameraEvent) => void;
}

const DETECT_INTERVAL_MS = 700;
const CLOUD_INTERVAL_MS = 30_000;
const CLOUD_AGAIN_MS = 12_000; // a second picture before a phone or another person is counted
const SECOND_OPINION_COOLDOWN_MS = 25_000;
const CRITICAL: Partial<Record<Category, string>> = { multiple_people: 'Multiple People Detected', phone: 'Phone Detected' };

interface CloudReply { multiple_faces?: boolean; face_not_visible?: boolean; analysis?: { looking_at_screen?: boolean; head_rotation?: string; suspicious_objects?: string[] } }

export const CameraMonitor = ({ examId, sessionId, sensitivity, autoWarnings, paused, watched, frames, onViolation, onAccept, onNote }: CameraMonitorProps) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [hasPermission, setHasPermission] = useState<boolean | null>(null);
  const [isReconnecting, setIsReconnecting] = useState(false);
  // On this computer: loading -> ready | failed (failed = a cloud check every half minute)
  const [localStatus, setLocalStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [calibrating, setCalibrating] = useState(true);
  const [nudge, setNudge] = useState<{ category: Category; message: string } | null>(null);
  const level = normalizeSensitivity(sensitivity);
  const lastSecondOpinion = useRef(0);
  const now = useRef({ autoWarnings, paused, onViolation, onAccept, onNote });
  now.current = { autoWarnings, paused, onViolation, onAccept, onNote };

  useLiveVideo(watched, examId, sessionId, stream);

  const alive = useRef(true);
  const openCamera = useCallback(async (retry = 0) => {
    setIsReconnecting(retry > 0);
    try {
      const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } });
      if (!alive.current) return media.getTracks().forEach((t) => t.stop());
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = media;
      setStream(media);
      if (videoRef.current) videoRef.current.srcObject = media;
      setHasPermission(true);
      setIsReconnecting(false);
      // Unplugged, or taken by another program
      media.getVideoTracks()[0]?.addEventListener('ended', () => { if (alive.current) openCamera(1); });
    } catch (error) {
      console.error('Camera access denied:', error);
      if (!alive.current) return;
      if (retry < 5) setTimeout(() => { if (alive.current) openCamera(retry + 1); }, 2 ** retry * 1000);
      else { setHasPermission(false); setIsReconnecting(false); }
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    openCamera();
    const shared = frames.current;
    shared.camera = (large) => grab(videoRef.current, large ? 640 : 320, large ? 0.7 : 0.6);
    shared.cameraOk = () => !!streamRef.current?.getVideoTracks().some((t) => t.readyState === 'live');
    return () => {
      alive.current = false;
      delete shared.camera;
      shared.cameraOk = () => false;
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [openCamera, frames]);

  const askCloud = useCallback(async (picture: string, about: object = {}) => {
    const { data, error } = await supabase.functions.invoke<CloudReply>('analyze-faces', { body: { session_id: sessionId, image_data: picture, ...about } });
    if (error) throw error;
    return data;
  }, [sessionId]);

  const handle = useCallback((action: ProctorAction) => {
    if (action.kind === 'clear') return setNudge((prev) => (prev?.category === action.category ? null : prev));
    const { autoWarnings, paused, onViolation, onAccept, onNote } = now.current;
    if (paused) return;
    const event: CameraEvent = { type: action.type, message: action.message, picture: null, id: crypto.randomUUID() };
    if (action.kind === 'nudge') {
      if (autoWarnings) setNudge({ category: action.category, message: action.message });
      else event.picture = frames.current.camera?.(true) ?? null;
      return onNote(event);
    }
    event.picture = frames.current.camera?.(true) ?? null;
    if (!autoWarnings) onNote(event);
    else {
      setNudge(null);
      if (action.kind === 'accept') return onAccept(event);
      onViolation(event);
    }
    // A phone or a second person: another AI looks at the same picture, and the teacher sees what it said.
    if (CRITICAL[action.category] && event.picture && Date.now() - lastSecondOpinion.current > SECOND_OPINION_COOLDOWN_MS) {
      lastSecondOpinion.current = Date.now();
      const picture = event.picture;
      // Its answer is written next to the warning, which has to be stored first.
      setTimeout(() => askCloud(picture, { record_id: event.id, expect: action.category }).catch((e) => console.warn("[proctor] no second opinion:", e)), 8000);
    }
  }, [frames, askCloud]);

  // On this computer: is the face there, where does it look, other people, phones
  useEffect(() => {
    if (!hasPermission) return;
    let detector: ProctorDetector | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;
    const rules = createProctorRules(level);
    (async () => {
      try {
        const { createProctorDetector } = await import('@/lib/faceDetector');
        detector = await createProctorDetector();
        if (cancelled) return detector.close();
        setLocalStatus('ready');
        timer = setInterval(async () => {
          if (!videoRef.current || !detector || now.current.paused) return;
          try {
            const seen = await detector.detect(videoRef.current);
            if (!seen || cancelled || now.current.paused) return;
            rules.update(seen).forEach(handle);
            setCalibrating(!rules.isCalibrated());
          } catch (e) {
            console.error('[proctor] detect failed:', e);
          }
        }, DETECT_INTERVAL_MS);
      } catch (e) {
        console.error('[proctor] cannot run on this computer, using cloud checks:', e);
        if (cancelled) return;
        setLocalStatus('failed');
        now.current.onNote({ type: 'Monitor', message: 'The camera check does not run on this computer. A cloud check runs every half minute.', picture: null, id: crypto.randomUUID() });
      }
    })();
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      detector?.close();
    };
  }, [hasPermission, level, handle]);

  // Only when the check above does not run on this computer
  useEffect(() => {
    if (!hasPermission || localStatus !== 'failed') return;
    const last: Partial<Record<Category, boolean>> = {};
    let stopped = false;
    const look = async () => {
      const picture = frames.current.camera?.(true);
      if (!picture || now.current.paused) return;
      try {
        const read = (reply: CloudReply | null): Partial<Record<Category, boolean>> => ({
          multiple_people: !!reply?.multiple_faces, phone: /phone|mobile/.test((reply?.analysis?.suspicious_objects ?? []).join(' ').toLowerCase()), no_face: !!reply?.face_not_visible,
          looking_away: reply?.analysis?.head_rotation === 'significant' && reply?.analysis?.looking_at_screen === false,
        });
        const seen = read(await askCloud(picture));
        const doubt = (Object.keys(CRITICAL) as Category[]).filter((c) => seen[c] && !last[c]);
        if (doubt.length) {
          await new Promise((r) => setTimeout(r, CLOUD_AGAIN_MS));
          const again = frames.current.camera?.(true);
          if (!again || stopped) return;
          const second = read(await askCloud(again));
          for (const c of doubt) seen[c] = !!second[c];
        }
        if (stopped || now.current.paused) return;
        for (const category of Object.keys(seen) as Category[]) {
          if (seen[category] && !last[category]) {
            if (CRITICAL[category]) handle({ kind: 'violation', category, type: CRITICAL[category]!, message: '' });
            else handle({ kind: 'nudge', category, type: category === 'no_face' ? 'Face Not Visible' : 'Looking Away Detected', message: category === 'no_face' ? "We can't see your face. Please sit in front of the camera." : 'Please look at your screen.' });
          } else if (!seen[category] && last[category]) handle({ kind: 'clear', category, type: '', message: '' });
          last[category] = seen[category];
        }
      } catch (e) {
        console.error('[proctor] cloud check failed:', e);
      }
    };
    const first = setTimeout(look, 5000);
    const timer = setInterval(look, CLOUD_INTERVAL_MS);
    return () => { stopped = true; clearTimeout(first); clearInterval(timer); };
  }, [hasPermission, localStatus, askCloud, handle, frames]);

  if (hasPermission === false) {
    return (
      <div className="fixed bottom-4 right-4 z-50 rounded-md border border-warning bg-card p-3 text-sm">
        <p className="flex items-center gap-2 font-medium"><Camera className="h-4 w-4 text-warning" />The camera is off</p>
        <button type="button" className="mt-1 underline" onClick={() => { setHasPermission(null); openCamera(); }}>Try again</button>
      </div>
    );
  }

  return (
    <>
      <div className={`fixed bottom-4 right-4 z-50 overflow-hidden rounded-lg shadow-lg ${nudge ? 'ring-4 ring-destructive' : 'ring-2 ring-border'}`}>
        <video ref={videoRef} autoPlay playsInline muted aria-label="Your camera" className="block w-40 bg-black object-cover" style={{ aspectRatio: '4 / 3', transform: 'scaleX(-1)' }} />
        {(hasPermission === null || isReconnecting) && (
          <p className="absolute inset-0 flex items-center justify-center bg-black/50 text-xs text-white">{isReconnecting ? 'Connecting again' : 'Starting the camera'}</p>
        )}
        <p className="absolute left-1 top-1 flex items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white">
          <span className={`h-1.5 w-1.5 rounded-full ${hasPermission ? 'bg-success' : 'bg-destructive'}`} />{watched ? 'Teacher is watching' : 'Camera on'}
        </p>
        {localStatus === 'ready' && calibrating && <p className="absolute inset-x-0 bottom-0 bg-black/60 py-0.5 text-center text-[10px] text-white">Look at the screen</p>}
      </div>

      {nudge && !paused && (
        <div role="alert" aria-live="assertive" className="fixed left-1/2 top-20 z-[60] flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-start gap-3 rounded-lg border-2 border-warning bg-card px-4 py-3 shadow-lg">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
          <div className="text-sm">
            <p className="font-semibold">{nudge.message}</p>
            <p className="mt-0.5 text-xs">This is only a reminder. If it goes on, it becomes a warning.</p>
          </div>
        </div>
      )}
    </>
  );
};
