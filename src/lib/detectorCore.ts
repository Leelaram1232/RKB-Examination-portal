/**
 * What the camera check sees in one picture (Google MediaPipe Tasks, Apache-2.0). Runs on the student's computer.
 * Used by detector.worker.ts, and by faceDetector.ts where a worker is not possible.
 *
 *  - FaceLandmarker: how many faces, where the head points and where the eyes look
 *  - ObjectDetector (EfficientDet-Lite2, on slow computers Lite0): phones and people, every third picture.
 *    When something is seen, every picture, so a warning rests on several looks. In between it looks closer at
 *    the lower left or right of the picture, where a phone is held. That never counts by itself: it is a hint to ask
 *    the AI on the server (cloudLooks.ts).
 *
 *  - GestureRecognizer: hand signs, every third picture and only beside the page on a quick computer (playRules.ts).
 *    On 186 COCO photos it saw no sign at all when small hands and scores under 0.7 are left out (31 December 2026).
 *
 * Measured on 186 COCO photos (29 December 2026): Lite2 from 0.35 finds 47 of 56 phones, Lite0 from 0.45 finds 34;
 * both without a false phone in 130 photos. The closer looks from 0.5 find 2 more, but also 1 false one.
 */
import { FaceLandmarker, FilesetResolver, GestureRecognizer, ObjectDetector } from '@mediapipe/tasks-vision';
import loader from '../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url';
import binary from '../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url';
import type { Observation } from './proctorRules';

const VERSION = '0.10.35'; // keep in sync with package.json; only for very old processors
const OBJECTS_EVERY = 3;
const TOO_SLOW_MS = 1200, QUICK_MS = 450, HANDS_SLOW_MS = 350;
const SIGN_SCORE = 0.7, PALM = 0.08; // the palm as a share of the picture: smaller hands are guessed wrong
/** Parts of the picture that are looked at closer: left, top, width and height as shares. */
const CLOSER = [[0, 0.45, 0.55, 0.55], [0.45, 0.45, 0.55, 0.55]];
/** What half a phone is taken for. */
const HINTS: Record<string, number> = { 'cell phone': 0.3, remote: 0.3, handbag: 0.25 };
const BIG = { file: 'objects.tflite', phone: 0.35 }, LIGHT = { file: 'objects-light.tflite', phone: 0.3 };

// Places on the face (MediaPipe face mesh). Left and right as in the picture.
const NOSE = 1, FACE_LEFT = 234, FACE_RIGHT = 454, FOREHEAD = 10, CHIN = 152;
const EYES = [{ left: 33, right: 133, iris: 468 }, { left: 362, right: 263, iris: 473 }];

type Picture = ImageBitmap | HTMLVideoElement;
export interface DetectorCore { detect(picture: Picture, t: number): Observation; close(): void }

export async function createDetectorCore(origin: string, beside = false): Promise<DetectorCore> {
  const file = (path: string) => new URL(path, origin).href;
  const fileset = (await FilesetResolver.isSimdSupported())
    ? { wasmLoaderPath: file(loader), wasmBinaryPath: file(binary) }
    : await FilesetResolver.forVisionTasks(`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/wasm`);

  const makeFace = (delegate: 'GPU' | 'CPU') => FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: file('/ml/face.task'), delegate }, runningMode: 'VIDEO', numFaces: 3, minFaceDetectionConfidence: 0.5, minFacePresenceConfidence: 0.5, outputFaceBlendshapes: true,
  });
  const makeObjects = (model: typeof BIG) => ObjectDetector.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: file(`/ml/${model.file}`), delegate: 'CPU' }, runningMode: 'IMAGE', scoreThreshold: 0.25, maxResults: 10, categoryAllowlist: ['cell phone', 'person', 'remote', 'handbag'],
  });
  const face = await makeFace('GPU').catch(() => makeFace('CPU'));
  let model = BIG, changing = false;
  // Phones are optional: the face is still checked without it.
  let objects: ObjectDetector | null = await makeObjects(BIG).catch((e) => { console.warn('[proctor] no object check:', e); return null; });

  // Loaded later, and never when it is not possible: the other checks do not wait for it.
  let hands: GestureRecognizer | null = null, askedHands = !beside;
  const handTimes: number[] = [];
  const signOf = (picture: Picture): string | null => {
    const start = performance.now(), seen = hands!.recognize(picture);
    handTimes.push(performance.now() - start);
    if (handTimes.length > 6) handTimes.shift();
    if (handTimes.length === 6 && Math.min(...handTimes) > HANDS_SLOW_MS) { hands!.close(); hands = null; }
    for (const [i, [best]] of seen.gestures.entries()) {
      const wrist = seen.landmarks[i][0], middle = seen.landmarks[i][9];
      if (best && best.categoryName !== 'None' && best.score >= SIGN_SCORE && Math.hypot(middle.x - wrist.x, middle.y - wrist.y) >= PALM) return best.categoryName;
    }
    return null;
  };

  const small = typeof OffscreenCanvas === 'undefined' ? Object.assign(document.createElement('canvas'), { width: 32, height: 24 }) : new OffscreenCanvas(32, 24);
  const paint = small.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | null;
  const brightness = (picture: Picture) => {
    if (!paint) return undefined;
    paint.drawImage(picture, 0, 0, 32, 24);
    const d = paint.getImageData(0, 0, 32, 24).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
    return sum / (32 * 24);
  };

  const part = typeof OffscreenCanvas === 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(1, 1);
  const partPaint = part.getContext('2d') as CanvasRenderingContext2D | null;
  const closer = (picture: Picture, [x, y, w, h]: number[]) => {
    const width = 'videoWidth' in picture ? picture.videoWidth : picture.width, height = 'videoHeight' in picture ? picture.videoHeight : picture.height;
    part.width = Math.round(width * w);
    part.height = Math.round(height * h);
    partPaint!.drawImage(picture, width * x, height * y, width * w, height * h, 0, 0, part.width, part.height);
    return part as HTMLCanvasElement;
  };

  let frame = 0, last = 0, lookAgain = 0, corner = 0, quick = false, lastSign: string | null = null;
  const times: number[] = [];

  return {
    detect(picture, t) {
      const at = Math.max(t, last + 1); // must always grow
      last = at;
      const found = face.detectForVideo(picture, at), seen = found.faceLandmarks ?? [];
      const width = (l: { x: number; y: number }[]) => Math.hypot(l[FACE_RIGHT].x - l[FACE_LEFT].x, l[FACE_RIGHT].y - l[FACE_LEFT].y);
      const main = seen.length ? seen.reduce((a, b) => (width(b) > width(a) ? b : a)) : null;
      // A face on a photo or a book cover is much smaller than the student's.
      const obs: Observation = { t: at, faces: main ? seen.filter((l) => width(l) >= width(main) * 0.25).length : 0, light: brightness(picture) };

      if (obs.faces === 1 && main) {
        obs.place = { x: (main[FACE_LEFT].x + main[FACE_RIGHT].x) / 2, y: (main[FOREHEAD].y + main[CHIN].y) / 2, width: width(main) };
        const shapes = found.faceBlendshapes?.[seen.indexOf(main)]?.categories;
        if (shapes) {
          const s = Object.fromEntries(shapes.map((c) => [c.categoryName, c.score]));
          obs.expression = { open: s.jawOpen ?? 0, kiss: s.mouthPucker ?? 0, side: Math.max(s.mouthLeft ?? 0, s.mouthRight ?? 0, s.jawLeft ?? 0, s.jawRight ?? 0), smile: Math.min(s.mouthSmileLeft ?? 0, s.mouthSmileRight ?? 0), closed: Math.min(s.eyeBlinkLeft ?? 0, s.eyeBlinkRight ?? 0) };
        }
        const w = main[FACE_RIGHT].x - main[FACE_LEFT].x, h = main[CHIN].y - main[FOREHEAD].y;
        if (Math.abs(w) > 1e-3 && Math.abs(h) > 1e-3) {
          obs.yaw = (main[NOSE].x - main[FACE_LEFT].x) / w;
          obs.pitch = (main[NOSE].y - main[FOREHEAD].y) / h;
          const eyes = EYES.map((e) => (main[e.iris].x - main[e.left].x) / (main[e.right].x - main[e.left].x)).filter((v) => v > -0.5 && v < 1.5);
          if (eyes.length) obs.gaze = eyes.reduce((a, b) => a + b, 0) / eyes.length;
        }
      }

      const turn = frame++ % (OBJECTS_EVERY * 2), whole = turn % OBJECTS_EVERY === 0 || lookAgain > 0;
      // In between, on a computer that is quick enough, a closer look at one lower corner.
      const view = !whole && turn === 1 && partPaint && model === BIG && quick ? CLOSER[corner++ % 2] : null;
      if (objects && (whole || view)) {
        const start = performance.now();
        let persons = 0, phone = false, hint = false, phoneScore = 0;
        const people: number[] = [];
        for (const d of objects.detect(view ? closer(picture, view) : picture).detections) {
          const { categoryName, score } = d.categories[0];
          const box = d.boundingBox, share = box ? (box.width * box.height) / ((('videoWidth' in picture ? picture.videoWidth : picture.width) * ('videoHeight' in picture ? picture.videoHeight : picture.height)) || 1) : 1;
          if (score >= (HINTS[categoryName] ?? 2)) hint = true;
          if (!view && categoryName === 'person' && score >= 0.45 && share > 0.04) { persons++; people.push(score); }
          if (!view && categoryName === 'cell phone' && score >= model.phone) { phone = true; phoneScore = Math.max(phoneScore, score); }
        }
        if (!view) Object.assign(obs, { persons, phone, sure: phone ? phoneScore : people.sort((a, b) => b - a)[1] });
        obs.hint = hint && !phone;
        if (!view) lookAgain = phone || persons > 1 ? 4 : lookAgain - 1;

        times.push(performance.now() - start);
        quick = Math.min(...times.slice(-4)) < QUICK_MS;
        if (times.length > 50) times.splice(4, times.length - 8);
        if (times.length === 4 && model === BIG && !changing && Math.min(...times) > TOO_SLOW_MS) {
          changing = true;
          makeObjects(LIGHT).then((light) => { objects?.close(); objects = light; model = LIGHT; }).catch(() => {});
        }
      }

      // Not in the same picture as the check for phones, except when a sign has to be seen a second time.
      if (!askedHands && times.length >= 4 && quick && model === BIG) {
        askedHands = true;
        GestureRecognizer.createFromOptions(fileset, { baseOptions: { modelAssetPath: file('/ml/hands.task'), delegate: 'CPU' }, runningMode: 'IMAGE', numHands: 2 })
          .then((h) => { hands = h; }).catch((e) => console.warn('[proctor] no hand check:', e));
      }
      if (hands && (turn % OBJECTS_EVERY === 2 || lastSign)) obs.hand = lastSign = signOf(picture);
      return obs;
    },
    close() { face.close(); objects?.close(); hands?.close(); },
  };
}
