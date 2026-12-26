import { invokeExternalFunction } from '@/lib/supabase';

/**
 * Students are not logged in to Supabase, so RLS blocks direct writes to
 * exam_sessions. All proctoring reads/writes go through the `proctoring-event`
 * edge function, which validates the session id server-side.
 */
export type ProctoringAction =
  | 'status'
  | 'heartbeat'
  | 'camera_heartbeat'
  | 'snapshot'
  | 'screen'
  | 'violation'
  | 'warning'
  | 'block';

export async function sendProctoringEvent<T = Record<string, unknown>>(
  sessionId: string,
  action: ProctoringAction,
  payload: Record<string, unknown> = {},
): Promise<T | null> {
  try {
    const { data, error } = await invokeExternalFunction<{ success?: boolean; error?: string }>('proctoring-event', {
      session_id: sessionId,
      action,
      ...payload,
    });
    if (error || !data?.success) {
      console.warn(`[proctoring] ${action} failed:`, error?.message || data?.error);
      return null;
    }
    return data as unknown as T;
  } catch (e) {
    console.warn(`[proctoring] ${action} error:`, e);
    return null;
  }
}
