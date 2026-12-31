import { isPhone } from '../../supabase/functions/_shared/phone';

/**
 * A phone or a second person counts only when a second AI sees it in the same picture. The check on the student's computer
 * takes a calculator or a dark box for a phone now and then. Without an answer only a very clear picture counts.
 */
export type Opinion = 'yes' | 'no' | 'unsure';
export interface CloudReply {
  multiple_faces?: boolean; face_not_visible?: boolean;
  analysis?: { looking_at_screen?: boolean; head_rotation?: string; confidence?: number; suspicious_objects?: string[]; face_count?: number; person_count?: number | null };
}
export const CLEAR = 0.6;

export function opinion(category: string, reply: CloudReply | null | undefined): Opinion {
  const a = reply?.analysis;
  if (!a || (a.confidence ?? 0) < 0.6) return 'unsure';
  if (category === 'phone') return isPhone(a.suspicious_objects) ? 'yes' : 'no';
  if (Math.max(a.face_count ?? 0, a.person_count ?? 0) > 1) return 'yes';
  return a.person_count == null ? 'unsure' : 'no';
}

/** Does it count? `sure` is how clearly this computer sees it, 0 to 1. */
export const confirmed = (said: Opinion, sure: number) => said === 'yes' || (said === 'unsure' && sure >= CLEAR);

/** How long to wait before asking about the same kind of thing again, after so many times "no" in a row. */
export const askAgainAfter = (noes: number) => (noes < 3 ? 30_000 : 180_000);
