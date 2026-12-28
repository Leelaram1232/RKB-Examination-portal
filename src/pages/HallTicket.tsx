import { printPage } from '@/lib/androidApp';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Details } from '@/components/Details';
import { Logo } from '@/components/Logo';
import { StudentLogin } from '@/components/StudentLogin';
import { Panel } from '@/components/layout/Panel';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { CENTRE } from '@/lib/centre';
import { clock, duration, longDate, shortDate } from '@/lib/dates';
import { callServer } from '@/lib/supabase';

interface Ticket {
  registration_number: string;
  full_name: string;
  date_of_birth: string | null;
  class: string | null;
  school_name: string | null;
  photo_url: string | null;
  signature_url: string | null;
}
interface ExamInfo {
  exam_name: string;
  exam_code: string;
  exam_date: string;
  exam_time: string;
  duration_minutes: number;
  instructions: string | null;
  total_marks: number;
}

const RULES = [
  'Be at your computer 15 minutes before the exam. The login opens at the exam time.',
  'Use a laptop or desktop with a working camera and microphone, and a steady internet connection.',
  'Sit alone in a quiet, well-lit room. Your face must stay in the camera picture.',
  'Phones, books, notes and other people are not allowed.',
  'Do not switch tabs, leave full screen or open other programs. Too many warnings end your exam.',
];

export default function HallTicket() {
  const { examId } = useParams<{ examId: string }>();
  const [data, setData] = useState<{ ticket: Ticket; exam: ExamInfo } | null>(null);

  if (!data) {
    return (
      <Panel title="Hall ticket" intro="You can get it once your registration is approved.">
        <StudentLogin button="Get hall ticket" onLogin={async (email, password) => {
          setData(await callServer('hall-ticket', { exam_id: examId, email, password }, 'The hall ticket could not be opened. Please try again.'));
        }} />
      </Panel>
    );
  }

  const { ticket, exam } = data;
  const own = (exam.instructions || '').split(/\n+/).map((line) => line.replace(/^[-•*\d.)\s]+/, '').trim()).filter(Boolean);

  return (
    <PublicLayout>
      <div className="mx-auto max-w-3xl px-4 py-8 print:max-w-none print:p-0">
        <div className="no-print mb-5 flex justify-end"><Button onClick={() => printPage('Hall ticket')}>Print or save as PDF</Button></div>

        <article className="rounded-md border bg-white p-5 sm:p-8 print:border-0 print:p-0">
          <header className="flex items-center gap-4 border-b-2 border-gold pb-5">
            <Logo className="h-14 w-14" />
            <div>
              <p className="font-semibold">{CENTRE.name}</p>
              <p className="text-sm text-muted-foreground">Hall ticket</p>
            </div>
          </header>

          <h1 className="mt-6 text-2xl font-semibold">{exam.exam_name}</h1>
          <p className="mt-1 text-lg">{longDate(exam.exam_date)}, {clock(exam.exam_time)}</p>

          <div className="mt-6 flex flex-col-reverse gap-6 sm:flex-row print:flex-row">
            <Details className="flex-1" rows={[
              ['Name', ticket.full_name],
              ['Registration number', ticket.registration_number],
              ['Date of birth', ticket.date_of_birth ? shortDate(ticket.date_of_birth) : null],
              ['Class', ticket.class],
              ['School or college', ticket.school_name],
              ['Exam code', exam.exam_code],
              ['Duration', duration(exam.duration_minutes)],
              ['Total marks', exam.total_marks],
              ['Exam website', window.location.host],
            ]} />
            {(ticket.photo_url || ticket.signature_url) && (
              <div className="w-32 space-y-3">
                {ticket.photo_url && <img src={ticket.photo_url} alt="Student" className="h-40 w-32 rounded border object-cover" />}
                {ticket.signature_url && <img src={ticket.signature_url} alt="Signature" className="h-12 w-32 rounded border object-contain" />}
              </div>
            )}
          </div>

          <section className="mt-8 text-sm">
            <h2 className="text-base font-semibold">Instructions</h2>
            <ol className="mt-3 list-decimal space-y-1.5 pl-5">{[...RULES, ...own].map((rule, i) => <li key={i}>{rule}</li>)}</ol>
          </section>
          <p className="mt-8 text-xs text-muted-foreground">Questions? Call {CENTRE.phone} or write to {CENTRE.email}.</p>
        </article>
      </div>
    </PublicLayout>
  );
}
