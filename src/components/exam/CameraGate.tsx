import { useState, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';

interface CameraGateProps {
  onCameraReady: (stream: MediaStream) => void;
  onCameraDenied: () => void;
  isRequired?: boolean;
}

export const CameraGate = ({ onCameraReady, onCameraDenied, isRequired = true }: CameraGateProps) => {
  const [attempts, setAttempts] = useState(0);
  const [isRequesting, setIsRequesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const maxAttempts = 5;

  const requestCamera = useCallback(async () => {
    setIsRequesting(true);
    setError(null);

    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { 
          facingMode: 'user', 
          width: { ideal: 640 }, 
          height: { ideal: 480 } 
        }
      });
      
      setStream(mediaStream);
      
      onCameraReady(mediaStream);
    } catch (err: any) {
      console.error('Camera access error:', err);
      setAttempts(prev => prev + 1);
      
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        setError('The camera is not allowed yet.');
      } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        setError('No camera was found. Connect one and try again.');
      } else if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
        setError('Another program is using the camera. Close it and try again.');
      } else {
        setError('The camera could not be started. Try again.');
      }

      if (attempts + 1 >= maxAttempts) {
        onCameraDenied();
      }
    } finally {
      setIsRequesting(false);
    }
  }, [attempts, onCameraReady, onCameraDenied]);

  // Auto-request camera on mount
  useEffect(() => {
    if (isRequired && !stream) {
      requestCamera();
    }
  }, [isRequired]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (stream) {
        stream.getTracks().forEach(track => track.stop());
      }
    };
  }, [stream]);

  if (!isRequired) {
    return null;
  }

  // If camera is ready, don't show gate
  if (stream) {
    return null;
  }

  return (
    <div className="fixed inset-0 bg-background/95 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="camera-title" className="w-full max-w-md space-y-5 rounded-md border bg-card p-6 sm:p-8">
        <div>
          <h2 id="camera-title" className="text-xl font-semibold">Turn on your camera</h2>
          <p className="mt-2 text-muted-foreground">This exam is watched by camera. Choose Allow when the browser asks.</p>
        </div>
        {error && <p className="text-sm font-medium text-destructive" role="alert">{error}</p>}
        {attempts >= maxAttempts ? (
          <Button size="lg" className="w-full" onClick={() => window.location.reload()}>Reload this page</Button>
        ) : (
          <Button size="lg" className="w-full" onClick={requestCamera} disabled={isRequesting}>
            {isRequesting ? 'Waiting for the camera...' : attempts > 0 ? 'Try again' : 'Turn on camera'}
          </Button>
        )}
        <p className="text-sm text-muted-foreground">
          The browser does not ask? Click the icon at the left end of the address bar, allow the camera and reload this page.
        </p>
      </section>
    </div>
  );
};
