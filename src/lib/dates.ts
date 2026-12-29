/** Exam dates and times are always India time, whatever the computer's own clock is set to. */
const ZONE = 'Asia/Kolkata';

/** "2027-01-05" + "10:00" as a moment in time. */
export const examStart = (date: string, time?: string | null) => new Date(`${date.slice(0, 10)}T${(time || '00:00').slice(0, 5)}:00+05:30`);

export const examEnd = (exam: { exam_date: string; exam_time: string; duration_minutes: number }) =>
  new Date(examStart(exam.exam_date, exam.exam_time).getTime() + exam.duration_minutes * 60000);

/** The day of a moment in India, as YYYY-MM-DD. */
export const indiaDay = (moment: string | Date) => new Date(moment).toLocaleDateString('en-CA', { timeZone: ZONE });

const show = (value: string | Date, options: Intl.DateTimeFormatOptions) => {
  const d = typeof value === 'string' && value.length === 10 ? examStart(value) : new Date(value);
  return isNaN(d.getTime()) ? '-' : d.toLocaleString('en-IN', { timeZone: ZONE, ...options });
};

/** 5 Jan 2027 */
export const shortDate = (value?: string | Date | null) => (value ? show(value, { day: 'numeric', month: 'short', year: 'numeric' }) : '-');

/** Tuesday, 5 January 2027 */
export const longDate = (value?: string | Date | null) => (value ? show(value, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '-');

/** 5 Jan 2027, 10:30 am */
export const dateTime = (value?: string | Date | null) =>
  value ? show(value, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '-';

export const dayAndMonth = (value: string) => ({ day: show(value, { day: '2-digit' }), month: show(value, { month: 'short' }) });

/** "14:30:00" as 2:30 pm */
export const clock = (time?: string | null) => (time ? show(examStart('2027-01-01', time), { hour: 'numeric', minute: '2-digit' }) : '-');

/** 180 as 3 hours */
export const duration = (minutes: number) => {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return [h ? `${h} hour${h > 1 ? 's' : ''}` : '', m || !h ? `${m} minutes` : ''].filter(Boolean).join(' ');
};
