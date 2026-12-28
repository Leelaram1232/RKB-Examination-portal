import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Download, Loader2, AlertTriangle } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { supabase } from '@/integrations/supabase/client';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { analyzeItems, scoreHistogram, type AAnswer, type AQuestion, type ItemStats, type Flag } from '@/lib/questionAnalytics';
import { judgeAnswer } from '../../../supabase/functions/_shared/scoring';
import { downloadCsv } from '@/lib/downloadCsv';
import { Figures } from '@/components/admin/Figures';

const PAGE = 1000;

/** Fetch every row (PostgREST caps responses at 1000 rows). */
async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < PAGE) return out;
  }
}

const FLAG_LABEL: Record<Flag, { text: string; cls: string }> = {
  key_suspect: { text: 'Check answer key', cls: 'bg-destructive/10 text-destructive border-destructive/40' },
  too_hard: { text: 'Very hard', cls: 'bg-warning/10 text-warning border-warning/40' },
  too_easy: { text: 'Very easy', cls: 'bg-muted text-foreground border-border' },
  weak_discrimination: { text: 'Weak discrimination', cls: 'bg-muted text-muted-foreground border-border' },
};

const pct = (n: number) => `${Math.round(n * 100)}%`;

export default function QuestionAnalytics() {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [examName, setExamName] = useState('');
  const [totalMarks, setTotalMarks] = useState(0);
  const [items, setItems] = useState<ItemStats[]>([]);
  const [scores, setScores] = useState<number[]>([]);
  const [sections, setSections] = useState<{ name: string; avg: number; max: number }[]>([]);
  const [onlyFlagged, setOnlyFlagged] = useState(false);

  useEffect(() => {
    if (!examId) return;
    (async () => {
      try {
        const { data: exam, error: examErr } = await supabase.from('exams').select('exam_name, total_marks').eq('id', examId).single();
        if (examErr) throw new Error(examErr.message);
        setExamName(exam.exam_name);
        setTotalMarks(Number(exam.total_marks) || 0);

        const [questions, results] = await Promise.all([
          fetchAll<AQuestion>((a, b) =>
            supabase.from('questions').select('id, question_number, section_name, question_type, correct_option, correct_answer').eq('exam_id', examId).order('question_number').range(a, b) as never),
          fetchAll<{ session_id: string; obtained_marks: number; section_wise_scores: Record<string, { marks: number; total_marks: number }> | null }>((a, b) =>
            supabase.from('results').select('session_id, obtained_marks, section_wise_scores').eq('exam_id', examId).range(a, b) as never),
        ]);

        // Answers in session batches to keep URLs short
        const answers: AAnswer[] = [];
        const ids = results.map((r) => r.session_id);
        for (let i = 0; i < ids.length; i += 100) {
          const chunk = ids.slice(i, i + 100);
          answers.push(...(await fetchAll<AAnswer>((a, b) =>
            supabase.from('student_answers').select('session_id, question_id, selected_option, text_answer').in('session_id', chunk).range(a, b) as never)));
        }

        const isCorrect = (q: AQuestion, a: AAnswer | undefined) =>
          judgeAnswer(q, a).status === 'correct';

        setItems(analyzeItems(questions, answers, results, isCorrect).items);
        setScores(results.map((r) => Number(r.obtained_marks) || 0));

        const agg = new Map<string, { sum: number; n: number; max: number }>();
        for (const r of results) {
          for (const [name, s] of Object.entries(r.section_wise_scores || {})) {
            const e = agg.get(name) || { sum: 0, n: 0, max: Number(s.total_marks) || 0 };
            e.sum += Number(s.marks) || 0;
            e.n++;
            agg.set(name, e);
          }
        }
        setSections([...agg].map(([name, e]) => ({ name, avg: e.n ? e.sum / e.n : 0, max: e.max })));
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load analytics');
      } finally {
        setLoading(false);
      }
    })();
  }, [examId]);

  const summary = useMemo(() => {
    if (!scores.length) return null;
    const s = [...scores].sort((a, b) => a - b);
    const mean = s.reduce((a, b) => a + b, 0) / s.length;
    const sd = Math.sqrt(s.reduce((a, b) => a + (b - mean) ** 2, 0) / s.length);
    return { n: s.length, mean, median: s[Math.floor(s.length / 2)], max: s[s.length - 1], min: s[0], sd };
  }, [scores]);

  const histogram = useMemo(() => scoreHistogram(scores, totalMarks), [scores, totalMarks]);
  const flagged = items.filter((i) => i.flags.length);
  const shown = onlyFlagged ? flagged : items;

  const exportCsv = () =>
    downloadCsv(`${examName || 'exam'}-question-analysis`, items, [
      { header: 'Question', value: (r) => r.question_number },
      { header: 'Section', value: (r) => r.section_name },
      { header: 'Key', value: (r) => r.key },
      { header: 'Attempted %', value: (r) => Math.round(r.attempt_rate * 100) },
      { header: 'Correct % (difficulty)', value: (r) => Math.round(r.difficulty * 100) },
      { header: 'Discrimination', value: (r) => r.discrimination },
      { header: 'Most chosen by top group', value: (r) => r.top_choice },
      { header: 'Option counts', value: (r) => Object.entries(r.options).map(([k, v]) => `${k}:${v.all}`).join(' ') },
      { header: 'Flags', value: (r) => r.flags.map((f) => FLAG_LABEL[f].text).join('; ') },
    ]);

  return (
    <AdminLayout title="Question analysis" description={examName}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <Button variant="outline" onClick={() => navigate(`/admin/results/${examId}`)}>Results</Button>
        <Button variant="outline" onClick={exportCsv} disabled={!items.length}>
          <Download className="w-4 h-4 mr-2" /> Download
        </Button>
      </div>

      {loading && (
        <div className="flex items-center gap-2 text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> Analysing answers…</div>
      )}
      {error && <p className="text-destructive">{error}</p>}

      {!loading && !error && !summary && <p className="text-muted-foreground">No results yet for this exam.</p>}

      {summary && (
        <>
          {flagged.some((f) => f.flags.includes('key_suspect')) && (
            <div className="mb-6 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-destructive flex gap-3" role="alert">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
              <div className="text-sm">
                <p className="font-semibold">The answer key may be wrong</p>
                <p>
                  Questions {flagged.filter((f) => f.flags.includes('key_suspect')).map((f) => f.question_number).join(', ')}: most top students chose
                  another option than the key. Check these before publishing. If a key is wrong, correct it and calculate the results again.
                </p>
              </div>
            </div>
          )}

          <div className="mb-6">
            <Figures items={[
              ['Students', summary.n],
              ['Average', summary.mean.toFixed(1)],
              ['Middle mark', summary.median],
              ['Highest', summary.max],
            ]} />
          </div>

          <div className="grid lg:grid-cols-3 gap-6 mb-6">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-base">Marks</CardTitle>
                <CardDescription>How many students got which marks</CardDescription>
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={histogram}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="range" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" name="Students" fill="hsl(var(--primary))" radius={[2, 2, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Subject averages</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {sections.map((s) => (
                  <div key={s.name}>
                    <div className="flex justify-between text-sm"><span>{s.name}</span><span className="tabular-nums">{s.avg.toFixed(1)} / {s.max}</span></div>
                    <div className="h-2 rounded bg-muted mt-1">
                      <div className="h-2 rounded bg-primary" style={{ width: `${s.max ? Math.max(0, Math.min(100, (s.avg / s.max) * 100)) : 0}%` }} />
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base">Each question</CardTitle>
                <CardDescription>
                  Correct: share of all students. Difference: how much better the top students did than the weakest (0.3 or more is good, below 0 often means a wrong key).
                </CardDescription>
              </div>
              <Button size="sm" variant={onlyFlagged ? 'default' : 'outline'} onClick={() => setOnlyFlagged((v) => !v)} aria-pressed={onlyFlagged}>
                Only to check ({flagged.length})
              </Button>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Q</TableHead>
                    <TableHead>Section</TableHead>
                    <TableHead>Key</TableHead>
                    <TableHead className="text-right">Attempted</TableHead>
                    <TableHead className="text-right">Correct</TableHead>
                    <TableHead className="text-right">Difference</TableHead>
                    <TableHead>Choices (all / top students)</TableHead>
                    <TableHead>To check</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.map((r) => (
                    <TableRow key={r.question_id}>
                      <TableCell className="font-medium">{r.question_number}</TableCell>
                      <TableCell>{r.section_name}</TableCell>
                      <TableCell>{r.key ?? '—'}</TableCell>
                      <TableCell className="text-right tabular-nums">{pct(r.attempt_rate)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pct(r.difficulty)}</TableCell>
                      <TableCell className={`text-right tabular-nums ${r.discrimination < 0 ? 'text-destructive font-semibold' : ''}`}>{r.discrimination.toFixed(2)}</TableCell>
                      <TableCell className="text-xs tabular-nums">
                        {Object.keys(r.options).length
                          ? Object.entries(r.options).sort().map(([k, v]) => (
                              <span key={k} className={`mr-2 ${k === r.key ? 'font-semibold text-success' : ''}`}>{k}: {v.all}/{v.top}</span>
                            ))
                          : '—'}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {r.flags.map((f) => (
                            <Badge key={f} variant="outline" className={FLAG_LABEL[f].cls}>{FLAG_LABEL[f].text}</Badge>
                          ))}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}
    </AdminLayout>
  );
}
