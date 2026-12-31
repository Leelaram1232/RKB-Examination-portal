import { useState, useEffect, useRef, useCallback, type MutableRefObject } from 'react';
import { Camera } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { grab, type Frames } from '@/lib/proctoring';
import { createProctorRules, normalizeSensitivity, type Category, type LiveState, type ProctorAction } from '@/lib/proctorRules';
import type { ProctorDetector } from '@/lib/faceDetector';
import { createCloudLooks } from '@/lib/cloudLooks';
import { WatchNotice, type Notice } from './WatchNotice';
import { isPhone } from '../../../supabase/functions/_shared/phone';

export interface CameraEvent { type: string; message: string; picture: string | null; id: string; cloud?: boolean }

interface CameraMonitorProps {
  sessionId: string;
  /** exams.liberty_level: 'strict' | 'moderate' | 'relaxed' */
  sensitivity?: string | null;
  /** Off: the student sees nothing, the teacher gets a note with a picture. */
  autoWarnings: boolean;
  /** The exam is paused: the camera stays on, nothing is reported. */
  paused: boolean;
  /** A teacher is watching live. */
  watched: boolean;
  /** The camera, for the live video. */
  onStream: (stream: MediaStream | null) => void;
  frames: MutableRefObject<Frames>;
  /** A warning is open: no reminder over it. */
  quiet: boolean;
  /** What the check sees now, whenever that changes. */
  onLive: (live: LiveState) => void;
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
const SOLVED_MS = 1800, SAME_MS = 30_000;
const SECOND_OPINION_COOLDOWN_MS = 25_000;
const CRITICAL: Partial<Record<Category, string>> = { multiple_people: 'Multiple People Detected', phone: 'Phone Detected' };

interface CloudReply { multiple_faces?: boolean; face_not_visible?: boolean; analysis?: { looking_at_screen?: boolean; head_rotation?: string; confidence?: number; suspicious_objects?: string[] } }

export const CameraMonitor = ({ sessionId, sensitivity, autoWarnings, paused, watched, onStream, frames, quiet, onLive, onViolation, onAccept, onNote }: CameraMonitorProps) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [hasPermission, setHasPermission] = useState<boolean | null>(null);
  const [isReconnecting, setIsReconnecting] = useState(false);
  // On this computer: loading -> ready | failed (failed = a cloud check every half minute)
  const [localStatus, setLocalStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [calibrating, setCalibrating] = useState(true);
  const [nudge, setNudge] = useState<Notice | null>(null);
  const [solved, setSolved] = useState(false); // it is over: said for a moment, then the reminder goes
  const [live, setLive] = useState<LiveState | null>(null);
  const open = useRef<Category | null>(null);
  const level = normalizeSensitivity(sensitivity);
  const solvedNow = useRef(solved);
  solvedNow.current = solved;
  const counted = useRef<Partial<Record<Category, number>>>({});
  const lastSecondOpinion = useRef(0);
  const now = useRef({ autoWarnings, paused, onLive, onViolation, onAccept, onNote });
  now.current = { autoWarnings, paused, onLive, onViolation, onAccept, onNote };

  const tellStream = useRef(onStream);
  tellStream.current = onStream;
  useEffect(() => {
    tellStream.current(stream);
    return () => tellStream.current(null);
  }, [stream]);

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
    shared.camera = (large) => grab(videoRef.current, 640, large ? 0.7 : 0.5);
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
    const show = (notice: Notice | null) => { open.current = notice?.category ?? null; setSolved(false); setNudge(notice); };
    if (action.kind === 'clear') {
      if (open.current !== action.category) return;
      setSolved(true);
      setTimeout(() => { if (open.current === action.category && solvedNow.current) show(null); }, SOLVED_MS);
      return;
    }
    const { autoWarnings, paused, onViolation, onAccept, onNote } = now.current;
    if (paused) return;
    const event: CameraEvent = { type: action.type, message: action.message, picture: null, id: crypto.randomUUID(), cloud: action.cloud };
    if (action.kind === 'nudge') {
      if (autoWarnings) show({ category: action.category, message: action.message, where: action.where });
      else event.picture = frames.current.camera?.(true) ?? null;
      return onNote(event);
    }
    // The same phone, seen by this computer and by the AI, is one warning.
    if (action.kind === 'violation' && CRITICAL[action.category]) {
      if (Date.now() - (counted.current[action.category] ?? 0) < SAME_MS) return;
      counted.current[action.category] = Date.now();
    }
    event.picture = frames.current.camera?.(true) ?? null;
    if (!autoWarnings) onNote(event);
    else {
      show(null);
      if (action.kind === 'accept') return onAccept(event);
      onViolation(event);
    }
    // A phone or a second person: another AI looks at the same picture, and the teacher sees what it said.
    if (CRITICAL[action.category] && event.picture && Date.now() - lastSecondOpinion.current > SECOND_OPINION_COOLDOWN_MS) {
      lastSecondOpinion.current = Date.now();
      const picture = event.picture;
      // Its answer is written next to the warning, which has to be stored first.
      setTimeout(() => askCloud(picture, { record_id: event.id, expect: action.category }).catch((e) => console.warn("[proctor] no second opinion:", e)), 10_000);
    }
  }, [frames, askCloud]);

  // On this computer: is the face there, where does it look, other people, phones
  useEffect(() => {
    if (!hasPermission) return;
    let detector: ProctorDetector | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;
    const rules = createProctorRules(level);
    const mayAsk = createCloudLooks(performance.now(), Math.random());
    let told = '', cloudPhone = false, asking = false;
    /** A phone of which only a corner shows is not known to the check on this computer. Two pictures have to say so. */
    const askAboutPhone = async () => {
      asking = true;
      let reminded = false; // taken away again on every way out, except when a warning took its place
      try {
        const phoneIn = async () => {
          const picture = frames.current.camera?.(true);
          const reply = picture ? await askCloud(picture) : null;
          return (reply?.analysis?.confidence ?? 0) >= 0.6 && isPhone(reply?.analysis?.suspicious_objects);
        };
        const seen = await phoneIn();
        if (cancelled || now.current.paused) return;
        if (!seen) { cloudPhone = false; return; }
        reminded = !cloudPhone;
        if (reminded) handle({ kind: 'nudge', category: 'phone', type: 'Phone Detected', message: 'It looks like a phone is near you. Put it away now.' });
        await new Promise((r) => setTimeout(r, CLOUD_AGAIN_MS));
        const again = !cancelled && !now.current.paused && (await phoneIn());
        if (cancelled || now.current.paused) return;
        if (again && !cloudPhone) handle({ kind: 'violation', category: 'phone', type: 'Phone Detected', message: 'A phone was seen by your camera.', cloud: true });
        if (again) reminded = false;
        cloudPhone = again;
      } catch (e) {
        console.warn('[proctor] the AI could not look:', e);
      } finally {
        if (reminded && !cancelled) handle({ kind: 'clear', category: 'phone', type: 'Phone Detected', message: '' });
        asking = false;
      }
    };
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
            const actions = rules.update(seen);
            // First what is seen now, so a warning that opens knows it.
            const state = rules.live(), text = JSON.stringify([state.now, state.where]);
            if (Object.keys(state.near).length || text !== told) setLive(state);
            if (text !== told) { told = text; now.current.onLive(state); }
            actions.forEach(handle);
            setCalibrating(!rules.isCalibrated());
            if (!asking && !state.now.includes('phone') && mayAsk(seen.t, !!seen.hint)) askAboutPhone();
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
  }, [hasPermission, level, handle, askCloud, frames]);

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
          multiple_people: !!reply?.multiple_faces, phone: isPhone(reply?.analysis?.suspicious_objects), no_face: !!reply?.face_not_visible,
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
      <div className={`fixed bottom-4 right-4 z-50 overflow-hidden rounded-lg shadow-lg ${nudge && !solved ? 'ring-4 ring-destructive' : 'ring-2 ring-border'}`}>
        <video ref={videoRef} autoPlay playsInline muted aria-label="Your camera" className="block w-40 bg-black object-cover" style={{ aspectRatio: '4 / 3', transform: 'scaleX(-1)' }} />
        {(hasPermission === null || isReconnecting) && (
          <p className="absolute inset-0 flex items-center justify-center bg-black/50 text-xs text-white">{isReconnecting ? 'Connecting again' : 'Starting the camera'}</p>
        )}
        <p className="absolute left-1 top-1 flex items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white">
          <span className={`h-1.5 w-1.5 rounded-full ${hasPermission ? 'bg-success' : 'bg-destructive'}`} />{watched ? 'Teacher is watching' : 'Camera on'}
        </p>
        {localStatus === 'ready' && calibrating && <p className="absolute inset-x-0 bottom-0 bg-black/60 py-0.5 text-center text-[10px] text-white">Look at the screen</p>}
      </div>

      {nudge && !paused && !quiet && <WatchNotice key={nudge.category} notice={nudge} where={nudge.category === 'looking_down_often' ? 'down' : live?.where} near={live?.near[nudge.category]} solved={solved} />}
    </>
  );
};
