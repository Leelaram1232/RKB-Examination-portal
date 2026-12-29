import type { Observation } from './proctorRules';

/** On-device camera check. No video leaves the computer for this. Beside the page when the browser can, see detectorCore.ts. */
export interface ProctorDetector {
  /** Null while there is no picture, or while the picture before is still being looked at. */
  detect(video: HTMLVideoElement): Promise<Observation | null>;
  close(): void;
}

const START_MS = 60_000;
const hasPicture = (video: HTMLVideoElement) => video.readyState >= 2 && !!video.videoWidth;

async function inWorker(): Promise<ProctorDetector> {
  if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') throw new Error('not possible in this browser');
  const worker = new Worker(new URL('./detector.worker.ts', import.meta.url));
  const answer = (send: () => void) => new Promise<{ seen?: Observation }>((resolve, reject) => {
    const stop = setTimeout(() => reject(new Error('The camera check did not answer')), START_MS);
    worker.onmessage = ({ data }) => { clearTimeout(stop); if (data.error) reject(new Error(data.error)); else resolve(data); };
    worker.onerror = (e) => { clearTimeout(stop); reject(new Error(e.message || 'worker failed')); };
    send();
  });
  try {
    await answer(() => worker.postMessage({ origin: location.origin }));
  } catch (e) {
    worker.terminate();
    throw e;
  }
  let busy = false;
  return {
    async detect(video) {
      if (busy || !hasPicture(video)) return null;
      busy = true;
      try {
        const picture = await createImageBitmap(video);
        return (await answer(() => worker.postMessage({ picture, t: performance.now() }, [picture]))).seen ?? null;
      } finally {
        busy = false;
      }
    },
    close: () => worker.terminate(),
  };
}

export async function createProctorDetector(): Promise<ProctorDetector> {
  try {
    return await inWorker();
  } catch (e) {
    console.warn('[proctor] camera check runs in the page:', e);
    const { createDetectorCore } = await import('./detectorCore');
    const core = await createDetectorCore(location.origin);
    return { detect: async (video) => (hasPicture(video) ? core.detect(video, performance.now()) : null), close: () => core.close() };
  }
}
