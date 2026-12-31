import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { CheckCircle, XCircle, Minus, Loader2 } from 'lucide-react';
import { supabase, invokeExternalFunction } from '@/lib/supabase';
import { Loading } from '@/components/Loading';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { MathRenderer } from '@/components/exam/MathRenderer';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { answerKey, judgeAnswer, optionLetters } from '../../../supabase/functions/_shared/scoring';
import { Figures } from '@/components/admin/Figures';

interface Question {
  id: string;
  question_number: number;
  question_text: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  correct_option: string;
  section_name: string;
  marks: number;
  question_type?: string;
  correct_answer?: string;
}

interface StudentAnswer {
  question_id: string;
  selected_option: string | null;
  text_answer: string | null;
}

interface SessionInfo {
  session_id: string;
  student_name: string;
  registration_number: string;
  exam_name: string;
  exam_id: string;
}

export default function StudentAnswerReview() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const [sessionInfo, setSessionInfo] = useState<SessionInfo | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<Map<string, { option: string | null, text: string | null }>>(new Map());
  const [originalAnswers, setOriginalAnswers] = useState<Map<string, { option: string | null, text: string | null }>>(new Map());
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isRecalculating, setIsRecalculating] = useState(false);
  const [activeSection, setActiveSection] = useState<string>('all');

  useEffect(() => {
    const fetchData = async () => {
      if (!sessionId) return;
      setIsLoading(true);

      try {
        
        // 1. Fetch the Session first (minimal columns)
        const { data: sessionData, error: sessionErr } = await supabase
          .from('exam_sessions')
          .select('id, registration_id')
          .eq('id', sessionId)
          .maybeSingle();

        if (sessionErr) throw new Error(`Session Fetch Error: ${sessionErr.message}`);
        if (!sessionData) throw new Error('Session record not found in database.');

        // 2. Fetch the Registration details (NO JOINS AT ALL)
        const { data: regData, error: regErr } = await supabase
          .from('registrations')
          .select('id, registration_number, exam_id, student_id')
          .eq('id', sessionData.registration_id)
          .maybeSingle();

        if (regErr) throw new Error(`Registration Fetch Error: ${regErr.message}`);
        if (!regData) throw new Error('Registration record not found for this session.');

        const reg: any = regData;
        
        // 3. Fetch Student Profile separately (NO JOINS)
        const { data: profileData, error: profileErr } = await supabase
          .from('profiles')
          .select('full_name')
          .eq('id', reg.student_id)
          .maybeSingle();
        if (profileErr) console.warn('[StudentAnswerReview] Could not fetch student profile:', profileErr);

        // 4. Fetch Exam Name separately (NO JOINS)
        const { data: examData, error: examErr } = await supabase
          .from('exams')
          .select('exam_name')
          .eq('id', reg.exam_id)
          .maybeSingle();
        if (examErr) console.warn('[StudentAnswerReview] Could not fetch exam name:', examErr);

        // 5. Fetch Questions
        const { data: questionsData, error: qErr } = await supabase
          .from('questions')
          .select('*')
          .eq('exam_id', reg.exam_id)
          .order('question_number');
        if (qErr) throw qErr;

        // 6. Fetch Answers
        const { data: answersData, error: aErr } = await supabase
          .from('student_answers')
          .select('*')
          .eq('session_id', sessionId);
        if (aErr) throw aErr;

        setSessionInfo({
          session_id: sessionData.id,
          registration_number: reg.registration_number,
          exam_name: examData?.exam_name || 'N/A',
          student_name: profileData?.full_name || 'Unknown',
          exam_id: reg.exam_id
        });

        setQuestions(questionsData || []);

        const answersMap = new Map<string, { option: string | null, text: string | null }>();
        (answersData || []).forEach((a: any) => {
          answersMap.set(a.question_id, { option: a.selected_option, text: a.text_answer });
        });
        setAnswers(answersMap);
        setOriginalAnswers(new Map(answersMap));
        
      } catch (error: any) {
        console.error('[StudentAnswerReview] Load Trace Fail:', error);
                
        // Fallback strategy: Proxy
        console.warn('Direct fetches failed, trying proxy fallback...');
        await fetchUsingProxy();
      } finally {
        setIsLoading(false);
      }
    };

    const fetchUsingProxy = async () => {
      try {
        // GET with the session id in the query string (the function reads it from the URL)
        const { data: response, error: proxyError } = await supabase.functions.invoke<any>(
          `admin-update-answers?session_id=${encodeURIComponent(sessionId || '')}`,
          { method: 'GET' }
        );

        if (proxyError || !response?.success) {
          throw new Error(proxyError?.message || response?.error || 'Proxy loading failed too');
        }

        const { session, questions: questionsData, answers: answersData } = response;
        const reg = session.registration;

        setSessionInfo({
          session_id: session.id,
          registration_number: reg.registration_number,
          exam_name: reg.exams?.[0]?.exam_name || reg.exams?.exam_name || 'N/A',
          student_name: reg.profiles?.[0]?.full_name || reg.profiles?.full_name || 'Unknown',
          exam_id: reg.exam_id
        });

        setQuestions(questionsData || []);
        const answersMap = new Map<string, { option: string | null, text: string | null }>();
        (answersData || []).forEach((a: any) => {
          answersMap.set(a.question_id, { option: a.selected_option, text: a.text_answer });
        });
        setAnswers(answersMap);
        setOriginalAnswers(new Map(answersMap));
      } catch (err: any) {
        console.error('[StudentAnswerReview] Fallback proxy error:', err);
        toast.error('The answers could not be loaded. Reload this page.');
      }
    };

    fetchData();
  }, [sessionId, navigate]);

  const handleAnswerChange = (questionId: string, value: string) => {
    setAnswers(prev => {
      const newMap = new Map(prev);
      if (value === 'none') {
        newMap.set(questionId, { option: null, text: null });
      } else {
        newMap.set(questionId, { option: value, text: null }); // the text of two circles on a paper sheet goes
      }
      return newMap;
    });
  };

  const handleTextAnswerChange = (questionId: string, value: string) => {
    setAnswers(prev => {
      const newMap = new Map(prev);
      const current = prev.get(questionId) || { option: null, text: null };
      newMap.set(questionId, { ...current, text: value });
      return newMap;
    });
  };

  const persistChangedAnswers = async () => {
    if (!sessionId) return 0;

    const changedAnswers: any[] = [];
    for (const question of questions) {
      const current = answers.get(question.id);
      const original = originalAnswers.get(question.id);

      if (current?.option !== original?.option || current?.text !== original?.text) {
        changedAnswers.push({
          session_id: sessionId,
          question_id: question.id,
          selected_option: current?.option || null,
          text_answer: current?.text || null,
        });
      }
    }

    if (changedAnswers.length === 0) return 0;

    // Recalculation MUST be done via backend function because it triggers complex DB changes
    // AND it bypasses RLS policies that prevent direct browser-side updates by admins
    try {
      const { data, error: proxyError } = await invokeExternalFunction<any>('admin-update-answers', {
        session_id: sessionId,
        changes: changedAnswers,
      });

      if (proxyError || !data?.success) {
        const errorMsg = proxyError?.message || data?.error || 'Unknown proxy error';
        console.error('CRITICAL: Proxy update failed.', errorMsg);
        
        // If proxy fails, we show a specific error about deployment
        if (errorMsg.includes('404')) {
          throw new Error('Save function not found. Please run "supabase functions deploy admin-update-answers" in your terminal first.');
        }
        throw new Error(`Failed to save via secure proxy: ${errorMsg}`);
      }

      setOriginalAnswers(new Map(answers));
      return changedAnswers.length;
    } catch (err: any) {
      console.error('Final persist error:', err);
      throw err;
    }
  };

  const invokeRecalculate = async () => {
    if (!sessionId) return;

    const { data: result, error } = await invokeExternalFunction<any>('recalculate-result', { session_id: sessionId });

    if (error) {
      throw error;
    }

    if (!result?.success) {
      throw new Error(result?.error || 'Failed to recalculate');
    }

    return result;
  };

  const handleSaveAnswers = async () => {
    if (!sessionId) return;

    setIsSaving(true);
    try {
      const savedCount = await persistChangedAnswers();
      if (savedCount === 0) {
        toast.info('No changes to save');
        return;
      }

      toast.success(`Saved ${savedCount} answer(s). Recalculating result...`);

      setIsRecalculating(true);
      // Recalculation MUST be done via backend function because it triggers complex DB changes
      const { data: result, error: recErr } = await invokeExternalFunction<any>('recalculate-result', { session_id: sessionId });

      if (recErr || !result?.success) {
        throw new Error(recErr?.message || result?.error || 'Recalculation failed but answers were saved.');
      }

      toast.success(
        `Updated: ${result.obtained_marks}/${result.total_marks} marks (${result.correct_count} correct)`
      );

      // Navigate back
      if (sessionInfo?.exam_id) {
        navigate(`/admin/results/${sessionInfo.exam_id}`, { replace: true });
      } else {
        navigate('/admin/results', { replace: true });
      }
    } catch (error: any) {
      console.error('Save/recalculate error:', error);
      toast.error(error?.message || 'Failed to save & recalculate');
    } finally {
      setIsSaving(false);
      setIsRecalculating(false);
    }
  };

  const handleRecalculate = async () => {
    if (!sessionId) return;
    setIsRecalculating(true);

    try {
      const result = await invokeRecalculate();
      toast.success(
        `Result recalculated: ${result.obtained_marks}/${result.total_marks} marks, ${result.correct_count} correct`
      );
    } catch (error: any) {
      console.error('Recalculate error:', error);
      toast.error(error?.message || 'Failed to recalculate');
    } finally {
      setIsRecalculating(false);
    }
  };

  const sections = ['all', ...new Set(questions.map(q => q.section_name))];
  const filteredQuestions = activeSection === 'all' 
    ? questions 
    : questions.filter(q => q.section_name === activeSection);

  const getAnswerStatus = (question: any) => {
    // The same rules as the real scoring ("2.50" matches 2.5, ranges, several correct options)
    const ansData = answers.get(question.id);
    return judgeAnswer(question, { selected_option: ansData?.option, text_answer: ansData?.text }).status;
  };
  const countStatus = (...wanted: string[]) => questions.filter((q) => wanted.includes(getAnswerStatus(q))).length;

  const stats = {
    total: questions.length,
    answered: Array.from(answers.values()).filter(a => a?.option || a?.text).length,
    correct: countStatus('correct', 'partial'),
    wrong: countStatus('wrong'),
  };

  if (isLoading) {
    return (
      <AdminLayout title="Student's answers">
        <Loading />
      </AdminLayout>
    );
  }

  if (!sessionInfo) {
    return <AdminLayout title="Student's answers"><p className="text-muted-foreground">This exam attempt was not found.</p></AdminLayout>;
  }

  return (
    <AdminLayout 
      title={sessionInfo.student_name}
      description={`${sessionInfo.registration_number}, ${sessionInfo.exam_name}`}
    >
      <Figures items={[
        ['Questions', stats.total],
        ['Answered', stats.answered],
        ['Correct', stats.correct],
        ['Wrong', stats.wrong],
      ]} />

      <div className="my-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          {sections.map(section => (
            <Button
              key={section}
              variant={activeSection === section ? 'default' : 'outline'}
              size="sm"
              onClick={() => setActiveSection(section)}
            >
              {section === 'all' ? 'All' : section}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => navigate(sessionInfo.exam_id ? `/admin/results/${sessionInfo.exam_id}` : '/admin/results')}>Results</Button>
          <Button onClick={handleSaveAnswers} disabled={isSaving}>
            {isSaving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
            Save and recalculate
          </Button>
          <Button variant="outline" onClick={handleRecalculate} disabled={isRecalculating}>
            {isRecalculating ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
            Recalculate
          </Button>
        </div>
      </div>

      {/* Questions Table */}
      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-16">Q.No</TableHead>
                  <TableHead className="w-24">Subject</TableHead>
                  <TableHead>Question</TableHead>
                  <TableHead className="w-24 text-center">Key</TableHead>
                  <TableHead className="w-48 text-center">Student's answer</TableHead>
                  <TableHead className="w-24 text-center">Result</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                  {filteredQuestions.map(question => {
                    const status = getAnswerStatus(question);
                    const ansData = answers.get(question.id) || null;
                    const type = (question as any).question_type || 'MCQ';
                    
                    return (
                      <TableRow key={question.id}>
                        <TableCell className="font-medium">{question.question_number}</TableCell>
                        <TableCell>
                          {question.section_name}
                        </TableCell>
                        <TableCell>
                          <div className="max-w-lg">
                            <MathRenderer content={question.question_text} className="text-sm" />
                            {type !== 'NUMERICAL' ? (
                              <div className="mt-1 text-xs text-muted-foreground space-x-2">
                                <span className={answerKey(question)?.includes('A') ? 'font-bold text-success' : ''}>A: {question.option_a?.substring(0, 20)}</span>
                                <span className={answerKey(question)?.includes('B') ? 'font-bold text-success' : ''}>B: {question.option_b?.substring(0, 20)}</span>
                                <span className={answerKey(question)?.includes('C') ? 'font-bold text-success' : ''}>C: {question.option_c?.substring(0, 20)}</span>
                                <span className={answerKey(question)?.includes('D') ? 'font-bold text-success' : ''}>D: {question.option_d?.substring(0, 20)}</span>
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">Number answer</span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-center">
                          {type !== 'NUMERICAL' ? (
                            <span className="font-semibold">{answerKey(question)}</span>
                          ) : (
                            <span className="font-semibold">
                                {question.correct_answer || question.correct_option || '-'}
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          {type === 'MULTI' ? (
                            <Input
                              value={ansData?.text || ''}
                              onChange={(e) => handleTextAnswerChange(question.id, optionLetters(e.target.value))}
                              placeholder="e.g. AC"
                              aria-label="Chosen options"
                              className="text-center font-mono"
                            />
                          ) : type !== 'NUMERICAL' ? (
                            <Select
                              value={ansData?.option || ansData?.text || 'none'}
                              onValueChange={(value) => handleAnswerChange(question.id, value)}
                            >
                              <SelectTrigger className="w-full">
                                <SelectValue placeholder="Select" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="none">—</SelectItem>
                                <SelectItem value="A">A</SelectItem>
                                <SelectItem value="B">B</SelectItem>
                                <SelectItem value="C">C</SelectItem>
                                <SelectItem value="D">D</SelectItem>
                                {!ansData?.option && ansData?.text && <SelectItem value={ansData.text}>{ansData.text.replace(/,/g, ' and ')}</SelectItem>}
                              </SelectContent>
                            </Select>
                          ) : (
                            <Input 
                              value={ansData?.text || ''} 
                              onChange={(e) => handleTextAnswerChange(question.id, e.target.value)}
                              placeholder="Enter answer"
                              className="text-center font-mono"
                            />
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          {status === 'correct' && (
                            <CheckCircle className="w-5 h-5 text-success inline" />
                          )}
                          {status === 'partial' && (
                            <span title="Partly correct"><CheckCircle className="w-5 h-5 text-warning inline" /></span>
                          )}
                          {status === 'wrong' && (
                            <XCircle className="w-5 h-5 text-destructive inline" />
                          )}
                          {status === 'unanswered' && (
                            <Minus className="w-5 h-5 text-muted-foreground inline" />
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </AdminLayout>
  );
}
