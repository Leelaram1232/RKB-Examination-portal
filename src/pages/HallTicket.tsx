import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Loader2, Printer } from 'lucide-react';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { invokeExternalFunction } from '@/lib/supabase';
import logo from '@/assets/logo.jpg';

interface Ticket {
  registration_number: string;
  full_name: string;
  date_of_birth: string | null;
  gender: string | null;
  class: string | null;
  school_name: string | null;
  city: string | null;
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

const DEFAULT_RULES = [
  'Log in at least 15 minutes before the exam start time using your registered email and date of birth (DDMMYY).',
  'Use a laptop/desktop with a working webcam and microphone and a stable internet connection.',
  'Sit alone in a quiet, well-lit room. Your face must stay visible to the camera throughout.',
  'Mobile phones, books, notes and other people are not allowed. The exam is monitored automatically.',
  'Do not switch tabs, exit full screen or open other applications. Repeated violations may end your exam.',
  'Keep this hall ticket ready; you may be asked for your registration number.',
];

export default function HallTicket() {
  const { examId } = useParams<{ examId: string }>();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<{ ticket: Ticket; exam: ExamInfo } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const { data: res, error: err } = await invokeExternalFunction<{ success: boolean; error?: string; ticket: Ticket; exam: ExamInfo }>(
        'hall-ticket',
        { exam_id: examId, email: email.trim(), password: password.trim() },
      );
      if (err || !res?.success) throw new Error(res?.error || err?.message || 'Could not load hall ticket');
      setData({ ticket: res.ticket, exam: res.exam });
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : 'Could not load hall ticket');
    } finally {
      setLoading(false);
    }
  };

  if (!data) {
    return (
      <PublicLayout>
        <div className="container max-w-md mx-auto px-4 py-12">
          <Card>
            <CardHeader>
              <CardTitle>Download Hall Ticket</CardTitle>
              <CardDescription>Use the email you registered with and your date of birth (DDMMYY) or the password from your approval email.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={submit} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="ht-email">Email</Label>
                  <Input id="ht-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ht-pass">Date of birth (DDMMYY) or password</Label>
                  <Input id="ht-pass" type="password" required maxLength={64} value={password} onChange={(e) => setPassword(e.target.value)} />
                </div>
                {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading && <Loader2 className="w-4 h-4 mr-2 animate-spin" />} Get Hall Ticket
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </PublicLayout>
    );
  }

  const { ticket: t, exam } = data;
  const examDate = (() => {
    try {
      return new Date(exam.exam_date).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    } catch {
      return exam.exam_date;
    }
  })();
  const rules = exam.instructions?.trim()
    ? exam.instructions.split(/\n+/).map((l) => l.replace(/^[-•*\d.)\s]+/, '').trim()).filter(Boolean)
    : DEFAULT_RULES;

  return (
    <PublicLayout>
      <div className="container max-w-3xl mx-auto px-4 py-8">
        <div className="flex justify-end mb-4 print:hidden">
          <Button onClick={() => window.print()}>
            <Printer className="w-4 h-4 mr-2" /> Print / Save as PDF
          </Button>
        </div>

        <article id="hall-ticket" className="bg-white text-black border-2 border-[#1e3a5f] rounded-lg overflow-hidden">
          <header className="flex items-center gap-4 bg-[#1e3a5f] text-white px-6 py-4">
            <img src={logo} alt="RKB logo" className="w-14 h-14 rounded bg-white object-contain" />
            <div>
              <p className="text-xs uppercase tracking-wider opacity-80">Hall Ticket / Admit Card</p>
              <h1 className="text-xl font-bold leading-tight">{exam.exam_name}</h1>
              <p className="text-sm opacity-90">Exam code: {exam.exam_code}</p>
            </div>
          </header>

          <div className="p-6 grid grid-cols-[1fr_auto] gap-6">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-gray-600">Registration No.</dt>
              <dd className="font-mono font-bold text-lg">{t.registration_number}</dd>
              <dt className="text-gray-600">Candidate name</dt>
              <dd className="font-semibold uppercase">{t.full_name}</dd>
              {t.date_of_birth && (<><dt className="text-gray-600">Date of birth</dt><dd>{t.date_of_birth}</dd></>)}
              {t.gender && (<><dt className="text-gray-600">Gender</dt><dd className="capitalize">{t.gender}</dd></>)}
              {t.class && (<><dt className="text-gray-600">Class</dt><dd>{t.class}</dd></>)}
              {t.school_name && (<><dt className="text-gray-600">School</dt><dd>{t.school_name}</dd></>)}
              {t.city && (<><dt className="text-gray-600">City</dt><dd>{t.city}</dd></>)}
              <dt className="text-gray-600">Exam date</dt>
              <dd className="font-semibold">{examDate}</dd>
              <dt className="text-gray-600">Start time</dt>
              <dd className="font-semibold">{exam.exam_time}</dd>
              <dt className="text-gray-600">Duration</dt>
              <dd>{exam.duration_minutes} minutes · {exam.total_marks} marks</dd>
              <dt className="text-gray-600">Mode</dt>
              <dd>Online, AI-proctored</dd>
            </dl>

            <div className="flex flex-col items-center gap-3">
              <div className="w-32 h-40 border border-gray-400 bg-gray-50 flex items-center justify-center overflow-hidden">
                {t.photo_url ? <img src={t.photo_url} alt="Candidate photograph" className="w-full h-full object-cover" /> : <span className="text-xs text-gray-500">Photo</span>}
              </div>
              <div className="w-32 h-12 border border-gray-400 bg-gray-50 flex items-center justify-center overflow-hidden">
                {t.signature_url ? <img src={t.signature_url} alt="Candidate signature" className="max-w-full max-h-full object-contain" /> : <span className="text-xs text-gray-500">Signature</span>}
              </div>
            </div>
          </div>

          <section className="px-6 pb-6">
            <h2 className="font-semibold border-b border-gray-300 pb-1 mb-2">Instructions to the candidate</h2>
            <ol className="list-decimal pl-5 space-y-1 text-sm">
              {rules.map((r, i) => <li key={i}>{r}</li>)}
            </ol>
          </section>

          <footer className="px-6 py-3 border-t border-gray-300 text-xs text-gray-600 flex justify-between">
            <span>Generated {new Date().toLocaleString('en-IN')}</span>
            <span>Verify at {window.location.host}</span>
          </footer>
        </article>
      </div>

      <style>{`
        @media print {
          @page { size: A4; margin: 12mm; }
          header, footer, nav { }
          body * { visibility: hidden; }
          #hall-ticket, #hall-ticket * { visibility: visible; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          #hall-ticket { position: absolute; left: 0; top: 0; width: 100%; }
        }
      `}</style>
    </PublicLayout>
  );
}
