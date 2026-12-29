import { AudioClassifier, FilesetResolver } from '@mediapipe/tasks-audio';
import loader from '../../node_modules/@mediapipe/tasks-audio/wasm/audio_wasm_internal.js?url';
import binary from '../../node_modules/@mediapipe/tasks-audio/wasm/audio_wasm_internal.wasm?url';

/**
 * Is somebody speaking? YAMNet (Google, Apache-2.0) knows 521 sounds. It runs on the student's computer; no sound leaves it.
 * Keep the version at 0.10.35: from 1.x this package reports its use to Google.
 */
const SPEECH = new Set(['Speech', 'Child speech, kid speaking', 'Conversation', 'Narration, monologue', 'Whispering', 'Shout', 'Babbling']);

export async function createSpeechDetector() {
  const fileset = (await FilesetResolver.isSimdSupported())
    ? { wasmLoaderPath: new URL(loader, location.origin).href, wasmBinaryPath: new URL(binary, location.origin).href }
    : await FilesetResolver.forAudioTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-audio@0.10.35/wasm');
  const model = await AudioClassifier.createFromOptions(fileset, { baseOptions: { modelAssetPath: new URL('/ml/sounds.tflite', location.origin).href }, maxResults: 8 });
  return {
    /** 0 to 1, for about one second of sound. */
    speech(sound: Float32Array, rate: number) {
      const seen = model.classify(sound, rate).flatMap((r) => r.classifications[0]?.categories ?? []);
      return Math.max(0, ...seen.filter((c) => SPEECH.has(c.categoryName)).map((c) => c.score));
    },
    close: () => model.close(),
  };
}
