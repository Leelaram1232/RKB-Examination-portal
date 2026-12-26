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
    exam: result.exam,
    questions: result.questions,
    existing_answers: result.existing_answers,
  }));
}

const FROM_APP = 'examFromApp';
/** Set when the student came from Start Exam in the RKB app, so the last page can send them back there. */
export const markFromApp = (yes: boolean) => yes ? sessionStorage.setItem(FROM_APP, '1') : sessionStorage.removeItem(FROM_APP);
export const isFromApp = () => sessionStorage.getItem(FROM_APP) === '1';
