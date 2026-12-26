import { useState, useEffect } from 'react';
import { cn } from '@/lib/utils';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { format } from 'date-fns';
import { ArrowLeft, AlertTriangle, StopCircle, Eye, RefreshCw, Download, MessageSquare, CheckSquare, RotateCcw } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { toast } from 'sonner';
import { Json } from '@/integrations/supabase/types';
import { supabase, invokeExternalFunction } from '@/lib/supabase';
import { downloadCsv } from '@/lib/csv';
import { examSessions } from '@/lib/rows';
import { Loading } from '@/components/Loading';
import { Figures } from '@/components/admin/Figures';

interface ExamSession {
  id: string;
  registration_id: string;
  start_time: string | null;
  end_time: string | null;
  is_completed: boolean;
  is_auto_submitted: boolean;
  violation_count: number;
  proctoring_violations: Json;
  exam_status: string | null;
  submitted_at: string | null;
  registration: {
    registration_number: string;
    student: {
      full_name: string;
      email: string;
    };
  };
}

interface Exam {
  id: string;
  exam_name: string;
  exam_code: string;
  max_violations: number;
  auto_submit_on_violations: boolean;
}

const PREDEFINED_MESSAGES = [
  { title: 'Look at the screen', content: 'Please keep your face towards the screen. Looking away is counted as a warning.' },
  { title: 'Eyes down for long', content: 'You have been looking down for a long time. Notes and books are not allowed. Please look at the screen.' },
  { title: 'Face not visible', content: 'Your face is not clearly visible. Please sit in front of the camera with light on your face.' },
  { title: 'Another person', content: 'Another person is visible on your camera. Only you may be in the room during the exam.' },
  { title: 'Phone or other device', content: 'A phone or another device is visible. Please remove it from your desk now.' },
  { title: 'Talking', content: 'We can hear talking. Please stay silent until the exam is over.' },
  { title: 'Last warning', content: 'This is your last warning. If it happens again, your exam will be ended.' },
];

const SessionManagement = () => {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();
  const [exam, setExam] = useState<Exam | null>(null);
  const [sessions, setSessions] = useState<ExamSession[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedSession, setSelectedSession] = useState<ExamSession | null>(null);
  const [showAllowContinueDialog, setShowAllowContinueDialog] = useState(false);
  const [showEndExamDialog, setShowEndExamDialog] = useState(false);
  const [showViolationsDialog, setShowViolationsDialog] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  
  // Message feature states
  const [selectedSessions, setSelectedSessions] = useState<string[]>([]);
  const [showMessageDialog, setShowMessageDialog] = useState(false);
  const [selectedMessageIndex, setSelectedMessageIndex] = useState<number | string>('');
  const [customMessage, setCustomMessage] = useState('');
  const [messageTarget, setMessageTarget] = useState<'selected' | 'individual' | 'all'>('individual');
  const [individualTargetId, setIndividualTargetId] = useState<string | null>(null);

  const fetchData = async () => {
    if (!examId) return;


    try {
      // 1. Load exam details
      const { data: examData, error: examError } = await supabase
        .from('exams')
        .select('id, exam_name, exam_code, max_violations, auto_submit_on_violations')
        .eq('id', examId)
        .maybeSingle();

      if (examData) {
        setExam(examData);
      }

      setSessions((await examSessions(examId, 'id, registration_id, start_time, end_time, is_completed, is_auto_submitted, violation_count, proctoring_violations, exam_status, submitted_at')) as ExamSession[]);
    } catch (error) {
      console.error('[SessionManagement] Fatal error in fetchData:', error);
      toast.error('Failed to load exam sessions');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();

    // Subscribe to real-time updates for violations
    const channel = supabase
      .channel('session-mgmt-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'exam_sessions' }, () => fetchData())
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [examId, navigate]);

  const handleAllowContinue = async () => {
    if (!selectedSession) return;

    setIsProcessing(true);

    // Reset the session to 'resumed' status - keep violation count for tracking
    const resumePayload = {
      is_completed: false,
      is_auto_submitted: false,
      is_blocked: false,
      exam_status: 'resumed',
      submitted_at: null,
      resume_allowed_at: new Date().toISOString(),
      // Keep violation_count for tracking
    };

    const { error: resetError } = await supabase.from('exam_sessions').update(resumePayload).eq('id', selectedSession.id);

    if (resetError) {
      console.error('Failed to reset session:', resetError);
      toast.error('Failed to reset session');
    } else {
      await Promise.all([
        supabase.from('registrations').update({ exam_login_enabled: true }).eq('id', selectedSession.registration_id),
        // The result of the first attempt no longer counts
        supabase.from('results').delete().eq('session_id', selectedSession.id),
      ]);

      // The old result is gone: if results are already published, the RKB app must drop it too.
      const { data: current } = await supabase.from('exams').select('*').eq('id', examId as string).maybeSingle();
      if (current?.app_test_id && current.results_published) {
        const { data: resent } = await invokeExternalFunction<any>('publish-results', { exam_id: examId, action: 'resend' });
        if (!resent?.success) toast.error('The RKB app still shows the old result. Use Send to app again on the Results page.');
      }

      toast.success('Student can now continue the exam. They will resume from where they left off.');
      fetchData();
    }

    setIsProcessing(false);
    setShowAllowContinueDialog(false);
    setSelectedSession(null);
  };

  const handleEndExam = async () => {
    if (!selectedSession) return;

    setIsProcessing(true);

    try {
      // Call the edge function to properly grade and end the exam, instead of just updating the table
      const { data, error } = await invokeExternalFunction<any>('submit-exam', {
        session_id: selectedSession.id,
        is_auto_submit: false, 
        is_terminated_by_admin: true,
      });

      if (error) {
        throw error;
      }

      if (!data?.success) {
        throw new Error(data?.error || 'Submission failed');
      }

      // Signal the student's browser to submit and close immediately
      try {
        const channel = supabase.channel(`exam_messages_${examId}`);
        await channel.send({
          type: 'broadcast',
          event: 'force_end',
          payload: {
            sessionId: selectedSession.id
          }
        });
      } catch (broadcastErr) {
        console.warn('Failed to send force_end broadcast:', broadcastErr);
      }

      toast.success('Exam has been ended for this student and results calculated');
      fetchData();
    } catch (error: any) {
      console.error('Error ending exam via submit-exam:', error);
      
      // Fallback: If edge function fails, at least close the session
      const { error: fallbackError } = await supabase
        .from('exam_sessions')
        .update({
          is_completed: true,
          end_time: new Date().toISOString(),
        })
        .eq('id', selectedSession.id);

      if (fallbackError) {
        toast.error('Failed to end exam');
      } else {
        toast.warning('Exam ended, but result calculation may have been delayed.');
        fetchData();
      }
    }

    setIsProcessing(false);
    setShowEndExamDialog(false);
    setSelectedSession(null);
  };

  const handleSelectSession = (sessionId: string, checked: boolean) => {
    if (checked) {
      setSelectedSessions(prev => [...prev, sessionId]);
    } else {
      setSelectedSessions(prev => prev.filter(id => id !== sessionId));
    }
  };

  const handleSelectAllActive = (checked: boolean) => {
    if (checked) {
      setSelectedSessions(activeSessions.map(s => s.id));
    } else {
      setSelectedSessions([]);
    }
  };

  const handleSendMessage = async () => {
    let targetIds: string[] = [];
    if (messageTarget === 'individual' && individualTargetId) {
      targetIds = [individualTargetId];
    } else if (messageTarget === 'selected') {
      targetIds = selectedSessions;
    } else if (messageTarget === 'all') {
      targetIds = activeSessions.map(s => s.id);
    }

    if (targetIds.length === 0) {
      toast.error('No students selected to send message');
      return;
    }

    let finalMessage = customMessage;
    if (typeof selectedMessageIndex === 'number') {
      finalMessage = PREDEFINED_MESSAGES[selectedMessageIndex].content;
    }

    if (!finalMessage.trim()) {
      toast.error('Message content cannot be empty');
      return;
    }

    setIsProcessing(true);
    
    try {
      // Use Supabase realtime broadcast to send messages instantly
      const channel = supabase.channel(`exam_messages_${examId}`);
      await channel.send({
        type: 'broadcast',
        event: 'admin_msg',
        payload: {
          sessionIds: targetIds,
          message: finalMessage
        }
      });
      
      toast.success(`Message sent to ${targetIds.length} student(s)`);
      setShowMessageDialog(false);
      setCustomMessage('');
      setSelectedMessageIndex('');
      if (messageTarget === 'selected') {
        setSelectedSessions([]);
      }
    } catch (error) {
      console.error('Error sending message:', error);
      toast.error('Failed to send message');
    } finally {
      setIsProcessing(false);
    }
  };

  const getStatusBadge = (session: ExamSession) => {
    if (session.exam_status === 'terminated_by_admin') {
      return <Badge variant="destructive">Ended by admin</Badge>;
    }
    if (session.is_auto_submitted) {
      return <Badge variant="destructive">Submitted for violations</Badge>;
    }
    if (session.is_completed) {
      return <Badge className="bg-success/10 text-success">Completed</Badge>;
    }
    if (session.start_time) {
      return <Badge className="bg-muted text-foreground">Writing</Badge>;
    }
    return <Badge variant="secondary">Not started</Badge>;
  };
  
  const SessionActions = ({ session, isMobile = false }: { session: ExamSession, isMobile?: boolean }) => {
    return (
      <div className={isMobile ? "flex flex-wrap gap-2 w-full" : "flex justify-end gap-2"}>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setSelectedSession(session);
            setShowViolationsDialog(true);
          }}
          className={isMobile ? "flex-1 text-xs px-2" : ""}
        >
          <Eye className="w-4 h-4 mr-1" />
          View
        </Button>
        
        {!session.is_completed && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setIndividualTargetId(session.id);
              setMessageTarget('individual');
              setShowMessageDialog(true);
            }}
            className={isMobile ? "flex-1 text-xs px-2" : ""}
          >
            <MessageSquare className="w-4 h-4 mr-1" />
            Message
          </Button>
        )}

        {session.is_completed && (
          <Button
            size="sm"
            variant="default"
            className={cn("bg-warning hover:bg-warning/90", isMobile ? "flex-1 text-xs px-2" : "")}
            onClick={() => {
              setSelectedSession(session);
              setShowAllowContinueDialog(true);
            }}
            title="Resume Exam for student"
          >
            <RotateCcw className="w-4 h-4 mr-1" />
            Resume Exam
          </Button>
        )}

        {!session.is_completed && !session.is_auto_submitted && (
          <Button
            size="sm"
            variant="destructive"
            onClick={() => {
              setSelectedSession(session);
              setShowEndExamDialog(true);
            }}
            className={isMobile ? "flex-1 text-xs px-2" : ""}
          >
            <StopCircle className="w-4 h-4 mr-1" />
            End
          </Button>
        )}
        
        {session.is_completed && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigate(`/admin/session/${session.id}/review`)}
            className={isMobile ? "flex-1 text-xs px-2" : ""}
          >
            <CheckSquare className="w-4 h-4 mr-1" />
            Review
          </Button>
        )}
      </div>
    );
  };

  const autoSubmittedSessions = sessions.filter(s => s.is_auto_submitted);
  const activeSessions = sessions.filter(s => s.start_time && !s.is_completed);

  if (isLoading) {
    return (
      <AdminLayout title="Students writing"><Loading /></AdminLayout>
    );
  }

  return (
    <AdminLayout 
      title="Students writing"
      description={exam?.exam_name}
    >


      <div className="space-y-6">
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm"><Link to={`/admin/exams/${examId}`}><ArrowLeft className="mr-1.5 h-4 w-4" />Exam details</Link></Button>
          <Button asChild variant="outline" size="sm"><Link to={`/admin/exams/${examId}/monitoring`}>Live cameras</Link></Button>
        </div>

        <Figures items={[['Started', sessions.length], ['Writing now', activeSessions.length], ['Submitted for violations', autoSubmittedSessions.length], ['Violations allowed', exam?.max_violations || 3]]} />

        {/* Auto-Submitted Sessions Alert */}
        {autoSubmittedSessions.length > 0 && (
          <Card className="border-destructive">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-destructive">
                <AlertTriangle className="w-5 h-5" />
                Submitted because of violations
              </CardTitle>
              <CardDescription>
                These students crossed {exam?.max_violations || 3} violations. You can let them continue or leave the exam ended.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0 sm:p-6">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Student</TableHead>
                      <TableHead>Registration #</TableHead>
                      <TableHead>Violations</TableHead>
                      <TableHead>Auto-Submitted At</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {autoSubmittedSessions.map((session) => (
                      <TableRow key={session.id}>
                        <TableCell>
                          <div>
                            <p className="font-medium">{session.registration.student.full_name}</p>
                            <p className="text-sm text-muted-foreground">{session.registration.student.email}</p>
                          </div>
                        </TableCell>
                        <TableCell>{session.registration.registration_number}</TableCell>
                        <TableCell>
                          <Badge variant="destructive">{session.violation_count || 0}</Badge>
                        </TableCell>
                        <TableCell>
                          {session.submitted_at ? format(new Date(session.submitted_at), 'PPp') : 'N/A'}
                        </TableCell>
                        <TableCell className="text-right space-x-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setSelectedSession(session);
                              setShowViolationsDialog(true);
                            }}
                          >
                            <Eye className="w-4 h-4 mr-1" />
                            View
                          </Button>
                          <Button
                            size="sm"
                            variant="default"
                            className="bg-warning hover:bg-warning/90"
                            onClick={() => {
                              setSelectedSession(session);
                              setShowAllowContinueDialog(true);
                            }}
                            title="Resume Exam for student"
                          >
                            <RotateCcw className="w-4 h-4 mr-1" />
                            Resume Exam
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* All Sessions */}
        <Card>
          <CardHeader className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <CardTitle>All students</CardTitle>
            </div>
            <div className="flex flex-wrap gap-2 w-full sm:w-auto">
              <Button 
                variant="outline" 
                onClick={() => {
                  setMessageTarget('selected');
                  setShowMessageDialog(true);
                }}
                disabled={selectedSessions.length === 0}
                className="gap-2 flex-1 sm:flex-none"
              >
                <MessageSquare className="w-4 h-4" />
                Send message ({selectedSessions.length})
              </Button>
              <Button
                variant="outline"
                className="flex-1 sm:flex-none"
                disabled={!sessions.length}
                onClick={() => downloadCsv('exam-sessions', sessions, [
                  { header: 'Registration No', value: (s) => s.registration?.registration_number },
                  { header: 'Name', value: (s) => s.registration?.student?.full_name },
                  { header: 'Email', value: (s) => s.registration?.student?.email },
                  { header: 'Status', value: (s) => s.exam_status },
                  { header: 'Started', value: (s) => s.start_time },
                  { header: 'Submitted', value: (s) => s.submitted_at },
                  { header: 'Auto-submitted', value: (s) => (s.is_auto_submitted ? 'yes' : 'no') },
                  { header: 'Violations (counted)', value: (s) => s.violation_count },
                  {
                    header: 'Violation log',
                    value: (s) => (Array.isArray(s.proctoring_violations) ? s.proctoring_violations : [])
                      .map((v) => {
                        const r = v as { type?: string; timestamp?: string; counted?: boolean };
                        return `${r.timestamp ?? ''} ${r.type ?? ''}${r.counted === false ? ' (warning)' : ''}`;
                      })
                      .join(' | '),
                  },
                ])}
              >
                <Download className="w-4 h-4 mr-2" />
                Export CSV
              </Button>
              <Button variant="outline" onClick={fetchData} className="flex-1 sm:flex-none">
                <RefreshCw className="w-4 h-4 mr-2" />
                Refresh
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-0 sm:p-6">
            {sessions.length === 0 ? (
              <div className="text-center py-12 text-muted-foreground">
                No exam sessions found
              </div>
            ) : (
              <>
                {/* Desktop Table View */}
                <div className="hidden md:block overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-[50px]">
                          <Checkbox 
                            checked={selectedSessions.length === activeSessions.length && activeSessions.length > 0}
                            onCheckedChange={handleSelectAllActive}
                            aria-label="Select all active"
                          />
                        </TableHead>
                        <TableHead>Student</TableHead>
                        <TableHead>Registration #</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Violations</TableHead>
                        <TableHead>Started</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {sessions.map((session) => (
                        <TableRow key={session.id}>
                          <TableCell>
                            <Checkbox 
                              checked={selectedSessions.includes(session.id)}
                              onCheckedChange={(checked) => handleSelectSession(session.id, !!checked)}
                              disabled={session.is_completed}
                              aria-label={`Select ${session.registration.student.full_name}`}
                            />
                          </TableCell>
                          <TableCell>
                            <div>
                              <p className="font-medium">{session.registration.student.full_name}</p>
                              <p className="text-sm text-muted-foreground">{session.registration.student.email}</p>
                            </div>
                          </TableCell>
                          <TableCell>{session.registration.registration_number}</TableCell>
                          <TableCell>{getStatusBadge(session)}</TableCell>
                          <TableCell>
                            <Badge variant={session.violation_count > 0 ? "destructive" : "secondary"}>
                              {session.violation_count || 0}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            {session.start_time ? format(new Date(session.start_time), 'PPp') : 'Not started'}
                          </TableCell>
                          <TableCell className="text-right space-x-2">
                            <SessionActions session={session} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                {/* Mobile Card View */}
                <div className="md:hidden space-y-4">
                  {sessions.map((session) => (
                    <Card key={session.id} className={cn(
                      "overflow-hidden border-l-4",
                      session.is_completed ? "border-l-success" : 
                      session.start_time ? "border-l-foreground" : "border-l-border"
                    )}>
                      <CardContent className="p-4">
                        <div className="flex justify-between items-start mb-3">
                          <div className="flex items-start gap-3">
                            <Checkbox 
                              checked={selectedSessions.includes(session.id)}
                              onCheckedChange={(checked) => handleSelectSession(session.id, !!checked)}
                              disabled={session.is_completed}
                              className="mt-1"
                            />
                            <div>
                              <p className="font-bold">{session.registration.student.full_name}</p>
                              <p className="text-xs text-muted-foreground">{session.registration.registration_number}</p>
                            </div>
                          </div>
                          {getStatusBadge(session)}
                        </div>

                        <div className="grid grid-cols-2 gap-4 mb-4 text-sm">
                          <div>
                            <p className="text-muted-foreground text-xs uppercase font-semibold">Violations</p>
                            <Badge variant={session.violation_count > 0 ? "destructive" : "secondary"} className="mt-1">
                              {session.violation_count || 0} / {exam?.max_violations || 3}
                            </Badge>
                          </div>
                          <div>
                            <p className="text-muted-foreground text-xs uppercase font-semibold">Started At</p>
                            <p className="mt-1 text-xs">
                              {session.start_time ? format(new Date(session.start_time), 'MMM d, h:mm a') : 'Not started'}
                            </p>
                          </div>
                        </div>

                        <div className="flex gap-2 pt-3 border-t border-dashed">
                          <SessionActions session={session} isMobile />
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Allow Continue Dialog */}
      <AlertDialog open={showAllowContinueDialog} onOpenChange={setShowAllowContinueDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Resume Exam for Student?</AlertDialogTitle>
            <AlertDialogDescription>
              This will unblock the session and allow the student to resume their exam.
              The student will need to log in again to resume.
              <br /><br />
              <strong>Student:</strong> {selectedSession?.registration.student.full_name}
              <br />
              <strong>Current Violations:</strong> {selectedSession?.violation_count || 0}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isProcessing}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleAllowContinue} disabled={isProcessing}>
              {isProcessing ? 'Processing...' : 'Resume Exam'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* End Exam Dialog */}
      <AlertDialog open={showEndExamDialog} onOpenChange={setShowEndExamDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>End Exam for Student?</AlertDialogTitle>
            <AlertDialogDescription>
              This will immediately end the exam for this student. Their current answers will be saved.
              <br /><br />
              <strong>Student:</strong> {selectedSession?.registration.student.full_name}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isProcessing}>Cancel</AlertDialogCancel>
            <AlertDialogAction 
              onClick={handleEndExam} 
              disabled={isProcessing}
              className="bg-destructive hover:bg-destructive/90"
            >
              {isProcessing ? 'Processing...' : 'End Exam'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Violations Detail Dialog */}
      <Dialog open={showViolationsDialog} onOpenChange={setShowViolationsDialog}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Violation Details</DialogTitle>
            <DialogDescription>
              Violations recorded for {selectedSession?.registration.student.full_name}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex justify-between items-center p-4 bg-muted rounded-lg">
              <span className="font-medium">Total Violations:</span>
              <Badge variant="destructive" className="text-lg px-3 py-1">
                {selectedSession?.violation_count || 0}
              </Badge>
            </div>
            
            {selectedSession?.proctoring_violations && Array.isArray(selectedSession.proctoring_violations) && (
              <div className="space-y-2">
                <h4 className="font-medium">Violation Log:</h4>
                <div className="max-h-60 overflow-y-auto space-y-2">
                  {(selectedSession.proctoring_violations as any[]).map((violation, index) => (
                    <div key={index} className="p-3 border rounded-lg text-sm">
                      <div className="flex justify-between">
                        <span className="font-medium">
                          {violation.type || 'Violation'}
                          {violation.counted === false && (
                            <span className="ml-2 text-xs font-normal text-warning">auto-warning · not counted</span>
                          )}
                        </span>
                        <span className="text-muted-foreground">
                          {violation.timestamp ? format(new Date(violation.timestamp), 'PPp') : 'N/A'}
                        </span>
                      </div>
                      {violation.details && (
                        <p className="text-xs text-muted-foreground mt-1">{violation.details}</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
            
            {(!selectedSession?.proctoring_violations || 
              !Array.isArray(selectedSession.proctoring_violations) || 
              selectedSession.proctoring_violations.length === 0) && (
              <p className="text-muted-foreground text-center py-4">
                No detailed violation log available
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Send Message Dialog */}
      <Dialog open={showMessageDialog} onOpenChange={setShowMessageDialog}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Send Message to Student(s)</DialogTitle>
            <DialogDescription>
              {messageTarget === 'individual' && 'Send an instant popup message to the selected student.'}
              {messageTarget === 'selected' && `Send an instant popup message to ${selectedSessions.length} selected student(s).`}
              {messageTarget === 'all' && `Send an instant popup message to all ${activeSessions.length} active student(s).`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-6 py-4">
            <div className="space-y-4">
              <Label className="text-base font-semibold">Select a predefined message</Label>
              <RadioGroup 
                value={selectedMessageIndex.toString()} 
                onValueChange={(val) => {
                  setSelectedMessageIndex(val === 'custom' ? 'custom' : parseInt(val));
                  if (val !== 'custom') setCustomMessage('');
                }}
                className="grid grid-cols-1 md:grid-cols-2 gap-4"
              >
                {PREDEFINED_MESSAGES.map((msg, index) => (
                  <div key={index} className="flex items-start space-x-2 p-3 border rounded-lg bg-card hover:bg-accent/50 cursor-pointer" onClick={() => {
                    setSelectedMessageIndex(index);
                    setCustomMessage('');
                  }}>
                    <RadioGroupItem value={index.toString()} id={`msg-${index}`} className="mt-1" />
                    <Label htmlFor={`msg-${index}`} className="flex-1 cursor-pointer">
                      <p className="font-semibold">{msg.title}</p>
                      <p className="text-xs text-muted-foreground whitespace-pre-wrap mt-1">{msg.content}</p>
                    </Label>
                  </div>
                ))}
                
                <div className="flex items-start space-x-2 p-3 border rounded-lg bg-card hover:bg-accent/50 cursor-pointer" onClick={() => setSelectedMessageIndex('custom')}>
                  <RadioGroupItem value="custom" id="msg-custom" className="mt-1" />
                  <Label htmlFor="msg-custom" className="flex-1 cursor-pointer">
                    <p className="font-semibold">Custom Message</p>
                    <p className="text-xs text-muted-foreground mt-1">Write your own message</p>
                  </Label>
                </div>
              </RadioGroup>
            </div>

            {selectedMessageIndex === 'custom' && (
              <div className="space-y-2">
                <Label>Custom Message Content</Label>
                <Textarea 
                  value={customMessage}
                  onChange={(e) => setCustomMessage(e.target.value)}
                  placeholder="Enter your message here..."
                  className="min-h-[100px]"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-4">
              <Button variant="outline" onClick={() => setShowMessageDialog(false)} disabled={isProcessing}>
                Cancel
              </Button>
              <Button onClick={handleSendMessage} disabled={isProcessing}>
                {isProcessing ? 'Sending...' : 'Send Message'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </AdminLayout>
  );
};

export default SessionManagement;
