import { optionLetters } from '../../supabase/functions/_shared/scoring.ts';

/** One line of the AI check, from ai-answer-tools. */
export interface VerifyResult {
  id: string;
  question_number: number;
  key: string | null;
  ai_answer: string | null;
  agrees: boolean | null;
  confidence: number;
  note: string;
  has_diagram: boolean;
  /** Newer server: the AI saw the picture, how many AIs answered, how many the same, and whether that is enough. */
  saw_diagram?: boolean;
  votes?: number;
  same?: number;
  sure?: boolean;
  text?: string;
  options?: string[];
  question_type?: string | null;
  /** Mistakes found without AI: an empty option, no answer. */
  problems?: string[];
}

export const BATCH = 8;
export const PICTURE_BATCH = 2; // each one is its own request to an AI that can see
export const needsLook = (r: VerifyResult) => r.agrees === false || r.confidence < 0.6 || !!r.problems?.length;
const lettersOf = (r: VerifyResult) => (r.question_type === 'NUMERICAL' ? '' : optionLetters(r.ai_answer));
/** The AI has another answer, or there is none yet, and it can be used as it is. */
export const canFix = (r: VerifyResult) => !!r.ai_answer && r.agrees !== true && (r.question_type === 'NUMERICAL' || (r.question_type === 'MULTI' ? !!lettersOf(r) : lettersOf(r).length === 1));
/** What is saved when the AI's answer takes the place of the teacher's. */
export const answerPatch = (r: VerifyResult) => (r.question_type === 'NUMERICAL' ? { correct_answer: r.ai_answer } : r.question_type === 'MULTI' ? { correct_answer: lettersOf(r).split('').join(',') } : { correct_option: lettersOf(r) });
