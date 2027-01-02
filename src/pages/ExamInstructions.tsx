import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { CameraCheck } from '@/components/exam/CameraCheck';
import { CameraGate } from '@/components/exam/CameraGate';
import { EntranceScene } from '@/components/motion/EntranceScene';
import { Details } from '@/components/Details';
import { Panel } from '@/components/layout/Panel';
import { duration } from '@/lib/dates';
import { markingLines } from '../../supabase/functions/_shared/examFormats';

interface ExamSession {
  registration_number: string;
  student_name: string;
  is_resume: boolean;
  questions?: { question_type?: string | null; marks: number; negative_marks?: number | null }[];
  exam: {
    exam_name: string;
    duration_minutes: number;
    total_marks: number;
    negative_marking: boolean;
    negative_mark_value: number | null;
    instructions: string | null;
    proctoring_enabled?: boolean | null;
    screen_recording_enabled?: boolean | null;
    record_clips?: boolean;
    voice_monitoring_enabled?: boolean | null;
    auto_submit_on_violations?: boolean | null;
  };
}

function savedSession(): ExamSession | null {
  try {
    return JSON.parse(sessionStorage.getItem('examSession') || 'null');
  } catch {
    return null;
  }
}

const List = ({ title, items }: { title: string; items: string[] }) => (
  <section className="mt-8">
    <h2 className="font-semibold">{title}</h2>
    <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm">{items.map((item) => <li key={item}>{item}</li>)}</ul>
  </section>
);

export default function ExamInstructions() {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();
  const [session] = useState(savedSession);
  const [agreed, setAgreed] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraRefused, setCameraRefused] = useState(false);

  useEffect(() => {
    if (!session) navigate(`/exam/${examId}/login`, { replace: true });
  }, [session, examId, navigate]);
  if (!session) return null;

  const { exam } = session;
  const needsCamera = !!exam.proctoring_enabled;
  // Exams with a format have different marks for each question type.
  const mixedMarking = (session.questions || []).some((q) => q.negative_marks != null || q.question_type === 'MULTI');

  return (
    <Panel size="wide" title={exam.exam_name} intro="Read this before you start.">
      <EntranceScene lit={!needsCamera || cameraReady} className="mb-6" />
      {needsCamera && !cameraReady && (
        <CameraGate
          onCameraReady={() => {
            setCameraReady(true);
            sessionStorage.setItem('cameraReady', 'true');
          }}
          onCameraDenied={() => setCameraRefused(true)}
        />
      )}

      {session.is_resume && (
        <p className="mb-6 rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-sm" role="status">
          You started this exam before. Your saved answers are still there.
        </p>
      )}

      <Details rows={[
        ['Name', session.student_name],
        ['Registration number', session.registration_number],
        ['Duration', duration(exam.duration_minutes)],
        ['Total marks', exam.total_marks],
      ]} />

      {needsCamera && cameraReady && <CameraCheck />}

      {exam.instructions && (
        <section className="mt-8">
          <h2 className="font-semibold">About this exam</h2>
          <p className="mt-2 whitespace-pre-wrap text-sm">{exam.instructions}</p>
        </section>
      )}
      <List title="Marks" items={mixedMarking
        ? markingLines(session.questions || [], exam)
        : [exam.negative_marking ? `${exam.negative_mark_value} marks are cut for each wrong answer.` : 'No marks are cut for wrong answers.']}
      />
      <List title="During the exam" items={[
        'Your answers are saved by themselves. You can change them until the time is over.',
        'Mark a question for review to come back to it. The numbers on the right show what is answered and what is left.',
        'When the time is over the exam is submitted by itself.',
      ]} />
      <List title="Not allowed" items={[
        'Switching tabs, opening other windows or leaving full screen. Each time is counted as a warning. If you are not back within 20 seconds your exam is paused, and only your teacher can let you continue. Too many warnings ' + (exam.auto_submit_on_violations === false ? 'pause your exam until your teacher allows it.' : 'end your exam.'),
        'Closing or reloading this page. It is recorded.',
        ...(needsCamera ? ['Moving out of the camera picture, or having another person or a phone with you. During the exam pictures of your camera are sent to your teacher, some are checked by AI, and your teacher can watch it live.', 'Playing during the exam: hand signs, making faces, laughing or moving around. It is recorded with a picture for your teacher.'] : []),
        ...(exam.voice_monitoring_enabled ? ['Talking, or letting somebody talk near you. Your microphone listens during the exam.'] : []),
        ...(exam.screen_recording_enabled ? ['Stopping the sharing of your screen. Your teacher can see your whole screen, live and as photos, so close everything private first.'] : []),
        ...(exam.record_clips && (needsCamera || exam.screen_recording_enabled) ? [`When there is a warning, a short video of your ${[needsCamera && 'camera', exam.screen_recording_enabled && 'screen'].filter(Boolean).join(' and ')} is saved and mailed to your teachers. While you are outside the exam it goes on until you are back. ${exam.voice_monitoring_enabled ? 'It has the sound of your microphone.' : 'It has no sound.'}`] : []),
      ]} />

      <label htmlFor="agree" className="mt-8 flex cursor-pointer items-start gap-3 rounded-md border p-4 text-sm">
        <Checkbox id="agree" checked={agreed} onCheckedChange={(on) => setAgreed(on === true)} className="mt-0.5" />
        I am {session.student_name}. I have read the instructions and will not use any unfair means.
      </label>
      {needsCamera && !cameraReady && cameraRefused && (
        <p className="mt-4 text-sm font-medium text-destructive" role="alert">This exam needs your camera. Allow it in the browser and reload this page.</p>
      )}
      <Button size="lg" className="mt-6 w-full sm:w-auto sm:px-10" disabled={!agreed || (needsCamera && !cameraReady)} onClick={() => navigate(`/exam/${examId}/take`, { state: { started: !session.is_resume } })}>
        {session.is_resume ? 'Continue the exam' : 'Start the exam'}
      </Button>
    </Panel>
  );
}
