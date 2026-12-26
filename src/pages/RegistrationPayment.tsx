import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Details } from '@/components/Details';
import { Loading } from '@/components/Loading';
import { Panel } from '@/components/layout/Panel';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { useCashfree } from '@/hooks/useCashfree';
import { longDate } from '@/lib/dates';
import { callServer } from '@/lib/supabase';

interface Registration {
  id: string;
  registration_number: string | null;
  payment_status: string | null;
  payment_amount: number | null;
  exam: { exam_name: string; exam_date: string } | null;
  profile: { full_name: string } | null;
}

/** Opened after registering, from the link in the registration email, and from the RKB app. */
export default function RegistrationPayment() {
  const { registrationId } = useParams<{ registrationId: string }>();
  const passed = useLocation().state?.registration as Registration | undefined;
  const [registration, setRegistration] = useState<Registration | null | undefined>(passed);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { isLoaded, loadError, checkout } = useCashfree();

  useEffect(() => {
    if (passed) return;
    callServer('create-cashfree-order', { registration_id: registrationId, details: true })
      .then((reply) => setRegistration(reply?.registration ?? null))
      .catch((e: Error) => {
        setError(e.message);
        setRegistration(null);
      });
  }, [registrationId, passed]);

  if (registration === undefined) return <PublicLayout><Loading /></PublicLayout>;
  const home = <Button asChild variant="outline"><Link to="/">All exams</Link></Button>;
  if (!registration) return <Panel title="Payment page not opened" intro={error || 'This registration was not found.'}>{home}</Panel>;

  const rows: [string, string | null | undefined][] = [
    ['Name', registration.profile?.full_name],
    ['Registration number', registration.registration_number],
    ['Exam', registration.exam?.exam_name],
    ['Date', registration.exam ? longDate(registration.exam.exam_date) : null],
  ];
  if (['completed', 'success', 'not_required'].includes(registration.payment_status ?? '')) {
    return (
      <Panel title="Nothing to pay" intro="The fee for this registration is already settled.">
        <Details rows={rows} className="mb-6" />
        {home}
      </Panel>
    );
  }

  const pay = async () => {
    setBusy(true);
    setError('');
    try {
      const order = await callServer('create-cashfree-order', { registration_id: registration.id, return_origin: window.location.origin }, 'The payment could not be started. Please try again.');
      if (!order?.payment_session_id) throw new Error('The payment could not be started. Please try again.');
      await checkout({ paymentSessionId: order.payment_session_id, redirectTarget: '_self' }, order.environment === 'sandbox' ? 'sandbox' : 'production');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The payment could not be started. Please try again.');
      setBusy(false);
    }
  };

  const amount = `₹${Number(registration.payment_amount ?? 0).toLocaleString('en-IN')}`;
  return (
    <Panel title="Pay the exam fee" intro="Your registration is saved. It is complete when the fee is paid.">
      <Details rows={rows} />
      <p className="my-6 flex items-baseline justify-between text-lg font-semibold">To pay <span>{amount}</span></p>
      {(error || loadError) && (
        <p className="mb-4 text-sm font-medium text-destructive" role="alert">{error || 'The payment page could not be loaded. Check your internet and reload this page.'}</p>
      )}
      <Button size="lg" className="w-full" onClick={pay} disabled={busy || !isLoaded}>{busy ? 'Opening the payment page...' : `Pay ${amount}`}</Button>
      <p className="mt-3 text-sm text-muted-foreground">
        UPI, card, net banking or wallet, handled by Cashfree. See our <Link to="/refund-policy" className="underline underline-offset-4">refund policy</Link>.
      </p>
    </Panel>
  );
}
