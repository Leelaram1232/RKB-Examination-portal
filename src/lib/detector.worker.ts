import { createDetectorCore, type DetectorCore } from './detectorCore';

/** The camera check beside the page, so writing the exam stays smooth. */
let core: DetectorCore | null = null;
self.onmessage = async ({ data }: MessageEvent<{ origin?: string; picture?: ImageBitmap; t?: number }>) => {
  try {
    if (data.origin) {
      core = await createDetectorCore(data.origin, true);
      self.postMessage({ ready: true });
    } else if (data.picture) {
      const seen = core!.detect(data.picture, data.t!);
      data.picture.close();
      self.postMessage({ seen });
    }
  } catch (e) {
    data.picture?.close();
    self.postMessage({ error: (e as Error)?.message ?? 'failed' });
  }
};
