/**
 * Exams are written on a laptop or desktop only. True for phones and tablets, judged by the browser's name for itself.
 * Used by the exam pages and again by the exam-login function.
 */
export function isPhoneOrTablet(userAgent: string): boolean {
  return /Android|iPhone|iPad|iPod|Mobile|Tablet|Silk|Kindle/i.test(userAgent);
}

export const DESKTOP_ONLY = 'This exam can be written only on a laptop or desktop computer, not on a phone or tablet.';
