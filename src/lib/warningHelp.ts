import type { Category } from './proctorRules';

/** What a student reads about each kind of warning, and what clears it. */
export interface WarningHelp { what: string; todo: string; category?: Category; still?: string; gone?: string }

const HELP: Record<string, WarningHelp> = {
  'Phone Detected': { category: 'phone', what: 'A phone was seen by your camera.', todo: 'Put it out of the room, or give it to someone at home.', still: 'The phone can still be seen', gone: 'No phone can be seen now' },
  'Multiple People Detected': { category: 'multiple_people', what: 'Another person was seen by your camera.', todo: 'Ask them to leave the room. You have to be alone.', still: 'Another person can still be seen', gone: 'You are alone in the picture' },
  'Face Not Visible': { category: 'no_face', what: 'Your face was not in the camera picture.', todo: 'Sit in front of the camera with light on your face.', still: 'Your face cannot be seen yet', gone: 'Your face can be seen' },
  'Looking Away Detected': { category: 'looking_away', what: 'You looked away from the screen for some time.', todo: 'Keep your eyes on the screen.', still: 'You are still looking away', gone: 'You are looking at the screen' },
  'Looking Down Often': { category: 'looking_away', what: 'You looked down again and again.', todo: 'Keep your eyes on the screen. Hold rough paper beside the keyboard, not in your lap.', still: 'You are still looking away', gone: 'You are looking at the screen' },
  'Voice/Sound Detected': { what: 'Talking was heard.', todo: 'Stay silent, and turn off the television or radio near you.' },
  'Tab Switch Detected': { what: 'You opened another tab or window.', todo: 'Stay on this page until you submit.' },
  'Window Focus Lost': { what: 'You clicked outside the exam.', todo: 'Close other programs and stay on this page.' },
  'Stayed Outside The Exam': { what: 'You did not come back to the exam in time.', todo: 'Stay in full screen. After 20 seconds outside your exam is paused.' },
  'Screen sharing stopped': { what: 'You stopped sharing your screen.', todo: 'Share your entire screen again to go on.' },
  'Hand Signs': { what: 'A hand sign was seen by your camera.', todo: 'Keep your hands on the table.' },
  'Making Faces': { what: 'Laughing or making faces was seen by your camera.', todo: 'Sit quietly and look at your screen.' },
  'Moving Around': { what: 'You are moving around a lot.', todo: 'Sit still in front of the camera.' },
  'Eyes Closed': { what: 'Your eyes were closed for a long time.', todo: 'Look at your screen.' },
  'Fullscreen Exited': { what: 'You left full screen.', todo: 'Do not press Esc or F11.' },
};

export const warningHelp = (type: string): WarningHelp => HELP[type] ?? { what: 'Something against the exam rules was seen.', todo: 'Stay in full screen, alone, silent, and with your eyes on the screen.' };
