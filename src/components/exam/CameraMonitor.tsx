import { useState, useEffect, useRef, useCallback } from 'react';
import { Camera, AlertTriangle, Users } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { supabase } from '@/integrations/supabase/client';
import { sendProctoringEvent } from '@/lib/proctoring';
import { createProctorRules, normalizeSensitivity, type Category, type ProctorAction } from '@/lib/proctorRules';
import type { ProctorDetector } from '@/lib/faceDetector';

interface CameraMonitorProps {
  onViolation: (type: string) => void;
  /** Only used on 'strict' exams, after the cloud AI confirms a critical event */
  onAutoSubmit?: () => void;
  isEnabled: boolean;
  sessionId?: string;
  cameraStream?: MediaStream | null;
  /** exams.liberty_level: 'strict' | 'moderate' | 'relaxed' */
  sensitivity?: string | null;
}

const DETECT_INTERVAL_MS = 700;
const SECOND_OPINION_COOLDOWN_MS = 25_000;

export const CameraMonitor = ({ onViolation, onAutoSubmit, isEnabled, sessionId, cameraStream, sensitivity }: CameraMonitorProps) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [hasPermission, setHasPermission] = useState<boolean | null>(null);
  const level = normalizeSensitivity(sensitivity);
  const allowAutoSubmit = level === 'strict' && !!onAutoSubmit;
  // On-device detection status: loading -> ready | failed (failed = fall back to periodic cloud checks)
  const [localStatus, setLocalStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [calibrating, setCalibrating] = useState(true);
  const [nudge, setNudge] = useState<{ category: Category; message: string } | null>(null);
  const isWarning = !!nudge;
  const onViolationRef = useRef(onViolation);
  onViolationRef.current = onViolation;
  const onAutoSubmitRef = useRef(onAutoSubmit);
  onAutoSubmitRef.current = onAutoSubmit;
  const lastSecondOpinionRef = useRef(0);
  const [showWarningDialog, setShowWarningDialog] = useState(false);
  const [showMultiFaceWarning, setShowMultiFaceWarning] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(cameraStream || null);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const snapshotIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const heartbeatIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const faceCheckIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const reconnectAttemptRef = useRef(0);
  const lastAiActionRef = useRef<{ key: string; at: number } | null>(null);
  const [warningMessage, setWarningMessage] = useState<string>('Don\'t rotate your head. Focus on the exam.');

  // Request camera access with reconnection logic
  const requestCameraAccess = useCallback(async (retryCount = 0) => {
    const maxRetries = 5;
    
    try {
      setIsReconnecting(retryCount > 0);
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: 320, height: 240 }
      });
      setStream(mediaStream);
      if (videoRef.current) {
        videoRef.current.srcObject = mediaStream;
      }
      setHasPermission(true);
      setIsReconnecting(false);
      reconnectAttemptRef.current = 0;
    } catch (error) {
      console.error('Camera access denied:', error);
      
      if (retryCount < maxRetries) {
        // Exponential backoff
        const delay = Math.pow(2, retryCount) * 1000;
        console.log(`Retrying camera access in ${delay}ms...`);
        setTimeout(() => requestCameraAccess(retryCount + 1), delay);
      } else {
        setHasPermission(false);
        setIsReconnecting(false);
      }
    }
  }, []);

  // Capture and upload snapshot (to internal Supabase so admin live monitoring can see it)
  const captureSnapshot = useCallback(async () => {
    if (!videoRef.current || !sessionId || videoRef.current.readyState !== 4) return;

    try {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 240;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.drawImage(videoRef.current, 0, 0, 320, 240);
      
      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, 'image/jpeg', 0.7);
      });

      if (!blob) return;

      const timestamp = Date.now();
      const filePath = `${sessionId}/${timestamp}.jpg`;

      const { error: uploadError } = await supabase.storage
        .from('proctoring-snapshots')
        .upload(filePath, blob, {
          contentType: 'image/jpeg',
          upsert: false
        });

      if (uploadError) {
        console.error('Snapshot upload error:', uploadError);
        return;
      }

      // Update session with latest snapshot URL
      await sendProctoringEvent(sessionId, 'snapshot', { path: filePath });

      console.log('Snapshot captured and uploaded:', filePath);
    } catch (error) {
      console.error('Error capturing snapshot:', error);
    }
  }, [sessionId]);

  // Send heartbeat to track camera status
  const sendHeartbeat = useCallback(async () => {
    if (!sessionId) return;

    const isActive = stream && stream.active && stream.getVideoTracks().some(t => t.readyState === 'live');
    
    try {
      await sendProctoringEvent(sessionId, 'camera_heartbeat', { camera_status: isActive ? 'active' : 'disconnected' });
    } catch (error) {
      console.error('Heartbeat error:', error);
    }
  }, [sessionId, stream]);

  // Capture frame for AI-based face analysis
  const captureFrameForAnalysis = useCallback(async () => {
    if (!videoRef.current || !sessionId || videoRef.current.readyState !== 4) return;

    try {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 240;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.drawImage(videoRef.current, 0, 0, 320, 240);
      const imageData = canvas.toDataURL('image/jpeg', 0.8);

      const { data, error } = await supabase.functions.invoke<any>('analyze-faces', {
        body: { session_id: sessionId, image_data: imageData }
      });

      if (error) {
        console.error('Face analysis error:', error);
        return;
      }

      const analysis = data?.analysis;
      const violations: string[] = Array.isArray(data?.violations) ? data.violations : [];

      // Light policy tuning:
      // - slight head rotation => warning only (no violation count)
      // - significant head rotation OR looking away => violation
      // - multiple faces => critical + auto-submit
      // - suspicious objects containing phone/mobile => critical + auto-submit

      // Warning-only (no DB violation)
      if (analysis?.head_rotation === 'slight' || analysis?.looking_at_screen === false) {
        setWarningMessage('Please face the camera and focus on the exam.');
        setShowWarningDialog(true);
      }

      const isMultipleFaces = !!data?.multiple_faces || violations.includes('Multiple Faces Detected');
      const suspicious = Array.isArray(analysis?.suspicious_objects) ? analysis.suspicious_objects.join(', ').toLowerCase() : '';
      const hasPhone = suspicious.includes('phone') || suspicious.includes('mobile');
      const isSignificantRotation = analysis?.head_rotation === 'significant';

      // Rate-limit AI triggered actions to avoid spamming counts
      const now = Date.now();
      const actionKey = isMultipleFaces
        ? 'critical:multiple_faces'
        : hasPhone
          ? 'critical:phone'
          : isSignificantRotation
            ? 'violation:looking_away'
            : '';

      const recentlyTriggered =
        lastAiActionRef.current &&
        lastAiActionRef.current.key === actionKey &&
        now - lastAiActionRef.current.at < 25_000;

      if (actionKey && !recentlyTriggered) {
        lastAiActionRef.current = { key: actionKey, at: now };

        if (isMultipleFaces) {
          setShowMultiFaceWarning(true);
          onViolation('Multiple Faces Detected');
          if (allowAutoSubmit) setTimeout(() => onAutoSubmitRef.current?.(), 3000);
          else setTimeout(() => setShowMultiFaceWarning(false), 6000);
          return;
        }

        if (hasPhone) {
          setWarningMessage('Phone detected. This is a critical violation.');
          setShowWarningDialog(true);
          onViolation('Phone Detected');
          if (allowAutoSubmit) setTimeout(() => onAutoSubmitRef.current?.(), 3000);
          return;
        }

        if (isSignificantRotation) {
          onViolation('Looking Away Detected');
        }
      }
    } catch (error) {
      console.error('Error in face analysis:', error);
    }
  }, [sessionId, onViolation, allowAutoSubmit]);

  // Cloud AI second opinion for critical on-device events (multiple people / phone).
  // It never creates violations by itself here; it only confirms for strict-mode auto-submit.
  const requestSecondOpinion = useCallback(async (category: Category) => {
    const video = videoRef.current;
    if (!video || !sessionId || video.readyState < 2) return;
    const now = Date.now();
    if (now - lastSecondOpinionRef.current < SECOND_OPINION_COOLDOWN_MS) return;
    lastSecondOpinionRef.current = now;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 480;
      canvas.getContext('2d')?.drawImage(video, 0, 0, 640, 480);
      const { data, error } = await supabase.functions.invoke<{
        multiple_faces?: boolean;
        analysis?: { face_count?: number; suspicious_objects?: string[] };
      }>('analyze-faces', {
        body: { session_id: sessionId, image_data: canvas.toDataURL('image/jpeg', 0.8) },
      });
      if (error || !data) return; // cloud unavailable: on-device result stands, no auto-submit
      const objs = Array.isArray(data?.analysis?.suspicious_objects) ? data.analysis.suspicious_objects.join(' ').toLowerCase() : '';
      const confirmed =
        category === 'multiple_people'
          ? !!data.multiple_faces || (data.analysis?.face_count ?? 0) > 1
          : objs.includes('phone') || objs.includes('mobile');
      sendProctoringEvent(sessionId, 'warning', {
        type: 'AI Review',
        details: `${category === 'phone' ? 'Phone' : 'Multiple people'} ${confirmed ? 'confirmed' : 'not confirmed'} by cloud AI`,
      }).catch(() => {});
      if (confirmed && allowAutoSubmit) {
        if (category === 'multiple_people') setShowMultiFaceWarning(true);
        else {
          setWarningMessage('A phone was confirmed in the camera view. Your exam will be submitted.');
          setShowWarningDialog(true);
        }
        setTimeout(() => onAutoSubmitRef.current?.(), 3000);
      }
    } catch (e) {
      console.error('[proctor] second opinion failed:', e);
    }
  }, [sessionId, allowAutoSubmit]);

  // On-device detection loop: face presence, head direction, extra people, phones.
  useEffect(() => {
    if (!isEnabled || !hasPermission || !sessionId) return;
    let detector: ProctorDetector | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;
    const rules = createProctorRules(level);

    const handle = (a: ProctorAction) => {
      if (a.kind === 'clear') {
        setNudge((prev) => (prev?.category === a.category ? null : prev));
      } else if (a.kind === 'nudge') {
        setNudge({ category: a.category, message: a.message });
        sendProctoringEvent(sessionId, 'warning', { type: a.type, details: a.message }).catch(() => {});
      } else {
        setNudge(null);
        onViolationRef.current(a.type);
        if (a.category === 'multiple_people' || a.category === 'phone') requestSecondOpinion(a.category);
      }
    };

    (async () => {
      try {
        const { createProctorDetector } = await import('@/lib/faceDetector');
        detector = await createProctorDetector();
        if (cancelled) { detector.close(); return; }
        setLocalStatus('ready');
        timer = setInterval(() => {
          const video = videoRef.current;
          if (!video || !detector) return;
          try {
            const obs = detector.detect(video);
            if (!obs) return;
            rules.update(obs).forEach(handle);
            setCalibrating(!rules.isCalibrated());
          } catch (e) {
            console.error('[proctor] detect failed:', e);
          }
        }, DETECT_INTERVAL_MS);
      } catch (e) {
        console.error('[proctor] on-device detection unavailable, falling back to cloud checks:', e);
        if (!cancelled) {
          setLocalStatus('failed');
          sendProctoringEvent(sessionId, 'warning', { type: 'Monitor', details: 'On-device detection unavailable; using cloud checks' }).catch(() => {});
        }
      }
    })();

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      detector?.close();
    };
  }, [isEnabled, hasPermission, sessionId, level, requestSecondOpinion]);

  // Initialize camera on mount (use provided stream if available)
  useEffect(() => {
    if (isEnabled) {
      if (cameraStream) {
        setStream(cameraStream);
        if (videoRef.current) {
          videoRef.current.srcObject = cameraStream;
        }
        setHasPermission(true);
      } else {
        requestCameraAccess();
      }
    }

    return () => {
      // Cleanup stream on unmount (only if we created it)
      if (stream && !cameraStream) {
        stream.getTracks().forEach(track => track.stop());
      }
      if (snapshotIntervalRef.current) {
        clearInterval(snapshotIntervalRef.current);
      }
      if (heartbeatIntervalRef.current) {
        clearInterval(heartbeatIntervalRef.current);
      }
    };
  }, [isEnabled, cameraStream, requestCameraAccess]);

  // Start heartbeat interval
  useEffect(() => {
    if (hasPermission && sessionId) {
      // Send initial heartbeat
      sendHeartbeat();
      
      // Send heartbeat every 5 seconds
      heartbeatIntervalRef.current = setInterval(sendHeartbeat, 5000);

      return () => {
        if (heartbeatIntervalRef.current) {
          clearInterval(heartbeatIntervalRef.current);
        }
      };
    }
  }, [hasPermission, sessionId, sendHeartbeat]);

  // Monitor stream health and reconnect if needed
  useEffect(() => {
    if (!stream || !isEnabled) return;

    const checkStreamHealth = () => {
      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack && videoTrack.readyState === 'ended') {
        console.log('Camera stream ended, attempting reconnection...');
        requestCameraAccess(1);
      }
    };

    const interval = setInterval(checkStreamHealth, 3000);
    return () => clearInterval(interval);
  }, [stream, isEnabled, requestCameraAccess]);

  // Start snapshot interval when camera is ready
  useEffect(() => {
    if (hasPermission && sessionId) {
      // Capture initial snapshot after 2 seconds
      const initialTimeout = setTimeout(captureSnapshot, 2000);
      
      // Then capture every 10 seconds
      snapshotIntervalRef.current = setInterval(captureSnapshot, 10000);

      return () => {
        clearTimeout(initialTimeout);
        if (snapshotIntervalRef.current) {
          clearInterval(snapshotIntervalRef.current);
        }
      };
    }
  }, [hasPermission, sessionId, captureSnapshot]);

  // Periodic cloud face analysis — FALLBACK only, when on-device detection could not load
  useEffect(() => {
    if (hasPermission && sessionId && localStatus === 'failed') {
      // Initial check after 5 seconds
      const initialTimeout = setTimeout(captureFrameForAnalysis, 5000);
      
      // Then check every 30 seconds
      faceCheckIntervalRef.current = setInterval(captureFrameForAnalysis, 30000);

      return () => {
        clearTimeout(initialTimeout);
        if (faceCheckIntervalRef.current) {
          clearInterval(faceCheckIntervalRef.current);
        }
      };
    }
  }, [hasPermission, sessionId, localStatus, captureFrameForAnalysis]);


  if (!isEnabled) {
    return null;
  }

  if (hasPermission === false) {
    return (
      <div className="fixed bottom-4 right-4 z-50">
        <div className="bg-amber-100 dark:bg-amber-900/30 border border-amber-300 dark:border-amber-700 rounded-lg p-3 text-sm">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-amber-600" />
            <span className="text-amber-800 dark:text-amber-200">Camera access denied</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* Camera Preview */}
      <div className={`fixed bottom-4 right-4 z-50 rounded-lg overflow-hidden shadow-lg transition-all ${
        isWarning ? 'ring-4 ring-red-500 animate-pulse' : 'ring-2 ring-border'
      }`}>
        <div className="relative">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-40 h-30 object-cover bg-black"
            style={{ transform: 'scaleX(-1)' }}
          />
          {hasPermission === null && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/50">
              <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-white" />
            </div>
          )}
          {isReconnecting && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/50">
              <div className="text-white text-xs">Reconnecting...</div>
            </div>
          )}
          {isWarning && (
            <div className="absolute inset-0 bg-red-500/30 flex items-center justify-center">
              <AlertTriangle className="w-8 h-8 text-white animate-bounce" />
            </div>
          )}
          <div className="absolute top-1 left-1 bg-black/50 rounded px-1.5 py-0.5 text-[10px] text-white flex items-center gap-1">
            <div className={`w-1.5 h-1.5 rounded-full ${hasPermission ? 'bg-green-500' : 'bg-red-500'}`} />
            LIVE
          </div>
          {localStatus === 'ready' && calibrating && (
            <div className="absolute bottom-0 inset-x-0 bg-black/60 text-[10px] text-white text-center py-0.5">
              Calibrating – look at the screen
            </div>
          )}
        </div>
      </div>

      {/* Automatic on-screen warning (not counted). Escalates to a counted violation if ignored. */}
      {nudge && (
        <div
          role="alert"
          aria-live="assertive"
          className="fixed top-20 left-1/2 -translate-x-1/2 z-[60] max-w-md w-[calc(100%-2rem)] rounded-lg border-2 border-amber-500 bg-amber-50 text-amber-900 shadow-lg px-4 py-3 flex items-start gap-3"
        >
          <AlertTriangle className="w-5 h-5 mt-0.5 shrink-0 text-amber-600" />
          <div className="text-sm">
            <p className="font-semibold">{nudge.message}</p>
            <p className="text-xs mt-0.5">If this continues it will be recorded as a violation.</p>
          </div>
        </div>
      )}

      {/* Warning Dialog - White with red border */}
      <AlertDialog open={showWarningDialog} onOpenChange={setShowWarningDialog}>
        <AlertDialogContent className="border-2 border-red-500 bg-white">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-red-600">
              <AlertTriangle className="w-6 h-6" />
              Warning!
            </AlertDialogTitle>
            <AlertDialogDescription className="text-lg font-medium text-black">
              {warningMessage}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction onClick={() => setShowWarningDialog(false)}>
              I Understand
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Multi-Face Detection Warning - Critical */}
      <AlertDialog open={showMultiFaceWarning}>
        <AlertDialogContent className="border-4 border-red-600 bg-red-50">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-red-700 text-xl">
              <Users className="w-8 h-8" />
              CRITICAL VIOLATION
            </AlertDialogTitle>
            <AlertDialogDescription className="text-lg font-bold text-red-600">
              Multiple faces detected in the camera frame.
              <br />
              <span className="text-base font-normal mt-2 block">
                {allowAutoSubmit
                  ? 'Your exam will be auto-submitted due to this violation.'
                  : 'This has been recorded as a violation. Only you may be in the camera view.'}
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};
