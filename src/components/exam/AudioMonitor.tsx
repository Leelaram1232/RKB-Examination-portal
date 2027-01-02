import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';
import { createRoomLevel, createSpeechRules } from '@/lib/speechRules';
import type { createSpeechDetector } from '@/lib/speechDetector';

interface AudioMonitorProps {
  onViolation: (type: string) => void;
  /** The exam is paused: nothing is listened to. */
  paused: boolean;
  /** The microphone, for the videos of warnings. */
  onStream?: (stream: MediaStream | null) => void;
}

const LOOK_MS = 500;
const SPEECH_FROM = 0.5;
/** Only when the sound model cannot run here: much louder than the room, and for longer. */
const LOUD_DB = -30;

/** Listens for talking, not for noise. */
export const AudioMonitor = ({ onViolation, paused, onStream }: AudioMonitorProps) => {
  const [microphone, setMicrophone] = useState<'starting' | 'on' | 'off'>('starting');
  const [talking, setTalking] = useState(false);
  const [round, setRound] = useState(0);
  const bar = useRef<HTMLDivElement>(null);
  const now = useRef({ onViolation, paused, onStream });
  now.current = { onViolation, paused, onStream };

  useEffect(() => {
    let stopped = false, stream: MediaStream | null = null, context: AudioContext | null = null, timer: ReturnType<typeof setInterval> | undefined;
    let model: Awaited<ReturnType<typeof createSpeechDetector>> | null = null;
    (async () => {
      try {
        // Without automatic volume: it would make a quiet room loud.
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false } });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        context = new AudioContext();
        const ears = context.createAnalyser();
        ears.fftSize = 32768;
        context.createMediaStreamSource(stream).connect(ears);
        stream.getAudioTracks()[0]?.addEventListener('ended', () => { if (!stopped) { setMicrophone('off'); now.current.onStream?.(null); } });
        setMicrophone('on');
        now.current.onStream?.(stream);

        import('@/lib/speechDetector').then((m) => m.createSpeechDetector())
          .then((m) => { if (stopped) m.close(); else model = m; })
          .catch((e) => console.warn('[proctor] speech is not recognised on this computer, only loud noise:', e));

        const room = createRoomLevel(), rules = createSpeechRules(), rate = context.sampleRate;
        const all = new Float32Array(ears.fftSize), second = Math.min(all.length, rate);
        timer = setInterval(() => {
          if (context?.state === 'suspended') void context.resume();
          if (now.current.paused) return;
          ears.getFloatTimeDomainData(all);
          const sound = all.subarray(all.length - second);
          let sum = 0;
          for (const v of sound) sum += v * v;
          const db = 10 * Math.log10(sum / sound.length + 1e-10);
          if (bar.current) bar.current.style.transform = `scaleX(${Math.min(1, Math.max(0, (db + 70) / 55))})`;
          const louder = room.louder(db);
          let speech = false;
          if (louder) {
            try { speech = model ? model.speech(sound, rate) >= SPEECH_FROM : db > LOUD_DB; } catch (e) { console.warn('[proctor] sound check failed:', e); }
          }
          setTalking(speech);
          if (rules.update(performance.now(), speech)) now.current.onViolation('Voice/Sound Detected');
        }, LOOK_MS);
      } catch (e) {
        console.error('Audio access denied:', e);
        if (!stopped) setMicrophone('off');
      }
    })();
    return () => {
      stopped = true;
      now.current.onStream?.(null);
      clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
      void context?.close().catch(() => {});
      model?.close();
    };
  }, [round]);

  if (microphone === 'off') {
    return (
      <div className="fixed bottom-4 left-4 z-50 rounded-md border border-warning bg-card p-3 text-sm">
        <p className="flex items-center gap-2 font-medium"><MicOff className="h-4 w-4 text-warning" />The microphone is off</p>
        <button type="button" className="mt-1 underline" onClick={() => { setMicrophone('starting'); setRound((n) => n + 1); }}>Try again</button>
      </div>
    );
  }
  return (
    <div className={`fixed bottom-4 left-4 z-50 flex items-center gap-2.5 rounded-lg bg-card p-3 text-xs shadow-lg ${talking ? 'ring-2 ring-warning' : 'ring-2 ring-border'}`}>
      <Mic className={`h-4 w-4 ${talking ? 'text-warning' : 'text-success'}`} />
      <div className="space-y-1">
        <p className="font-medium">{microphone === 'starting' ? 'Starting the microphone' : talking ? 'Talking heard' : 'Microphone on'}</p>
        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted"><div ref={bar} className={`h-full w-full origin-left transition-transform duration-300 ${talking ? 'bg-warning' : 'bg-success'}`} style={{ transform: 'scaleX(0)' }} /></div>
      </div>
    </div>
  );
};
