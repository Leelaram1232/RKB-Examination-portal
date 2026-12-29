import { useEffect, useRef, useState } from 'react';
import { CheckCircle, CircleDashed, AlertTriangle } from 'lucide-react';
import type { Observation } from '@/lib/proctorRules';
import type { ProctorDetector } from '@/lib/faceDetector';

type Line = { ok: boolean; text: string };
const lines = (o: Observation): Line[] => [
  o.light !== undefined && o.light < 45 ? { ok: false, text: 'It is too dark. Turn on a light.' } : { ok: true, text: 'The light is good' },
  o.faces === 0 ? { ok: false, text: 'Your face is not in the picture. Sit in front of the camera.' }
    : (o.yaw !== undefined && Math.abs(o.yaw - 0.5) > 0.22) ? { ok: false, text: 'Sit straight and look at the screen.' } : { ok: true, text: 'Your face can be seen' },
  o.faces > 1 || (o.persons ?? 0) > 1 ? { ok: false, text: 'Only you may be in the picture.' } : { ok: true, text: 'You are alone in the picture' },
];

/** Before the exam: the student sees what the camera check sees, and can put it right. It never stops anybody. */
export function CameraCheck() {
  const video = useRef<HTMLVideoElement>(null);
  const [seen, setSeen] = useState<Observation | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let stopped = false, stream: MediaStream | null = null, detector: ProctorDetector | null = null, timer: ReturnType<typeof setInterval> | undefined;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        if (video.current) video.current.srcObject = stream;
        const { createProctorDetector } = await import('@/lib/faceDetector');
        detector = await createProctorDetector();
        if (stopped) return detector.close();
        timer = setInterval(async () => {
          if (!video.current || !detector) return;
          const o = await detector.detect(video.current).catch(() => null);
          if (o && !stopped) setSeen((old) => ({ ...o, persons: o.persons ?? old?.persons }));
        }, 700);
      } catch (e) {
        console.warn('[proctor] no camera check before the exam:', e);
        if (!stopped) setFailed(true);
      }
    })();
    return () => { stopped = true; clearInterval(timer); detector?.close(); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);

  return (
    <section aria-labelledby="camera-check" className="mt-8">
      <h2 id="camera-check" className="font-semibold">Check your camera</h2>
      <div className="mt-3 flex flex-col gap-4 rounded-md border p-4 sm:flex-row">
        <video ref={video} autoPlay playsInline muted aria-label="Your camera" className="w-full shrink-0 rounded bg-black object-cover sm:w-48" style={{ aspectRatio: '4 / 3', transform: 'scaleX(-1)' }} />
        <ul className="space-y-2.5 text-sm" aria-live="polite">
          {failed ? <li>The check does not run on this computer. You can still start.</li> : !seen ? <li className="flex gap-2 text-muted-foreground"><CircleDashed className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />Getting the check ready. You can read on.</li>
            : lines(seen).map((l) => (
              <li key={l.text} className="flex gap-2">
                {l.ok ? <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-success" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />}<span className={l.ok ? '' : 'font-medium'}>{l.text}</span>
              </li>
            ))}
        </ul>
      </div>
    </section>
  );
}
