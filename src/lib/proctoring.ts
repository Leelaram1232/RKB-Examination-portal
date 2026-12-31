import { callServer } from '@/lib/supabase';

/**
 * Students are not logged in to Supabase, so everything the exam page tells or asks the server
 * goes through the `proctoring-event` function. The session id is the key.
 */

/** What the server knows about this exam. Older servers leave some of it out. */
export interface ExamState {
  is_completed: boolean;
  is_blocked?: boolean;
  block_reason?: string | null;
  exam_status?: string | null;
  violation_count?: number;
  auto_warnings?: boolean;
  seconds_left?: number | null;
  watch?: boolean;
  messages?: { id: string; body: string }[];
}

export interface PulseData { camera_ok?: boolean; picture?: string | null; screen?: string | null; read?: string[]; /** What is over, and how long it lasted */ ends?: { id: string; seconds: number }[] }
export interface ProctorRecord { id: string; type: string; details?: string; picture?: string | null; counted: boolean; /** Where in the exam: "Question 5, Physics" */ place?: string; /** ms, when it happened */ made?: number }

/** Pictures of the camera and the screen, filled in by the parts of the page that have them. */
export interface Frames { camera?: (large?: boolean) => string | null; cameraOk?: () => boolean; screen?: () => string | null }

const post = (session: string, action: string, data: object = {}) => callServer<ExamState>('proctoring-event', { session_id: session, action, ...data });

let oldServer = false; // the function on the server is from before `pulse`

/** "I am here." Gives the state of the exam, or null when the server could not be reached. */
export async function pulse(session: string, data: PulseData): Promise<ExamState | null> {
  try {
    if (!oldServer) return await post(session, 'pulse', data);
  } catch (e) {
    if (!/unknown action/i.test((e as Error).message)) return null;
    oldServer = true;
  }
  try {
    const state = await post(session, 'status');
    if (!state.is_completed) await post(session, 'heartbeat');
    return state;
  } catch { return null; }
}

/** Puts a line in the student's record. Throws when the server could not be reached. */
export const saveRecord = (session: string, { counted, made, ...record }: ProctorRecord) =>
  post(session, counted ? 'violation' : 'warning', { ...record, late: made ? Math.round((Date.now() - made) / 1000) : undefined }).catch((e: Error) => {
    // An older server keeps no notes. Sending it again and again would not help.
    if (!counted && /unknown action/i.test(e.message)) return { is_completed: false } as ExamState;
    throw e;
  });

export interface ClipPlace { kind: 'camera' | 'screen'; path: string; token: string }
/** Where the videos of a warning go. Empty when none are wanted. */
export const clipPlaces = (session: string, data: { id: string; type: string; kinds: string[]; ext: string }) =>
  callServer<{ places: ClipPlace[] }>('proctoring-event', { session_id: session, action: 'clip', ...data }).then((r) => r.places ?? []);

/** Only for an older server, which does not pause by itself. */
export const blockExam = (session: string) => post(session, 'block').catch(() => null);

/** A jpeg of a video, or null while there is no picture. */
export function grab(video: HTMLVideoElement | null, maxWidth: number, quality: number): string | null {
  if (!video || video.readyState < 2 || !video.videoWidth) return null;
  const scale = Math.min(1, maxWidth / video.videoWidth);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', quality);
}
