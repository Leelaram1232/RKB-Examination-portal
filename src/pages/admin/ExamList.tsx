import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MoreHorizontal, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { QuickExam } from '@/components/admin/QuickExam';
import { ExamStatus } from '@/components/admin/ExamStatus';
import { SendToApp } from '@/components/admin/SendToApp';
import { Loading } from '@/components/Loading';
import { useOnReturn } from '@/hooks/useOnReturn';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { canSendToApp, tellAppExamDeleted } from '@/lib/appSync';
import { clock, duration, shortDate } from '@/lib/dates';

interface Exam {
  id: string;
  app_test_id?: string | null;
  exam_name: string;
  exam_code: string;
  exam_date: string;
  exam_time: string;
  duration_minutes: number;
  total_marks: number;
  registration_amount?: number | null;
  status: string;
  results_published?: boolean | null;
  is_active?: boolean | null;
}

const ExamList = () => {
  const [exams, setExams] = useState<Exam[] | null>(null);
  const [search, setSearch] = useState('');
  const [newExam, setNewExam] = useState<{ copy?: Exam } | null>(null);
  const [toSend, setToSend] = useState<Exam | null>(null);
  const [toDelete, setToDelete] = useState<Exam | null>(null);

  const fetchExams = async () => {
    const { data, error } = await supabase.from('exams').select('*').order('exam_date', { ascending: false });
    if (error) {
      toast.error('The exams could not be loaded');
      console.error(error);
    }
    setExams((before) => data || before || []);
  };
  useOnReturn(fetchExams);

  useEffect(() => {
    fetchExams();
  }, []);

  const handleDelete = async ({ id, app_test_id }: Exam) => {
    const { error } = await supabase.from('exams').delete().eq('id', id);
    if (error) {
      toast.error('The exam could not be deleted');
      console.error(error);
      return;
    }
    toast.success('Exam deleted');
    if (app_test_id) void tellAppExamDeleted(app_test_id);
    fetchExams();
  };

  if (!exams) return <AdminLayout title="Exams"><Loading /></AdminLayout>;

  const words = search.trim().toLowerCase();
  const shown = exams.filter((e) => !words || `${e.exam_name} ${e.exam_code}`.toLowerCase().includes(words));

  return (
    <AdminLayout title="Exams">
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="flex items-center justify-between gap-3">
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or code" aria-label="Search exams" className="max-w-xs" />
          <Button onClick={() => setNewExam({})}><Plus className="mr-1.5 h-4 w-4" />New exam</Button>
        </div>

        <div className="rounded border bg-card">
          {shown.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Exam</TableHead>
                  <TableHead className="hidden sm:table-cell">Date</TableHead>
                  <TableHead className="hidden lg:table-cell">Duration</TableHead>
                  <TableHead className="hidden text-right lg:table-cell">Marks</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-12"><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((exam) => (
                  <TableRow key={exam.id}>
                    <TableCell>
                      <Link to={`/admin/exams/${exam.id}`} className="font-medium underline-offset-4 hover:underline">{exam.exam_name}</Link>
                      <p className="text-xs text-muted-foreground">
                        {exam.exam_code}{exam.app_test_id && ' · In the RKB app'}
                        <span className="sm:hidden"> · {shortDate(exam.exam_date)}, {clock(exam.exam_time)}</span>
                      </p>
                    </TableCell>
                    <TableCell className="hidden whitespace-nowrap sm:table-cell">{shortDate(exam.exam_date)}<p className="text-xs text-muted-foreground">{clock(exam.exam_time)}</p></TableCell>
                    <TableCell className="hidden whitespace-nowrap lg:table-cell">{duration(exam.duration_minutes)}</TableCell>
                    <TableCell className="hidden text-right tabular-nums lg:table-cell">{exam.total_marks}</TableCell>
                    <TableCell><ExamStatus status={exam.status} /></TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" aria-label={`Actions for ${exam.exam_name}`}><MoreHorizontal className="h-4 w-4" /></Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem asChild><Link to={`/admin/exams/${exam.id}`}>Open</Link></DropdownMenuItem>
                          <DropdownMenuItem asChild><Link to={`/admin/exams/${exam.id}/edit`}>Edit</Link></DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => setNewExam({ copy: exam })}>Copy</DropdownMenuItem>
                          {canSendToApp(exam) && <DropdownMenuItem onSelect={() => setToSend(exam)}>Send to RKB app</DropdownMenuItem>}
                          <DropdownMenuItem asChild><Link to={`/admin/questions?exam=${exam.id}`}>Questions</Link></DropdownMenuItem>
                          <DropdownMenuItem asChild><Link to={`/admin/exams/${exam.id}/sessions`}>Students writing</Link></DropdownMenuItem>
                          <DropdownMenuItem asChild><Link to={`/admin/results/${exam.id}`}>Results</Link></DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setToDelete(exam)}>Delete</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">{exams.length ? 'No exam has this name or code.' : 'No exams yet. Create the first one with New exam.'}</p>
          )}
        </div>
      </div>

      {toSend && <SendToApp exam={toSend} onClose={() => setToSend(null)} onSent={() => { setToSend(null); void fetchExams(); }} />}
      <QuickExam open={!!newExam} copy={newExam?.copy} onClose={() => setNewExam(null)} />

      <AlertDialog open={!!toDelete} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {toDelete?.exam_name}?</AlertDialogTitle>
            <AlertDialogDescription>Its questions, registrations and results are deleted too. This cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => toDelete && handleDelete(toDelete)}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminLayout>
  );
};

export default ExamList;
