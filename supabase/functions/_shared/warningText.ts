/** Warnings in plain words for the teacher: on the admin pages and in the mail. */
const WORDS: Record<string, string> = {
  'Phone Detected': 'A mobile phone was seen in the camera picture.',
  'Multiple People Detected': 'Another person was seen in the camera picture.',
  'Possible Phone': 'The computer took something for a phone. Look at the picture yourself.',
  'Possible Second Person': 'The computer took something for another person. Look at the picture yourself.',
  'Face Not Visible': 'The face was not in the camera picture.',
  'Looking Away Detected': 'The student looked away from the screen for some time.',
  'Looking Down Often': 'The student looked down again and again.',
  'Voice/Sound Detected': 'Talking or noise was heard.',
  'Tab Switch Detected': 'The student opened another tab, window or program.',
  'Window Focus Lost': 'The student clicked outside the exam.',
  'Fullscreen Exited': 'The student left full screen.',
  'Stayed Outside The Exam': 'The student did not come back to the exam in time.',
  'Screen sharing stopped': 'The student stopped sharing the screen.',
  'Hand Signs': 'The student held up a hand sign to the camera.',
  'Making Faces': 'The student was laughing or making faces.',
  'Moving Around': 'The student was moving around a lot, like dancing or playing.',
  'Eyes Closed': 'The eyes were closed for a long time.',
  'Camera Off': 'The camera gave no picture.',
  'Page Opened Again': 'The exam page was reloaded or opened again.',
};
export const PLAY = ['Hand Signs', 'Making Faces', 'Moving Around', 'Eyes Closed'];
export const OUTSIDE = ['Tab Switch Detected', 'Window Focus Lost', 'Fullscreen Exited'];

export const TOO_LONG = 'Stayed Outside The Exam';
/** A long time outside has several videos: <warning>, <warning>_2, <warning>_3 ... */
export const warningOf = (record: string) => record.replace(/_\d$/, '');

export interface WarningLine { id?: string; type?: string; details?: string; timestamp?: string; counted?: boolean; cancelled?: boolean; picture?: string; check?: string; seconds?: number; at?: number; place?: string }

export const inWords = (type?: string) => WORDS[type ?? ''] ?? `${type || 'Something'} was recorded.`;

export const duration = (seconds: number) => {
  const s = Math.max(1, Math.round(seconds)), m = Math.floor(s / 60);
  return m ? `${m} min${s % 60 ? ` ${s % 60} s` : ''}` : `${s} second${s === 1 ? '' : 's'}`;
};

export const standing = (e: WarningLine) => (e.cancelled ? 'Cancelled by a teacher' : e.counted === false ? 'Noted, not counted' : 'Counted');

/** "Lasted 14 seconds", "Minute 23 of the exam", "Question 5, Physics". What is not known is left out. */
export function facts(e: WarningLine): string[] {
  return [
    e.seconds ? `Lasted ${duration(e.seconds)}` : '',
    e.at !== undefined ? `Minute ${Math.floor(e.at / 60) + 1} of the exam` : '',
    e.place ?? '',
    e.details && !/^client count/.test(e.details) ? e.details : '',
  ].filter(Boolean);
}
export const secondLook = (e: WarningLine) => (e.check === 'agrees' ? 'The second AI sees it too' : e.check ? 'The second AI does not see it. Look at the picture yourself.' : '');
