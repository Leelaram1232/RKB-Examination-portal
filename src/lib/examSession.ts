/** Keeps the exam a student just logged in to, for the instructions and exam pages. */
export function storeExamSession(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  result: any,
) {
  sessionStorage.setItem('examSession', JSON.stringify({
    session_id: result.session_id,
    registration_id: result.registration_id,
    registration_number: result.registration_number,
    student_name: result.student_name,
    start_time: result.start_time,
    is_resume: result.is_resume,
    // The server says how much time is left, also after closing the browser and coming back.
    ends_at: typeof result.seconds_left === 'number' ? Date.now() + result.seconds_left * 1000 : undefined,
    exam: result.exam,
    questions: result.questions,
    existing_answers: result.existing_answers,
  }));
}

const FROM_APP = 'examFromApp';
/** The RKB app address the student pressed Start Exam on, so the last page can send them back there. */
export const markFromApp = (appSite: string | null) => appSite ? sessionStorage.setItem(FROM_APP, appSite) : sessionStorage.removeItem(FROM_APP);
export const cameFromApp = () => sessionStorage.getItem(FROM_APP);
