import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Details } from '@/components/Details';
import { GoldBar } from '@/components/motion/GoldBar';
import { Loading } from '@/components/Loading';
import { Panel } from '@/components/layout/Panel';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { DetailsForm } from '@/components/registration/DetailsForm';
import { Review } from '@/components/registration/Review';
import { Uploads } from '@/components/registration/Uploads';
import { EMPTY, type Registration } from '@/components/registration/registration';
import { clock, dateTime, longDate } from '@/lib/dates';
import { callServer, supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';

interface Exam {
  id: string;
  exam_name: string;
  exam_date: string;
  exam_time: string;
  status: string;
  registration_type: string | null;
  registration_amount: number | null;
  app_student_fee?: number | null;
  photo_required: boolean | null;
  signature_required: boolean | null;
  registration_start: string;
  registration_end: string;
}

interface Reply {
  registration_id: string;
  registration_number: string;
  payment_required?: boolean;
  payment_amount?: number;
  rkb_student?: boolean;
  /** Already approved: nothing more to wait for. */
  approved?: boolean;
}

/** Why nobody can register now, or null when registration is open. */
function closedBecause(exam: Exam) {
  const now = new Date();
  if (now < new Date(exam.registration_start)) return `Registration opens on ${dateTime(exam.registration_start)}.`;
  if (now > new Date(exam.registration_end)) return `Registration closed on ${dateTime(exam.registration_end)}.`;
  return exam.status === 'registration_open' ? null : 'Registration is not open for this exam.';
}

export default function ExamRegistrationWizard() {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();
  const [exam, setExam] = useState<Exam | null | undefined>();
  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<Reply | null>(null);
  const form = useForm<Registration>({ defaultValues: EMPTY });

  useEffect(() => {
    supabase.from('exams').select('*').eq('id', examId ?? '').maybeSingle().then(({ data }) => setExam((data as unknown as Exam) ?? null));
  }, [examId]);
  // The braces matter: in new Chrome versions scrollTo gives back a promise, which React would take for a clean-up function.
  useEffect(() => { window.scrollTo(0, 0); }, [step, done]);

  if (exam === undefined) return <PublicLayout><Loading /></PublicLayout>;
  const home = <Button asChild variant="outline"><Link to="/">All exams</Link></Button>;
  if (!exam) return <Panel title="Exam not found" intro="This link is wrong, or the exam was removed.">{home}</Panel>;
  const closed = closedBecause(exam);
  if (closed && !done) return <Panel title={exam.exam_name} intro={closed}>{home}</Panel>;

  if (done) {
    return (
      <Panel done title={done.approved ? 'You are registered' : 'We have received your registration'}
        intro={done.rkb_student ? 'You are an RKB student, so there is no fee for you.' : undefined}>
        <Details rows={[
          ['Registration number', done.registration_number],
          ['Name', form.getValues('full_name')],
          ['Exam', exam.exam_name],
          ['Date', `${longDate(exam.exam_date)}, ${clock(exam.exam_time)}`],
        ]} />
        <p className="my-6 text-sm">
          {done.approved
            ? 'At the exam time, log in on this website on a laptop or desktop with your email. Your password is your date of birth as DDMMYY. We have emailed you these details.'
            : 'We check your details next. When you are approved, we email your login details and hall ticket.'}
        </p>
        {home}
      </Panel>
    );
  }

  const fee = exam.registration_type === 'paid' ? Number(exam.registration_amount) || 0 : 0;
  const pictures = !!(exam.photo_required || exam.signature_required);
  const steps = ['Your details', ...(pictures ? ['Pictures'] : []), fee ? 'Check and pay' : 'Check and register'];

  const submit = async () => {
    setSubmitting(true);
    setError('');
    const v = form.getValues();
    try {
      const reply = await callServer<Reply>('register-for-exam', {
        exam_id: exam.id,
        ...v,
        full_name: v.full_name.trim(),
        email: v.email.trim(),
        gender: v.gender.toLowerCase(),
        address: v.address || null,
        pincode: v.pincode || null,
        academic_year: v.academic_year || null,
        percentage: v.percentage ? parseFloat(v.percentage) : null,
        photo_url: v.photo_url || null,
        signature_url: v.signature_url || null,
      }, 'You could not be registered. Please try again.');
      if (!reply?.registration_id) throw new Error('You could not be registered. Please try again.');
      if (!fee || reply.payment_required === false) return setDone(reply);
      navigate(`/registration-payment/${reply.registration_id}`, {
        state: {
          registration: {
            id: reply.registration_id,
            registration_number: reply.registration_number,
            payment_status: 'pending',
            payment_amount: reply.payment_amount ?? fee,
            exam: { exam_name: exam.exam_name, exam_date: exam.exam_date },
            profile: { full_name: v.full_name },
          },
        },
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'You could not be registered. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Panel size="wide" title={exam.exam_name} intro={`${longDate(exam.exam_date)}, ${clock(exam.exam_time)}`}>
      <ol className="relative mb-8 flex gap-x-5 border-b text-sm sm:gap-x-8">
        {steps.map((name, i) => (
          <li key={name} aria-current={i === step ? 'step' : undefined}
            className={cn('-mb-px border-b-2 pb-3', i === step ? 'border-transparent font-semibold' : 'border-transparent text-muted-foreground')}>
            {i + 1}. {name}
          </li>
        ))}
        <GoldBar at={step} side="bottom" />
      </ol>
      <div key={step} className="arrive-self">
      {step === 0 && <DetailsForm form={form} onNext={() => setStep(1)} />}
      {pictures && step === 1 && (
        <Uploads form={form} examId={exam.id} photo={!!exam.photo_required} signature={!!exam.signature_required} onBack={() => setStep(0)} onNext={() => setStep(2)} />
      )}
      {step === steps.length - 1 && step > 0 && (
        <Review form={form} fee={fee} studentFee={exam.app_student_fee ?? undefined} submitting={submitting} error={error}
          onBack={() => setStep(step - 1)} onSubmit={submit} />
      )}
      </div>
    </Panel>
  );
}
