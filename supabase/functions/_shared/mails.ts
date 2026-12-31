import { escapeHtml } from './auth.ts';
import { siteUrl } from './site.ts';
import { duration, facts, inWords, secondLook, standing, type WarningLine } from './warningText.ts';

/** Every email the portal sends. One look, one place to change the wording and contact details. */

export const CENTRE = {
  name: 'RKB Teja Coaching Center',
  phone: '9640140444',
  address: '17-10-714 Vidyanagar, 3rd Line, Guntur - 522007, Andhra Pradesh',
};

export interface MailExam { id: string; exam_name: string; exam_date?: string | null; exam_time?: string | null; duration_minutes?: number | null }
export interface MailPerson { name: string; email: string; registrationNumber?: string | null }
export interface Mail { subject: string; html: string }

const e = escapeHtml;
const INK = '#1c1f23', MUTED = '#6b7078', LINE = '#e6e4df', GOLD = '#b45309';

// One line only: long lines broken by hand come out with stray "=20" in some mail apps.
const p = (html: string) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:${INK}">${html}</p>`;
const heading = (text: string) => `<p style="margin:24px 0 8px;font-size:13px;font-weight:700;color:${GOLD}">${e(text)}</p>`;
const rows = (list: [string, unknown][]) =>
  `<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 20px">${list
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => `<tr><td style="padding:9px 12px 9px 0;border-bottom:1px solid ${LINE};font-size:14px;color:${MUTED};width:38%;vertical-align:top">${e(k)}</td><td style="padding:9px 0;border-bottom:1px solid ${LINE};font-size:14px;font-weight:600;color:${INK}">${e(v)}</td></tr>`)
    .join('')}</table>`;
const points = (list: string[]) => `<ul style="margin:0 0 20px;padding-left:18px;font-size:14px;line-height:1.7;color:${INK}">${list.map((x) => `<li>${x}</li>`).join('')}</ul>`;
const button = (label: string, url: string) =>
  `<p style="margin:0 0 24px"><a href="${e(url)}" style="display:inline-block;background:${INK};color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:4px;font-size:14px;font-weight:600">${e(label)}</a></p>`;

function layout(title: string, person: MailPerson, body: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0;background:#f5f4f1;font-family:Arial,Helvetica,sans-serif"><table width="100%" cellpadding="0" cellspacing="0" style="background:#f5f4f1"><tr><td align="center" style="padding:24px 12px"><table width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#ffffff;border:1px solid ${LINE}"><tr><td style="padding:18px 28px;background:${INK};border-bottom:3px solid ${GOLD};color:#ffffff;font-size:15px;font-weight:700">${e(CENTRE.name)}</td></tr><tr><td style="padding:28px"><h1 style="margin:0 0 20px;font-size:21px;line-height:1.3;color:${INK}">${e(title)}</h1>${p(`Dear ${e(person.name || 'Student')},`)}${body}${p(`Regards,<br>${e(CENTRE.name)}`)}</td></tr><tr><td style="padding:16px 28px;border-top:1px solid ${LINE};font-size:12px;line-height:1.6;color:${MUTED}">Need help? Call ${e(CENTRE.phone)}.<br>${e(CENTRE.address)}<br>This is an automatic email, please do not reply.</td></tr></table></td></tr></table></body></html>`;
}

export function examDate(value?: string | null): string {
  const d = value ? new Date(`${String(value).slice(0, 10)}T00:00:00Z`) : null;
  if (!d || isNaN(d.getTime())) return 'To be announced';
  return d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function examTime(value?: string | null): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(value || '');
  if (!m) return 'To be announced';
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}

const examRows = (exam: MailExam, person: MailPerson): [string, unknown][] => [
  ['Exam', exam.exam_name],
  ['Date', examDate(exam.exam_date)],
  ['Time', examTime(exam.exam_time)],
  ['Duration', exam.duration_minutes ? `${exam.duration_minutes} minutes` : null],
  ['Registration number', person.registrationNumber],
];

/** How to get in, for a student who may write the exam. */
const loginPart = (exam: MailExam, person: MailPerson, password?: string | null) =>
  heading('Your exam login') +
  rows([
    ['Website', siteUrl().replace(/^https?:\/\//, '')],
    ['Email', person.email],
    ['Password', password || 'Your date of birth as DDMMYY (7 July 2007 is 070707)'],
  ]) +
  button('Download hall ticket', `${siteUrl()}/exam/${exam.id}/hall-ticket`) +
  heading('On the exam day') +
  points([
    'Use a laptop or desktop computer with a working camera and microphone.',
    'Be at your computer 15 minutes before the exam. The login opens at the exam time.',
    'Sit alone in a quiet, well-lit room and keep phones away.',
  ]);

export const registrationReceived = (person: MailPerson, exam: MailExam, o: { fee?: number; registrationId: string }): Mail => ({
  subject: `Registration received: ${exam.exam_name}`,
  html: layout('We have received your registration', person,
    (o.fee
      ? p(`Your registration for <strong>${e(exam.exam_name)}</strong> is saved. Please pay the exam fee of <strong>₹${e(o.fee)}</strong> to continue. If you have already paid, ignore this step.`)
      : p(`Your registration for <strong>${e(exam.exam_name)}</strong> is saved. We will check your details and email you when it is approved.`)) +
    rows(examRows(exam, person)) +
    (o.fee ? button('Pay exam fee', `${siteUrl()}/registration-payment/${o.registrationId}`) : '') +
    p(`Your exam login details will be sent to this email address after ${o.fee ? 'your payment is received and your registration is approved' : 'approval'}.`)),
});

export const paymentReceived = (person: MailPerson, exam: MailExam, o: { amount: unknown; transactionId?: string | null; approved: boolean; password?: string | null }): Mail => ({
  subject: o.approved ? `Payment received, registration approved: ${exam.exam_name}` : `Payment received: ${exam.exam_name}`,
  html: layout(o.approved ? 'Payment received. You are registered.' : 'Payment received', person,
    p(`We have received your payment for <strong>${e(exam.exam_name)}</strong>.${o.approved ? ' Your registration is approved.' : ''}`) +
    rows([['Amount paid', `₹${o.amount ?? 0}`], ['Transaction ID', o.transactionId], ...examRows(exam, person)]) +
    (o.approved ? loginPart(exam, person, o.password) : p('We will check your registration next. Your exam login details will be sent to this email address once it is approved.'))),
});

export const registrationApproved = (person: MailPerson, exam: MailExam, password?: string | null): Mail => ({
  subject: `Registration approved: ${exam.exam_name}`,
  html: layout('Your registration is approved', person,
    p(`You can now write <strong>${e(exam.exam_name)}</strong>. Please keep this email, it has your login details.`) +
    rows(examRows(exam, person)) + loginPart(exam, person, password)),
});

export const examReminder = (person: MailPerson, exam: MailExam, when: 'tomorrow' | 'soon', password?: string | null): Mail => ({
  subject: when === 'tomorrow' ? `Reminder: ${exam.exam_name} is tomorrow` : `Reminder: ${exam.exam_name}, ${examDate(exam.exam_date)}`,
  html: layout(when === 'tomorrow' ? 'Your exam is tomorrow' : 'Exam reminder', person,
    p(`This is a reminder for <strong>${e(exam.exam_name)}</strong>. Please check your camera, microphone and internet connection before the exam.`) +
    rows(examRows(exam, person)) + loginPart(exam, person, password)),
});

export const resultPublished = (person: MailPerson, exam: MailExam, r: { marks: unknown; total: unknown; rank?: number | null; passed?: boolean | null; attached: boolean }): Mail => ({
  subject: `Results published: ${exam.exam_name}`,
  html: layout('Your result is published', person,
    p(`The results of <strong>${e(exam.exam_name)}</strong> are published.`) +
    rows([
      ['Registration number', person.registrationNumber],
      ['Marks', `${r.marks} out of ${r.total ?? '-'}`],
      ['Rank', r.rank],
      ['Result', r.passed === true ? 'Passed' : r.passed === false ? 'Not passed' : null],
    ]) +
    (r.attached ? p('Your detailed scorecard is attached.') : '') +
    button('View full result', `${siteUrl()}/results`) +
    p('Log in with the same email and password you used for the exam.')),
});

/** One warning in the report. */
export interface ReportLine { title: string; time: string; line: WarningLine; /** Where to find the video. */ video: string; files: string[]; cid?: string }
export interface Report {
  student: string; number?: string | null; exam: MailExam; finished: string; counted: number; max: number; outside: number;
  cards: ReportLine[];
  /** Only in the first mail about a student: what is noted without a video. */
  notes: { time: string; line: WarningLine }[];
  first: boolean; more: boolean;
}
const card = ({ title, time, line, video, files, cid }: ReportLine) => {
  const counted = line.counted !== false && !line.cancelled, second = secondLook(line);
  const small = (html: string) => `<p style="margin:0 0 4px;font-size:13px;line-height:1.5;color:${MUTED}">${html}</p>`;
  return `<table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px;border:1px solid ${LINE};border-left:4px solid ${counted ? '#b42318' : GOLD}"><tr><td style="padding:14px 16px">` +
    `<p style="margin:0 0 2px;font-size:12px;color:${MUTED}">${e(title)} &middot; ${e(time)} &middot; <strong style="color:${counted ? '#b42318' : MUTED}">${e(standing(line))}</strong></p>` +
    `<p style="margin:0 0 6px;font-size:16px;font-weight:700;color:${INK}">${e(line.type)}</p>` +
    `<p style="margin:0 0 8px;font-size:14px;line-height:1.5;color:${INK}">${e(inWords(line.type))}</p>` +
    facts(line).map((f) => small(e(f))).join('') + (second ? small(`<strong>${e(second)}</strong>`) : '') +
    (cid ? `<p style="margin:10px 0 0"><img src="cid:${e(cid)}" alt="Picture of this warning" width="320" style="display:block;max-width:100%;height:auto;border:1px solid ${LINE}"></p>` : '') +
    `<p style="margin:10px 0 0;font-size:13px;line-height:1.5;color:${INK}">${files.length ? `Attached: ${files.map(e).join('<br>Attached: ')}` : e(video)}</p></td></tr></table>`;
};

/** Everything about the warnings of one student, for the admins. The videos are attached. */
export const warningReport = (o: Report): Mail => {
  const videos = o.cards.filter((c) => c.files.length).length;
  return {
    subject: `${o.first ? 'Warnings' : 'More warning videos'}: ${o.student}, ${o.exam.exam_name}`,
    html: layout(`Warnings of ${o.student}`, { name: 'Teacher', email: '' },
      p(`${o.student ? `<strong>${e(o.student)}</strong> has ` : ''}${o.counted} counted warning${o.counted === 1 ? '' : 's'} (${o.max} allowed). The videos of ${videos} moment${videos === 1 ? '' : 's'} are attached. They are now deleted from the portal, so <strong>this mail is the only copy</strong>.${o.more ? ' More videos of this student follow in the next mail.' : ''}`) +
      rows([['Student', o.student], ['Registration number', o.number], ['Exam', o.exam.exam_name], ['Date', examDate(o.exam.exam_date)], ['Exam ended', o.finished], ['Warnings counted', `${o.counted} of ${o.max}`], ['Time outside the exam', o.outside ? duration(o.outside) : null]]) +
      heading(o.first ? 'Each warning' : 'Warnings with a video in this mail') + o.cards.map(card).join('') +
      (o.notes.length ? heading('Also noted, without a video') + rows(o.notes.map(({ time, line }) => [time, [line.type, ...facts(line), ...(line.cancelled ? [standing(line)] : [])].join(', ')])) : '') +
      p('A camera can be wrong. Please look at the picture or the video before you decide anything.') +
      button('Open the live exam page', `${siteUrl()}/admin/exams/${o.exam.id}/monitoring`)),
  };
};

/** For a new admin. The password only opens the page where an own one is chosen. */
export const adminInvite = (email: string, password: string, days: number): Mail => ({
  subject: 'You can now use the RKB exam portal as an admin',
  html: layout('You are invited as an admin', { name: email.split('@')[0], email },
    p('You can now help to run the exams of our centre. Log in with these details. You then choose your own password, and after that the admin pages open.') +
    rows([['Website', `${siteUrl().replace(/^https?:\/\//, '')}/admin/login`], ['Email', email], ['First password', password]]) +
    button('Log in', `${siteUrl()}/admin/login`) +
    p(`The first password works for ${days} days. If you did not expect this email, please ignore it.`)),
});
