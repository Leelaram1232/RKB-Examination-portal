import { printPage } from '@/lib/androidApp';
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Details } from '@/components/Details';
import { Loading } from '@/components/Loading';
import { Panel } from '@/components/layout/Panel';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { CENTRE } from '@/lib/centre';
import { dateTime, longDate } from '@/lib/dates';
import { callServer } from '@/lib/supabase';

interface Reply {
  payment_status?: string;
  order_id?: string | null;
  order_amount?: number | null;
  registration?: {
    registration_number: string | null;
    payment_amount: number | null;
    payment_time: string | null;
    transaction_id: string | null;
    approval_status?: string | null;
    /** app_student_id is set when the RKB app added this student. */
    profiles: { full_name: string; email: string | null; app_student_id?: string | null } | null;
    exams: { exam_name: string; exam_date: string } | null;
  } | null;
}

/** Cashfree sends the student here after paying. */
export default function PaymentStatus() {
  const [params] = useSearchParams();
  const orderId = params.get('order_id'), registrationId = params.get('registration_id');
  const [reply, setReply] = useState<Reply | null>(null);
  const [checking, setChecking] = useState(true);

  const check = useCallback(async () => {
    setChecking(true);
    // When the check itself fails the payment may still be fine, so it is never shown as failed.
    setReply(await callServer<Reply>('verify-payment', { order_id: orderId, registration_id: registrationId }).catch(() => ({ payment_status: 'pending' })));
    setChecking(false);
  }, [orderId, registrationId]);

  useEffect(() => {
    if (orderId || registrationId) void check();
  }, [check, orderId, registrationId]);

  const home = <Button asChild variant="outline"><Link to="/">All exams</Link></Button>;
  if (!orderId && !registrationId) return <Panel title="No payment to show" intro="Open this page from your payment.">{home}</Panel>;
  if (!reply) return <PublicLayout><Loading label="Checking your payment" /></PublicLayout>;

  const { registration } = reply;
  if (reply.payment_status === 'completed') {
    const approved = registration?.approval_status === 'approved';
    return (
      <Panel done title="Payment received" intro={registration?.exams ? `Your fee for ${registration.exams.exam_name} is paid.` : undefined}>
        <Details rows={[
          ['Registration number', registration?.registration_number],
          ['Name', registration?.profiles?.full_name],
          ['Exam date', registration?.exams ? longDate(registration.exams.exam_date) : null],
          ['Amount paid', `₹${Number(registration?.payment_amount || reply.order_amount || 0).toLocaleString('en-IN')}`],
          ['Paid on', registration?.payment_time ? dateTime(registration.payment_time) : null],
          ['Transaction ID', registration?.transaction_id],
          ['Order ID', reply.order_id],
        ]} />
        <p className="my-6 text-sm">
          {registration?.profiles?.app_student_id
            ? 'At the exam time, open Tests in the RKB app or its website on a laptop or desktop and press Start Exam.'
            : approved
              ? `You are registered. We have sent your login details to ${registration?.profiles?.email || 'your email'}.`
              : `We check your registration next. When you are approved, we send your login details to ${registration?.profiles?.email || 'your email'}.`}
        </p>
        <div className="no-print flex flex-wrap gap-3">
          <Button onClick={() => printPage('Receipt')}>Print receipt</Button>
          {home}
        </div>
      </Panel>
    );
  }

  const failed = reply.payment_status === 'failed';
  return (
    <Panel
      title={failed ? 'Payment not completed' : 'We are waiting for your payment'}
      intro={failed
        ? 'Your bank or UPI app did not complete the payment.'
        : 'If you have paid, do not pay again. It can take a few minutes until the bank confirms it.'}
    >
      <div className="flex flex-wrap gap-3">
        {failed && registrationId && <Button asChild><Link to={`/registration-payment/${registrationId}`}>Pay again</Link></Button>}
        <Button variant={failed ? 'outline' : 'default'} onClick={() => void check()} disabled={checking}>{checking ? 'Checking...' : 'Check again'}</Button>
        {home}
      </div>
      <p className="mt-6 text-sm text-muted-foreground">Money taken but still not shown here? Call {CENTRE.phone}{reply.order_id ? ` and give this order ID: ${reply.order_id}` : ''}.</p>
    </Panel>
  );
}
