import { useEffect, useRef, useCallback, useState, type MutableRefObject } from 'react';
import { Monitor } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { grab, type Frames } from '@/lib/proctoring';

interface ScreenCaptureProps {
  isEnabled: boolean;
  frames: MutableRefObject<Frames>;
  /** The shared screen, for the live video. */
  onStream?: (stream: MediaStream | null) => void;
  /** Called when the student stops sharing their screen mid-exam. */
  onViolation?: (type: string) => void;
  /** True while the browser's share-picker is open (focus loss there is not a violation). */
  onPickerOpenChange?: (open: boolean) => void;
}

/**
 * Real screen capture via getDisplayMedia (previously this drew placeholder text
 * on a blank canvas). The student must share their ENTIRE screen; the exam is
 * covered by a blocking prompt until they do. The page sends a picture every minute.
 */
export const ScreenCapture = ({
  isEnabled,
  frames,
  onStream,
  onViolation,
  onPickerOpenChange,
}: ScreenCaptureProps) => {
  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [isSharing, setIsSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const supported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia;

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setIsSharing(false);
    onStream?.(null);
  }, [onStream]);

  const startSharing = useCallback(async () => {
    setError(null);
    onPickerOpenChange?.(true);
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        // Not larger than needed: the screen is also recorded and sent live.
        video: { displaySurface: 'monitor', frameRate: 5, width: { max: 1920 }, height: { max: 1920 } } as MediaTrackConstraints,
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
      onStream?.(stream);
    } catch (e) {
      setError('Screen sharing is required for this exam. Click the button and choose "Entire screen".');
      console.warn('[ScreenCapture] getDisplayMedia failed:', e);
    } finally {
      // Small delay so the focus change caused by the picker closing is ignored too
      setTimeout(() => onPickerOpenChange?.(false), 1500);
    }
  }, [onPickerOpenChange, onStream, onViolation, stopStream]);

  useEffect(() => {
    const shared = frames.current;
    shared.screen = () => (streamRef.current ? grab(videoRef.current, 1280, 0.5) : null);
    return () => { delete shared.screen; };
  }, [frames]);

  // Stop sharing when the exam page unmounts
  useEffect(() => () => stopStream(), [stopStream]);

  if (!isEnabled || isSharing) return null;

  return (
    <div className="fixed inset-0 z-[60] bg-background/95 flex items-center justify-center p-4">
      <div className="max-w-md w-full rounded-lg border bg-card p-6 text-center space-y-4 shadow-lg">
        <Monitor className="w-12 h-12 mx-auto text-primary" />
        <h2 className="text-xl font-semibold">Share your screen to continue</h2>
        <p className="text-sm text-muted-foreground">
          Your teacher can see your whole screen during this exam, live and as photos. Close everything private first. Click the button below and select <strong>Entire screen</strong>.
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
