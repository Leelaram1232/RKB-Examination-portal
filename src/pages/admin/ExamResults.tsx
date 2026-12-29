import { saveFile } from '@/lib/androidApp';
import { useState, useEffect, useRef } from 'react';
import { StorageImage } from '@/lib/storageUrl';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { RefreshCw, Loader2, Eye, FileDown, Mail } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { invokeExternalFunction } from '@/lib/supabase';
import { Loading } from '@/components/Loading';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { toast } from 'sonner';
import { AppConnectionCard } from '@/components/admin/AppConnectionCard';
import { rankListPdf, scorecardPdf } from '@/lib/resultPdfs';
import { downloadCsv } from '@/lib/downloadCsv';
import { generateCertificates } from '@/lib/certificates';
import { allRows, rowsFor } from '@/lib/rows';
import { Podium } from '@/components/admin/Podium';
import { Figures } from '@/components/admin/Figures';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';

interface SectionScore {
  correct: number;
  wrong: number;
  unanswered: number;
  marks: number;
  total_marks: number;
  total_questions: number;
}

interface StudentResult {
  id: string;
  session_id: string;
  student_id: string;
  student_name: string;
  registration_number: string;
  email: string;
  obtained_marks: number;
  correct_count: number;
  wrong_count: number;
  unanswered_count: number;
  is_pass: boolean;
  section_wise_scores: Record<string, SectionScore> | null;
  calculated_at: string;
  rank: number | null;
  percentile: number | null;
  photo_url?: string | null;
  signature_url?: string | null;
}

interface ExamInfo {
  id: string;
  exam_name: string;
  exam_code: string;
  exam_date: string;
  total_marks: number;
  passing_marks: number | null;
  results_published: boolean;
  results_published_at: string | null;
  duration_minutes: number;
  negative_marking: boolean;
  marks_per_question: number | null;
  marks_per_wrong: number | null;
  app_test_id?: string | null;
  public_registration?: boolean | null;
  status?: string;
}

export default function ExamResults() {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();
  const [examInfo, setExamInfo] = useState<ExamInfo | null>(null);
  const [results, setResults] = useState<StudentResult[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isPublishing, setIsPublishing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [showPublishDialog, setShowPublishDialog] = useState(false);
  const [party, setParty] = useState(0);
  const [showUnpublishDialog, setShowUnpublishDialog] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [sections, setSections] = useState<string[]>([]);
  const [isRecalculating, setIsRecalculating] = useState<string | null>(null);
  const [isCalculatingRanks, setIsCalculatingRanks] = useState(false);
  const [isGeneratingPDF, setIsGeneratingPDF] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [selectedStudents, setSelectedStudents] = useState<Set<string>>(new Set());
  const [isSendingEmail, setIsSendingEmail] = useState<string | null>(null);
  const tableRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const fetchData = async () => {
      if (!examId) return;

      try {
        // Fetch exam info
        const { data: exam, error: examError } = await supabase
          .from('exams')
          .select('*')
          .eq('id', examId)
          .maybeSingle();

        if (examError) {
          console.error('Error fetching exam:', examError);
          toast.error('Failed to load exam');
          navigate('/admin/results');
          return;
        }

        if (!exam) {
          toast.error('Exam not found');
          navigate('/admin/results');
          return;
        }

        setExamInfo(exam);

        // Fetch results
        const { data: resultsData, error: resultsError } = await allRows(() => supabase
          .from('results')
          .select('*')
          .eq('exam_id', examId)
          .order('rank', { ascending: true, nullsFirst: false }).order('id'));

        if (resultsError) {
          console.error('Error fetching results:', resultsError);
          toast.error('Failed to load results');
          setIsLoading(false);
          return;
        }

        if (!resultsData || resultsData.length === 0) {
          setResults([]);
          setIsLoading(false);
          return;
        }

        // Fetch all student IDs at once
        const studentIds = [...new Set(resultsData.map(r => r.student_id))];
        
        // Fetch profiles for all students
        const [{ data: profilesData }, { data: registrationsData }] = await Promise.all([
          rowsFor('profiles', 'id, full_name, email', 'id', studentIds),
          allRows(() => supabase.from('registrations').select('student_id, registration_number, photo_url, signature_url').eq('exam_id', examId).order('id')),
        ]);

        // Create lookup maps
        const profilesMap = new Map(
          (profilesData || []).map(p => [p.id, p])
        );
        const registrationsMap = new Map(
          (registrationsData || []).map(r => [r.student_id, r])
        );

        // Map results with student info
        const studentResults = resultsData.map(result => {
          const profile = profilesMap.get(result.student_id);
          const registration = registrationsMap.get(result.student_id);

          return {
            id: result.id,
            session_id: result.session_id,
            student_id: result.student_id,
            student_name: profile?.full_name || 'Unknown',
            email: profile?.email || '',
            registration_number: registration?.registration_number || 'N/A',
            photo_url: registration?.photo_url || null,
            signature_url: registration?.signature_url || null,
            obtained_marks: result.obtained_marks,
            correct_count: result.correct_count,
            wrong_count: result.wrong_count,
            unanswered_count: result.unanswered_count,
            is_pass: result.is_pass,
            section_wise_scores: result.section_wise_scores as unknown as Record<string, SectionScore> | null,
            calculated_at: result.calculated_at,
            rank: result.rank,
            percentile: result.percentile,
          };
        });

        // Extract sections from first result with section_wise_scores
        const firstWithSections = studentResults.find(r => r.section_wise_scores);
        if (firstWithSections?.section_wise_scores) {
          setSections(Object.keys(firstWithSections.section_wise_scores));
        }

        setResults(studentResults);
      } catch (error) {
        console.error('Unexpected error:', error);
        toast.error('An unexpected error occurred');
      } finally {
        setIsLoading(false);
      }
    };

    fetchData();
  }, [examId, navigate, refreshKey]);

  const handlePublishResults = async () => {
    if (!examId) return;

    setIsPublishing(true);

    // Ranks are calculated on the server first; nothing is published if that fails.
    const { data: published, error } = await invokeExternalFunction<any>('publish-results', { exam_id: examId });

    setIsPublishing(false);
    setShowPublishDialog(false);

    if (error || !published?.success) {
      console.error('[Results] Publish failed:', error || published?.error);
      toast.error(published?.error || 'Failed to publish results');
      return;
    }

    toast.success(`Results published. Ranks calculated for ${published.ranks_updated} students.`);
    if (published.app_sync?.linked && !published.app_sync.ok) {
      toast.error(`The results did not reach the RKB app. ${published.app_sync.message}`);
    }
    setExamInfo((prev) => prev ? { ...prev, results_published: true, results_published_at: published.results_published_at } : null);
    setRefreshKey((k) => k + 1); // show the new ranks
    setParty((n) => n + 1);

    // Students of the RKB app are told by the app; they have no email here.
    if (examInfo?.app_test_id && !examInfo.public_registration) return;

    // Trigger email notifications in background
    invokeExternalFunction('send-result-emails', { exam_id: examId })
      .then(({ data, error }) => {
        if (error) {
          console.error('[Results] Failed to send emails:', error);
          toast.error('Results published, but failed to trigger email notifications.');
        } else {
          toast.info('Email notifications are being sent to all registered students.');
        }
      })
      .catch(err => {
        console.error('[Results] Unexpected error triggering emails:', err);
      });
  };

  const handleUnpublishResults = async () => {
    if (!examId) return;

    setIsPublishing(true);

    const { data: undone, error } = await invokeExternalFunction<any>('publish-results', { exam_id: examId, action: 'unpublish' });

    setIsPublishing(false);
    setShowUnpublishDialog(false);

    if (error || !undone?.success) {
      toast.error(undone?.error || 'Failed to unpublish results');
      return;
    }
    if (undone.app_sync?.linked && !undone.app_sync.ok) {
      toast.error(`The RKB app still shows the old results. ${undone.app_sync.message}`);
    }
    setRefreshKey((k) => k + 1);

    toast.success('Results unpublished. You can make changes and publish again.');
    setExamInfo((prev) =>
      prev ? { ...prev, results_published: false, results_published_at: null } : null
    );
  };

  const handleRecalculate = async (sessionId: string) => {
    if (!sessionId) {
      toast.error('Session ID is missing for this result');
      return;
    }
    
    setIsRecalculating(sessionId);
    
    try {
      const { data: result, error } = await invokeExternalFunction<any>('recalculate-result', { session_id: sessionId });

      if (error) {
        throw error;
      }

      if (!result?.success) {
        throw new Error(result?.error || 'Failed to recalculate');
      }

      toast.success('Result recalculated successfully');
      window.location.reload();
    } catch (error: any) {
      console.error('Recalculate error:', error);
      toast.error(error.message || 'Failed to recalculate result');
    } finally {
      setIsRecalculating(null);
    }
  };

  const handleCalculateRankings = async () => {
    if (!examId) return;
    
    setIsCalculatingRanks(true);
    
    try {
      const { data: result, error } = await invokeExternalFunction<any>('calculate-rankings', { exam_id: examId });

      if (error) {
        throw error;
      }

      if (!result?.success) {
        throw new Error(result?.error || 'Failed to calculate rankings');
      }

      toast.success(`Rankings calculated for ${result.ranks_updated} students`);
      window.location.reload();
    } catch (error: any) {
      console.error('Calculate rankings error:', error);
      toast.error(error.message || 'Failed to calculate rankings');
    } finally {
      setIsCalculatingRanks(false);
    }
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  };

  // Selection handlers
  const toggleSelectAll = () => {
    if (selectedStudents.size === results.length) {
      setSelectedStudents(new Set());
    } else {
      setSelectedStudents(new Set(results.map(r => r.id)));
    }
  };

  const toggleSelect = (id: string) => {
    const newSelected = new Set(selectedStudents);
    if (newSelected.has(id)) {
      newSelected.delete(id);
    } else {
      newSelected.add(id);
    }
    setSelectedStudents(newSelected);
  };

  // Delete selected students
  const handleDeleteSelected = async () => {
    if (selectedStudents.size === 0) return;
    
    setIsDeleting(true);
    
    try {
      // Get session IDs for selected results
      const selectedResults = results.filter(r => selectedStudents.has(r.id));
      const sessionIds = selectedResults.map(r => r.session_id);
      
      // Delete results
      const { error: resultsError } = await supabase
        .from('results')
        .delete()
        .in('id', Array.from(selectedStudents));
      
      if (resultsError) throw resultsError;
      
      // Delete student answers for those sessions
      const { error: answersError } = await supabase
        .from('student_answers')
        .delete()
        .in('session_id', sessionIds);
      
      if (answersError) console.warn('Failed to delete some student answers:', answersError);
      
      toast.success(`Deleted ${selectedStudents.size} student results`);
      setSelectedStudents(new Set());
      setResults(results.filter(r => !selectedStudents.has(r.id)));
      if (examInfo?.app_test_id && examInfo.results_published) {
        const { data: resent } = await invokeExternalFunction<any>('publish-results', { exam_id: examId, action: 'resend' });
        if (!resent?.success) toast.error('The RKB app still shows the deleted results. Use Send to app again.');
        setRefreshKey((k) => k + 1);
      }
    } catch (error: any) {
      console.error('Delete error:', error);
      toast.error(error.message || 'Failed to delete selected results');
    } finally {
      setIsDeleting(false);
      setShowDeleteDialog(false);
    }
  };

  // Generate student list PDF (all students with their details)
  // ----- Phase 5: CSV export + certificates -----
  const exportResultsCsv = () => {
    const sections = Array.from(new Set(results.flatMap((r) => Object.keys(r.section_wise_scores || {}))));
    downloadCsv(`${examInfo?.exam_code || 'exam'}-results`, [...results].sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9)), [
      { header: 'Rank', value: (r) => r.rank },
      { header: 'Registration No', value: (r) => r.registration_number },
      { header: 'Name', value: (r) => r.student_name },
      { header: 'Email', value: (r) => r.email },
      { header: 'Marks', value: (r) => r.obtained_marks },
      { header: 'Out of', value: () => examInfo?.total_marks },
      { header: 'Percentile', value: (r) => r.percentile },
      { header: 'Correct', value: (r) => r.correct_count },
      { header: 'Wrong', value: (r) => r.wrong_count },
      { header: 'Unanswered', value: (r) => r.unanswered_count },
      { header: 'Result', value: (r) => (r.is_pass ? 'Pass' : 'Fail') },
      ...sections.map((name) => ({ header: `${name} marks`, value: (r: StudentResult) => r.section_wise_scores?.[name]?.marks ?? '' })),
    ]);
  };

  const handleCertificates = async (kind: 'merit' | 'participation') => {
    if (!examInfo) return;
    const picked = selectedStudents.size ? results.filter((r) => selectedStudents.has(r.id)) : results;
    const list = (kind === 'merit' ? picked.filter((r) => r.rank != null && r.rank <= 10) : picked)
      .sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9));
    if (!list.length) {
      toast.error(kind === 'merit' ? 'No ranked students in the top 10. Calculate rankings first.' : 'No students to certify');
      return;
    }
    setIsGeneratingPDF(true);
    try {
      await generateCertificates(list, examInfo, { kind });
      toast.success(`Generated ${list.length} certificate(s)`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Certificate generation failed');
    } finally {
      setIsGeneratingPDF(false);
    }
  };

  const downloadRankList = async () => {
    if (!examInfo || !results.length) return;
    setIsGeneratingPDF(true);
    try {
      await saveFile((await rankListPdf(examInfo, results, sections)).output('blob'), `${examInfo.exam_code || 'exam'}-rank-list.pdf`);
    } catch (error) {
      console.error('Rank list error:', error);
      toast.error('The rank list could not be made');
    } finally {
      setIsGeneratingPDF(false);
    }
  };

  const handleSendIndividualEmail = async (result: StudentResult) => {
    if (!examInfo) return;
    setIsSendingEmail(result.id);
    
    try {
      const pdfBase64 = (await scorecardPdf(examInfo, result)).output('datauristring').split(',')[1];
      const { data, error } = await invokeExternalFunction('send-result-emails', {
        exam_id: examId,
        student_id: result.student_id,
        pdf_attachment: pdfBase64,
        pdf_filename: `${result.registration_number}_Scorecard.pdf`
      });

      if (error) {
        throw error;
      }

      toast.success(`Result email sent to ${result.student_name}`);
    } catch (error: any) {
      console.error('Email send error:', error);
      toast.error(error.message || 'Failed to send email');
    } finally {
      setIsSendingEmail(null);
    }
  };

  if (isLoading) {
    return (
      <AdminLayout title="Results">
        <Loading />
      </AdminLayout>
    );
  }

  if (!examInfo) {
    return null;
  }

  const passedCount = results.filter(r => r.is_pass).length;
  const failedCount = results.filter(r => !r.is_pass).length;
  const avgScore = results.length > 0
    ? (results.reduce((sum, r) => sum + r.obtained_marks, 0) / results.length).toFixed(1)
    : '0';

  const winners = results.filter((r) => r.rank && r.rank <= 3).sort((a, b) => a.rank! - b.rank!).slice(0, 3).map((r) => ({ name: r.student_name, marks: r.obtained_marks }));

  return (
    <AdminLayout title={examInfo.exam_name} description={`${examInfo.exam_code}, ${formatDate(examInfo.exam_date)}`}>
      <div className="mx-auto max-w-6xl">
      <Figures className="mb-6" items={[['Wrote the exam', results.length], ['Passed', passedCount], ['Not passed', failedCount], ['Average marks', `${avgScore} / ${examInfo.total_marks}`]]} />

      {winners.length > 0 && <Podium winners={winners} total={examInfo.total_marks} party={party} />}

      {examInfo.app_test_id && (
        <div className="mb-6"><AppConnectionCard exam={examInfo} refreshKey={refreshKey} onOpened={(changes) => setExamInfo((prev) => (prev ? { ...prev, ...changes } : prev))} /></div>
      )}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">
          <span className={`status-badge ${examInfo.results_published ? 'status-approved' : 'status-pending'}`}>{examInfo.results_published ? 'Published' : 'Not published'}</span>
          {examInfo.results_published && examInfo.results_published_at && <span className="ml-2 text-muted-foreground">on {formatDate(examInfo.results_published_at)}</span>}
        </p>
        {results.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {selectedStudents.size > 0 && (
              <Button variant="destructive" onClick={() => setShowDeleteDialog(true)} disabled={isDeleting}>
                {isDeleting ? 'Deleting...' : `Delete ${selectedStudents.size} selected`}
              </Button>
            )}
            <Button variant="outline" asChild><Link to={`/admin/results/${examId}/analytics`}>Question analysis</Link></Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" disabled={isGeneratingPDF}>
                  {isGeneratingPDF ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileDown className="mr-2 h-4 w-4" />}
                  Download
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={downloadRankList}>Rank list (PDF)</DropdownMenuItem>
                <DropdownMenuItem onSelect={exportResultsCsv}>Results for Excel (CSV)</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => handleCertificates('merit')}>Merit certificates, top 10</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => handleCertificates('participation')}>Participation certificates{selectedStudents.size > 0 ? ', selected students' : ', everyone'}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button variant="outline" onClick={handleCalculateRankings} disabled={isCalculatingRanks}>{isCalculatingRanks ? 'Calculating...' : 'Calculate ranks'}</Button>
            {examInfo.results_published && <Button variant="outline" onClick={() => setShowUnpublishDialog(true)} disabled={isPublishing}>Unpublish</Button>}
            <Button onClick={() => setShowPublishDialog(true)} disabled={isPublishing}>{examInfo.results_published ? 'Publish Again' : 'Publish Results'}</Button>
          </div>
        )}
      </div>

      {/* Results Table */}
      <div className="rounded border bg-card">
        <div>
          {results.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-muted-foreground">
              Results appear here when students submit this exam.
            </div>
          ) : (
            <div className="overflow-x-auto" ref={tableRef}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">
                      <Checkbox 
                        checked={selectedStudents.size === results.length && results.length > 0}
                        onCheckedChange={toggleSelectAll}
                      />
                    </TableHead>
                    <TableHead className="text-center">Rank</TableHead>
                    <TableHead>Student</TableHead>
                    {sections.map((section) => (
                      <TableHead key={section} className="text-center">{section}</TableHead>
                    ))}
                    <TableHead className="text-center">Total</TableHead>
                    <TableHead className="whitespace-nowrap text-center">Right / wrong</TableHead>
                    <TableHead className="text-center">Result</TableHead>
                    <TableHead><span className="sr-only">Actions</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {results.map((result, index) => (
                    <TableRow key={result.id} className={`${selectedStudents.has(result.id) ? 'bg-muted' : ''}`}>
                      <TableCell>
                        <Checkbox 
                          checked={selectedStudents.has(result.id)}
                          onCheckedChange={() => toggleSelect(result.id)}
                        />
                      </TableCell>
                      <TableCell className="text-center">
                        <span className="font-semibold tabular-nums">{result.rank ?? '-'}</span>
                      </TableCell>
                                            <TableCell>
                        <div className="flex items-center gap-2">
                          {result.photo_url && (
                            <StorageImage 
                              src={result.photo_url} 
                              alt="" 
                              className="w-8 h-8 rounded-full object-cover"
                            />
                          )}
                          <div>
                            <p className="font-medium md:whitespace-nowrap">{result.student_name}</p>
                            <p className="whitespace-nowrap text-xs text-muted-foreground">{result.registration_number}</p>
                          </div>
                        </div>
                      </TableCell>
                      {sections.map((section) => (
                        <TableCell key={section} className="text-center">
                          <span className="font-medium">
                            {result.section_wise_scores?.[section]?.marks.toFixed(1) || '-'}
                          </span>
                        </TableCell>
                      ))}
                      <TableCell className="text-center">
                        <span className="font-semibold">
                          {result.obtained_marks}
                        </span>
                        <span className="text-muted-foreground text-sm">/{examInfo.total_marks}</span>
                      </TableCell>
                      <TableCell className="text-center tabular-nums">
                        {result.correct_count} / {result.wrong_count}
                      </TableCell>
                      <TableCell className="text-center">
                        {result.is_pass ? (
                          <span className="text-success">Passed</span>
                        ) : (
                          <span className="whitespace-nowrap text-destructive">Not passed</span>
                        )}
                      </TableCell>
                      <TableCell className="text-center">
                        <div className="flex items-center justify-center gap-1">
                          <Link to={`/admin/session/${result.session_id}/review`}>
                            <Button variant="ghost" size="sm" title="See the answers" aria-label={`See the answers of ${result.student_name}`}>
                              <Eye className="w-4 h-4" />
                            </Button>
                          </Link>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleSendIndividualEmail(result)}
                            disabled={isSendingEmail === result.id}
                            title="Email the result" aria-label={`Email the result to ${result.student_name}`}
                          >
                            {isSendingEmail === result.id ? (
                              <Loader2 className="w-4 h-4 animate-spin text-primary" />
                            ) : (
                              <Mail className="w-4 h-4 text-primary" />
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleRecalculate(result.session_id)}
                            disabled={isRecalculating === result.session_id}
                            title="Recalculate"
                          >
                            {isRecalculating === result.session_id ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <RefreshCw className="w-4 h-4" />
                            )}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </div>
      </div>

      {/* Publish Confirmation Dialog */}
      <AlertDialog open={showPublishDialog} onOpenChange={setShowPublishDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Publish Results?</AlertDialogTitle>
            <AlertDialogDescription>
              Ranks are calculated, students can see their marks on the website, and each student gets an email. You can unpublish later.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPublishing}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handlePublishResults} disabled={isPublishing}>
              {isPublishing ? 'Publishing...' : 'Yes, Publish Results'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Unpublish Confirmation Dialog */}
      <AlertDialog open={showUnpublishDialog} onOpenChange={setShowUnpublishDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Unpublish Results?</AlertDialogTitle>
            <AlertDialogDescription>
              This will hide the results from students immediately.
              You can make changes (recalculate, delete incorrect entries, update rankings) and then publish again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPublishing}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleUnpublishResults}
              disabled={isPublishing}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isPublishing ? 'Unpublishing...' : 'Yes, Unpublish'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Selected Results?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete {selectedStudents.size} student result(s) and their exam answers.
              This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction 
              onClick={handleDeleteSelected} 
              disabled={isDeleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isDeleting ? 'Deleting...' : 'Yes, Delete Results'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminLayout>
  );
}
