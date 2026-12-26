import { Button } from '@/components/ui/button';
import { Details } from '@/components/Details';
import { StorageImage } from '@/lib/storageUrl';
import { longDate } from '@/lib/dates';
import type { RegistrationForm } from './registration';

interface Props {
  form: RegistrationForm;
  /** 0 for a free exam. */
  fee: number;
  /** What RKB app students pay, when it is less. */
  studentFee?: number;
  submitting: boolean;
  error: string;
  onBack: () => void;
  onSubmit: () => void;
}

export function Review({ form, fee, studentFee, submitting, error, onBack, onSubmit }: Props) {
  const v = form.getValues();
  return (
    <div className="space-y-8">
      <Details rows={[
        ['Name', v.full_name],
        ['Date of birth', longDate(v.date_of_birth)],
        ['Email', v.email],
        ['Mobile', v.mobile],
        ['Class', [v.class, v.board].join(', ')],
        ['School or college', v.school_name],
        ['Address', [v.address, v.city, v.state, v.pincode].filter(Boolean).join(', ')],
      ]} />

      {(v.photo_url || v.signature_url) && (
        <div className="flex items-end gap-6">
          {v.photo_url && <StorageImage src={v.photo_url} alt="Your photo" className="h-28 w-24 rounded border object-cover" />}
          {v.signature_url && <StorageImage src={v.signature_url} alt="Your signature" className="h-14 w-36 rounded border bg-white object-contain p-1" />}
        </div>
      )}

      {fee > 0 && (
        <div>
          <p className="flex items-baseline justify-between text-lg font-semibold">Exam fee <span>₹{fee.toLocaleString('en-IN')}</span></p>
          <p className="mt-1 text-sm text-muted-foreground">Pay on the next page by UPI, card, net banking or wallet. You are registered when the payment is received.</p>
          {studentFee !== undefined && studentFee < fee && (
            <p className="mt-4 rounded-md border border-gold bg-gold/10 px-4 py-3 text-sm">
              <strong>RKB app student?</strong> {studentFee ? `You pay only ₹${studentFee}.` : 'You pay nothing.'} Use the same email and mobile number as in the
              RKB app. We check them when you continue.
            </p>
          )}
        </div>
      )}

      {error && <p className="text-sm font-medium text-destructive" role="alert">{error}</p>}
      <div className="flex justify-between gap-3">
        <Button type="button" variant="outline" size="lg" onClick={onBack} disabled={submitting}>Back</Button>
        <Button type="button" size="lg" onClick={onSubmit} disabled={submitting}>
          {submitting ? 'Please wait...' : fee > 0 ? 'Continue to payment' : 'Register'}
        </Button>
      </div>
    </div>
  );
}
