/**
 * On-device proctoring detector (Google MediaPipe Tasks, Apache-2.0).
 * Runs entirely in the student's browser — no video frames leave the device for this.
 *
 *  - FaceLandmarker: number of faces + head direction (yaw/pitch ratios from landmarks)
 *  - ObjectDetector (EfficientDet-Lite0, COCO): "cell phone" and "person" counts,
 *    run every few frames to keep CPU low.
 *
 * The library is dynamically imported so it only downloads for proctored exams.
 */
import type { Observation } from './proctorRules';

const VERSION = '0.10.35'; // keep in sync with package.json
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/wasm`;
const FACE_MODEL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const OBJECT_MODEL =
  'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite';

const OBJECT_EVERY_N_FRAMES = 3;

export interface ProctorDetector {
  detect(video: HTMLVideoElement): Observation | null;
  close(): void;
}

// Landmark indices (MediaPipe 468-point face mesh)
const NOSE = 1;
const FACE_LEFT = 234;
const FACE_RIGHT = 454;
const FOREHEAD = 10;
const CHIN = 152;

export async function createProctorDetector(): Promise<ProctorDetector> {
  const vision = await import('@mediapipe/tasks-vision');
  const fileset = await vision.FilesetResolver.forVisionTasks(WASM_URL);

  const make = async (delegate: 'GPU' | 'CPU') => {
    const face = await vision.FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: FACE_MODEL, delegate },
      runningMode: 'VIDEO',
      numFaces: 3,
      minFaceDetectionConfidence: 0.5,
      minFacePresenceConfidence: 0.5,
    });
    // Object detection is optional: face checks still work without it.
    const objects = await vision.ObjectDetector.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: OBJECT_MODEL, delegate },
      runningMode: 'VIDEO',
      scoreThreshold: 0.45,
      maxResults: 5,
      categoryAllowlist: ['cell phone', 'person'],
    }).catch((e) => {
      console.warn('[proctor] object detector unavailable:', e);
      return null;
    });
    return { face, objects };
  };

  let models: Awaited<ReturnType<typeof make>>;
  try {
    models = await make('GPU');
  } catch (e) {
    console.warn('[proctor] GPU delegate failed, using CPU:', e);
    models = await make('CPU');
  }

  let frame = 0;
  let lastTs = 0;

  return {
    detect(video) {
      if (video.readyState < 2 || !video.videoWidth) return null;
      // MediaPipe requires strictly increasing timestamps
      const ts = Math.max(performance.now(), lastTs + 1);
      lastTs = ts;
      frame++;

      const res = models.face.detectForVideo(video, ts);
      const faces = res.faceLandmarks?.length ?? 0;
      const obs: Observation = { t: ts, faces };

      if (faces === 1) {
        const lm = res.faceLandmarks[0];
        const w = lm[FACE_RIGHT].x - lm[FACE_LEFT].x;
        const h = lm[CHIN].y - lm[FOREHEAD].y;
        if (Math.abs(w) > 1e-3 && Math.abs(h) > 1e-3) {
          obs.yaw = (lm[NOSE].x - lm[FACE_LEFT].x) / w;
          obs.pitch = (lm[NOSE].y - lm[FOREHEAD].y) / h;
        }
      }

      if (models.objects && frame % OBJECT_EVERY_N_FRAMES === 0) {
        const det = models.objects.detectForVideo(video, ts + 0.5);
        let persons = 0;
        let phone = false;
        for (const d of det.detections) {
          const name = d.categories?.[0]?.categoryName;
          const score = d.categories?.[0]?.score ?? 0;
          if (name === 'person' && score >= 0.5) persons++;
          if (name === 'cell phone' && score >= 0.45) phone = true;
        }
        obs.persons = persons;
        obs.phone = phone;
      }
      return obs;
    },
    close() {
      models.face.close();
      models.objects?.close();
    },
  };
}
