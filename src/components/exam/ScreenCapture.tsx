import { useEffect, useRef, useCallback, useState } from 'react';
import { Monitor } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { sendProctoringEvent } from '@/lib/proctoring';

interface ScreenCaptureProps {
  isEnabled: boolean;
  sessionId?: string;
  captureInterval?: number; // in milliseconds
  /** Called when the student stops sharing their screen mid-exam. */
  onViolation?: (type: string) => void;
  /** True while the browser's share-picker is open (focus loss there is not a violation). */
  onPickerOpenChange?: (open: boolean) => void;
}

/**
 * Real screen capture via getDisplayMedia (previously this drew placeholder text
 * on a blank canvas). The student must share their ENTIRE screen; the exam is
 * covered by a blocking prompt until they do. Frames are uploaded to the private
 * proctoring-snapshots bucket under screen/<session_id>/.
 */
export const ScreenCapture = ({
  isEnabled,
  sessionId,
  captureInterval = 30000,
  onViolation,
  onPickerOpenChange,
}: ScreenCaptureProps) => {
  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isSharing, setIsSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const supported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia;

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setIsSharing(false);
  }, []);

  const startSharing = useCallback(async () => {
    setError(null);
    onPickerOpenChange?.(true);
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: 'monitor', frameRate: 1 } as MediaTrackConstraints,
        audio: false,
      });
      const track = stream.getVideoTracks()[0];
      const surface = (track?.getSettings() as MediaTrackSettings & { displaySurface?: string })?.displaySurface;
      // Browsers that report the surface must be sharing the whole screen
      if (surface && surface !== 'monitor') {
        stream.getTracks().forEach((t) => t.stop());
        setError('Please choose "Entire screen", not a window or tab.');
        return;
      }

      track.addEventListener('ended', () => {
        stopStream();
        onViolation?.('Screen sharing stopped');
      });

      if (!videoRef.current) {
        videoRef.current = document.createElement('video');
        videoRef.current.muted = true;
        videoRef.current.playsInline = true;
      }
      videoRef.current.srcObject = stream;
      await videoRef.current.play().catch(() => undefined);

      streamRef.current = stream;
      setIsSharing(true);
    } catch (e) {
      setError('Screen sharing is required for this exam. Click the button and choose "Entire screen".');
      console.warn('[ScreenCapture] getDisplayMedia failed:', e);
    } finally {
      // Small delay so the focus change caused by the picker closing is ignored too
      setTimeout(() => onPickerOpenChange?.(false), 1500);
    }
  }, [onPickerOpenChange, onViolation, stopStream]);

  const captureScreen = useCallback(async () => {
    const video = videoRef.current;
    if (!sessionId || !streamRef.current || !video || !video.videoWidth) return;

    try {
      if (!canvasRef.current) canvasRef.current = document.createElement('canvas');
      const canvas = canvasRef.current;
      const scale = Math.min(1, 1280 / video.videoWidth);
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.6));
      if (!blob) return;

      const filePath = `screen/${sessionId}/${Date.now()}.jpg`;
      const { error: uploadError } = await supabase.storage
        .from('proctoring-snapshots')
        .upload(filePath, blob, { contentType: 'image/jpeg', upsert: false });

      if (uploadError) {
        console.error('Screen capture upload error:', uploadError);
        return;
      }

      await sendProctoringEvent(sessionId, 'screen', { path: filePath });
    } catch (e) {
      console.error('Error capturing screen:', e);
    }
  }, [sessionId]);

  useEffect(() => {
    if (!isEnabled || !sessionId || !isSharing) return;
    const initial = setTimeout(captureScreen, 3000);
    const interval = setInterval(captureScreen, captureInterval);
    return () => {
      clearTimeout(initial);
      clearInterval(interval);
    };
  }, [isEnabled, sessionId, isSharing, captureInterval, captureScreen]);

  // Stop sharing when the exam page unmounts
  useEffect(() => () => stopStream(), [stopStream]);

  if (!isEnabled || isSharing) return null;

  return (
    <div className="fixed inset-0 z-[60] bg-background/95 flex items-center justify-center p-4">
      <div className="max-w-md w-full rounded-lg border bg-card p-6 text-center space-y-4 shadow-lg">
        <Monitor className="w-12 h-12 mx-auto text-primary" />
        <h2 className="text-xl font-semibold">Share your screen to continue</h2>
        <p className="text-sm text-muted-foreground">
          This exam records your screen. Click the button below and select <strong>Entire screen</strong>.
          Stopping screen sharing during the exam counts as a violation.
        </p>
        {!supported && (
          <p className="text-sm text-destructive">
            Your browser does not support screen sharing. Please use the latest Chrome or Edge on a computer.
          </p>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button onClick={startSharing} disabled={!supported} className="w-full">
          Share entire screen
        </Button>
      </div>
    </div>
  );
};
