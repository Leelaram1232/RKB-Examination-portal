// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- untyped JSON from Supabase */
import { sendEmail } from './mailer.ts';
import { examReminder, paymentReceived, registrationApproved, registrationReceived, type Mail } from './mails.ts';

export type RegistrationMail = 'registration_received' | 'payment_success' | 'registration_approved' | 'exam_reminder';
export interface MailOutcome { success: boolean; skipped?: boolean; error?: string }

/**
 * One email about one registration, with what is true in the database now.
 * A payment is reported by both Cashfree's page and its webhook, often in the same second:
 * the first one marks the email as sent, so the student gets it once.
 */
export async function sendRegistrationMail(db: any, registrationId: string, type: RegistrationMail, force = false): Promise<MailOutcome> {
  const { data: reg } = await db.from('registrations')
    .select('id, registration_number, exam_id, student_id, payment_amount, transaction_id, exam_password, payment_status, approval_status')
    .eq('id', registrationId).maybeSingle();
  if (!reg) return { success: false, error: 'Registration not found' };

  const [{ data: profile }, { data: exam }] = await Promise.all([
    db.from('profiles').select('full_name, email').eq('id', reg.student_id).maybeSingle(),
    db.from('exams').select('id, exam_name, exam_date, exam_time, duration_minutes').eq('id', reg.exam_id).maybeSingle(),
  ]);
  if (!exam) return { success: false, error: 'Exam not found' };
  // Students added by the RKB app have no email here. The app writes to them.
  if (!profile?.email) return { success: false, skipped: true, error: 'This student has no email address' };

  const person = { name: profile.full_name, email: profile.email, registrationNumber: reg.registration_number };
  const approved = reg.approval_status === 'approved';
  if (type === 'payment_success' && reg.payment_status !== 'completed') return { success: false, error: 'Payment is not completed' };
  if (type === 'registration_approved' && !approved) return { success: false, error: 'Registration is not approved' };

  let mail: Mail;
  if (type === 'registration_received') {
    const fee = reg.payment_status === 'pending' ? Number(reg.payment_amount) || 0 : 0;
    mail = registrationReceived(person, exam, { fee, registrationId });
  } else if (type === 'payment_success') {
    mail = paymentReceived(person, exam, { amount: reg.payment_amount, transactionId: reg.transaction_id, approved, password: reg.exam_password });
  } else if (type === 'registration_approved') {
    mail = registrationApproved(person, exam, reg.exam_password);
  } else {
    mail = examReminder(person, exam, 'soon', reg.exam_password);
  }

  const mark = (set: Record<string, boolean>) => db.from('registrations').update(set).eq('id', registrationId);
  const once = type === 'payment_success' && !force;
  if (once) {
    const { data: claimed, error } = await mark({ email_sent_payment: true }).not('email_sent_payment', 'is', true).select('id');
    if (error) return { success: false, error: error.message };
    if (!claimed?.length) return { success: false, skipped: true, error: 'Email already sent' };
  }

  let failure = '';
  const ok = await sendEmail(person.email, mail.subject, mail.html).catch((e: any) => { failure = e?.message || ''; return false; });
  if (!ok) {
    if (once) await mark({ email_sent_payment: false });
    return { success: false, error: failure || 'The email could not be sent' };
  }
  if (type === 'registration_approved' || (type === 'payment_success' && approved)) await mark({ email_sent_approval: true });
  if (type === 'payment_success' && force) await mark({ email_sent_payment: true });
  return { success: true };
}
