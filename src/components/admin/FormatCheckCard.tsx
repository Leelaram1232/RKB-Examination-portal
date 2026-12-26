import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle, ListChecks } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { tellAppExamChanged } from '@/lib/appSync';
import { checkFormat, formatQuestions, getFormat, TYPE_NAMES, type CheckedQuestion } from '../../../supabase/functions/_shared/examFormats';

interface Props { examId: string; formatId?: string | null; total: number; passing: number; fromApp?: boolean; onChanged: () => void }

/** Shows how far an exam's questions match its format, and warns when the exam's total is not what the questions add up to. */
export function FormatCheckCard({ examId, formatId, total, passing, fromApp, onChanged }: Props) {
  const format = getFormat(formatId);
  const [questions, setQuestions] = useState<CheckedQuestion[] | null>(null);

  useEffect(() => {
    supabase.from('questions').select('section_name, question_type, marks').eq('exam_id', examId)
      .then(({ data }) => setQuestions(data));
  }, [examId]);

  if (!questions?.length && !format) return null;
  if (!questions) return null;
  const sum = questions.reduce((n, q) => n + (Number(q.marks) || 0), 0);
  // The same share of the total as before, for example 25% for EAPCET.
  const newPassing = total > 0 ? Math.round((passing / total) * sum) : 0;
  const setTotal = async () => {
    const { error } = await supabase.from('exams').update({ total_marks: sum, passing_marks: newPassing }).eq('id', examId);
    if (error) return toast.error(error.message);
    toast.success(`Total ${sum}, passing ${newPassing}`);
    onChanged();
    if (fromApp) void tellAppExamChanged(examId);
  };
  const totalWarning = questions.length > 0 && sum !== Number(total) && (
    <div className="flex flex-wrap items-center gap-3 rounded border border-amber-500 p-3 text-sm" role="alert">
      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
      <span className="flex-1">The questions add up to {sum} marks, but the exam's total is {total}. Percentages will be wrong. When all questions are in, set the total.</span>
      <Button size="sm" variant="outline" onClick={setTotal}>Set total to {sum}, passing {newPassing}</Button>
    </div>
  );
  if (!format) return totalWarning || null;
  const { rows, other, complete } = checkFormat(format, questions);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {complete ? <CheckCircle className="w-5 h-5 text-green-600" /> : <ListChecks className="w-5 h-5" />}
          {format.name}
        </CardTitle>
        <CardDescription>
          {questions.length} of {formatQuestions(format)} questions.
          {complete ? ' Matches the full paper.' : ' A shorter test is fine; for a full mock test, fill every line.'}
          {format.note ? ` ${format.note}` : ''}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {totalWarning}
        <Table>
          <TableHeader>
            <TableRow><TableHead>Section</TableHead><TableHead>Type</TableHead><TableHead>Marks</TableHead><TableHead>Questions</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={`${r.subject}-${r.type}-${r.marks}`}>
                <TableCell>{r.subject}</TableCell>
                <TableCell>{TYPE_NAMES[r.type]}</TableCell>
                <TableCell>{r.marks}</TableCell>
                <TableCell className={r.have === r.need ? 'text-green-700 dark:text-green-400' : r.have > r.need ? 'text-amber-700 dark:text-amber-400' : ''}>
                  {r.have} of {r.need}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {other > 0 && (
          <p className="mt-3 text-sm text-amber-700 dark:text-amber-400">
            {other} question(s) do not fit this format. Check that their section is one of {format.subjects.map((s) => s.name).join(', ')}, and check their type and marks.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
