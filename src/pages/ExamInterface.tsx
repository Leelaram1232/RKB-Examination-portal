import { optionLetters } from '../../supabase/functions/_shared/scoring';
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Flag, RotateCcw, Send, AlertTriangle, Maximize, MessageSquare, Eye, RefreshCw, User, Clock, Shield, CheckSquare, Check, Cloud, Loader2, WifiOff, Calculator, Languages } from 'lucide-react';
import { supabase, invokeExternalFunction } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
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
import { useToast } from '@/hooks/use-toast';
import { ExamHeader } from '@/components/exam/ExamHeader';
import { QuestionPanel } from '@/components/exam/QuestionPanel';
import { NavigationGrid, QuestionStatus } from '@/components/exam/NavigationGrid';
import { Card, CardContent } from '@/components/ui/card';
import { CameraMonitor } from '@/components/exam/CameraMonitor';
import { ScientificCalculator } from '@/components/exam/ScientificCalculator';
import { shuffleQuestions, optionPermutation, type OptionKey } from '@/lib/shuffle';
import { AudioMonitor } from '@/components/exam/AudioMonitor';
import { ScreenCapture } from '@/components/exam/ScreenCapture';
import { ExamBlockedOverlay } from '@/components/exam/ExamBlockedOverlay';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { sendProctoringEvent } from '@/lib/proctoring';
import { Room, createLocalVideoTrack } from 'livekit-client';

interface Question {
  id: string;
  question_number: number;
  question_text: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  section_name: string;
  subject_name: string | null;
  subject_id: string | null;
  marks: number;
  question_type?: 'MCQ' | 'MULTI' | 'NUMERICAL' | 'MATCH_COLUMN' | null;
  negative_marks?: number | null;
  // Image fields
  image_url?: string | null;
  option_a_image?: string | null;
  option_b_image?: string | null;
  option_c_image?: string | null;
  option_d_image?: string | null;
  question_text_alt?: string | null;
  option_a_alt?: string | null;
  option_b_alt?: string | null;
  option_c_alt?: string | null;
  option_d_alt?: string | null;
}

interface ExamSession {
  session_id: string;
  registration_id: string;
  registration_number: string;
  student_name: string;
  start_time: string;
  is_resume: boolean;
  ends_at?: number; // from the server's time left
  questions: Question[];
  existing_answers: { question_id: string; selected_option: string | null; text_answer?: string | null; is_marked_for_review: boolean }[];
  exam: {
    id: string;
    exam_name: string;
    duration_minutes: number;
    instructions: string | null;
    total_marks: number;
    negative_marking: boolean;
    negative_mark_value: number | null;
    proctoring_enabled: boolean | null;
    max_violations: number | null;
    auto_submit_on_violations: boolean | null;
    voice_monitoring_enabled: boolean | null;
    screen_recording_enabled: boolean | null;
    liberty_level: string | null;
    calculator_enabled?: boolean;
    submit_only_at_end?: boolean;
    shuffle_questions?: boolean;
    shuffle_options?: boolean;
    secondary_language?: string | null;
  };
}

interface Answer {
  question_id: string;
  selected_option: string | null;
  text_answer?: string | null;
  is_marked_for_review: boolean;
}

interface ViolationRecord {
  type: string;
  timestamp: string;
  details?: string;
}

export default function ExamInterface() {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [session, setSession] = useState<ExamSession | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<Map<string, Answer>>(new Map());
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [activeSection, setActiveSection] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);
  const [syncStatus, setSyncStatus] = useState<'synced' | 'syncing' | 'offline' | 'error'>('synced');
  const [unsyncedAnswers, setUnsyncedAnswers] = useState<Set<string>>(new Set());
  const [showSubmitDialog, setShowSubmitDialog] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [endTime, setEndTime] = useState<Date | null>(null);
  const [tempNumericalAnswer, setTempNumericalAnswer] = useState<string>('');
  
  // Fullscreen and violation tracking
  const [violationCount, setViolationCount] = useState(0);
  const [violations, setViolations] = useState<ViolationRecord[]>([]);
  const [showViolationWarning, setShowViolationWarning] = useState(false);
  const [lastViolationType, setLastViolationType] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  
  // Admin message states
  const [adminMessage, setAdminMessage] = useState('');
  const [showAdminMessageDialog, setShowAdminMessageDialog] = useState(false);

  const hasInitialized = useRef(false);
  const violationRef = useRef(0);
  const submittingRef = useRef(false);
  const savesInFlight = useRef(new Set<Promise<unknown>>());
  const saveEverythingRef = useRef<() => Promise<unknown>>(async () => {});
  const violationsRef = useRef<ViolationRecord[]>([]);
  const livekitRoomRef = useRef<Room | null>(null);
  const screenPickerOpenRef = useRef(false);
  
  // Get proctoring settings from exam
  const proctoringEnabled = session?.exam?.proctoring_enabled ?? false;
  const voiceMonitoringEnabled = session?.exam?.voice_monitoring_enabled ?? false;
  const screenRecordingEnabled = session?.exam?.screen_recording_enabled ?? false;
  const maxViolations = session?.exam?.max_violations ?? 3;
  const autoSubmitOnViolations = session?.exam?.auto_submit_on_violations ?? true;

  // Use heartbeat hook to keep session alive
  useHeartbeat({
    sessionId: session?.session_id,
    interval: 5000,
    enabled: !isBlocked && !isSubmitting
  });

  // Get unique sections (preferring subject_name over section_name)
  const sections = [...new Set(questions.map((q) => q.subject_name || q.section_name))];

  // Filter questions by section (using subject_name or section_name)
  const sectionQuestions = questions.filter(
    (q) => !activeSection || (q.subject_name || q.section_name) === activeSection
  );

  const currentQuestion = sectionQuestions[currentQuestionIndex];
  const lastInSection = currentQuestionIndex >= sectionQuestions.length - 1;
  const nextSection = sections[sections.indexOf(activeSection) + 1];
  // The exam's setting. The timer submits by itself at the end.
  const submitLocked = !!session?.exam?.submit_only_at_end;
  const [showCalculator, setShowCalculator] = useState(false);
  const [showAltLanguage, setShowAltLanguage] = useState(false);
  const secondaryLanguage = session?.exam?.secondary_language || null;
  const hasAltText = useMemo(() => !!secondaryLanguage && questions.some((q) => q.question_text_alt), [secondaryLanguage, questions]);
  const currentOptionOrder = useMemo(() => {
    if (!currentQuestion || !session?.exam?.shuffle_options || (currentQuestion.question_type || 'MCQ') === 'NUMERICAL') return null;
    const present = (['A', 'B', 'C', 'D'] as OptionKey[]).filter((k) => {
      const q = currentQuestion as unknown as Record<string, unknown>;
      return q[`option_${k.toLowerCase()}`] || q[`option_${k.toLowerCase()}_image`];
    });
    return optionPermutation(currentQuestion.id, session.session_id, present);
  }, [currentQuestion, session]);
  // With shuffling, number by position (matches the navigation grid) instead of the original number
  const currentDisplayNumber = session?.exam?.shuffle_questions && currentQuestion ? currentQuestionIndex + 1 : undefined;

  // Save violation to database
  const saveViolationToDatabase = useCallback(async (type: string, count: number, allViolations: ViolationRecord[]) => {
    if (!session) return;

    try {
      // Server appends the record and increments the count (students cannot write exam_sessions directly)
      await sendProctoringEvent(session.session_id, 'violation', { type, details: `client count ${count}` });
    } catch (error) {
      console.error('Failed to save violation:', error);
    }
  }, [session]);

  // Block exam session
  const blockExamSession = useCallback(async () => {
    if (!session) return;

    try {
      await sendProctoringEvent(session.session_id, 'block');
      
      setIsBlocked(true);
    } catch (error) {
      console.error('Failed to block session:', error);
    }
  }, [session]);

  // Load session and questions
  useEffect(() => {
    if (hasInitialized.current) return;
    hasInitialized.current = true;

    const loadExamData = async () => {
      const sessionData = sessionStorage.getItem('examSession');
      if (!sessionData) {
        toast({
          title: 'Session Not Found',
          description: 'Please login to access the exam',
          variant: 'destructive',
        });
        navigate(`/exam/${examId}/login`);
        return;
      }

      const parsedSession: ExamSession = JSON.parse(sessionData);
      setSession(parsedSession);

      // ends_at keeps the real end after closing the browser and coming back.
      const end = new Date(parsedSession.ends_at ?? new Date(parsedSession.start_time).getTime() + parsedSession.exam.duration_minutes * 60 * 1000);
      setEndTime(end);

      // Use questions from session (fetched during login via edge function)
      const questionsData = parsedSession.questions || [];
      
      if (questionsData.length === 0) {
        toast({
          title: 'No Questions',
          description: 'No questions are available for this exam. Please contact admin.',
          variant: 'destructive',
        });
        navigate('/');
        return;
      }

      // Per-student order (deterministic from the session id, so a refresh keeps the same order)
      const ordered = parsedSession.exam?.shuffle_questions
        ? shuffleQuestions(questionsData, parsedSession.session_id)
        : questionsData;
      setQuestions(ordered);
      setActiveSection(ordered[0]?.subject_name || ordered[0]?.section_name || '');

      // Load existing answers from session (for resume)
      if (parsedSession.existing_answers && parsedSession.existing_answers.length > 0) {
        const answersMap = new Map<string, Answer>();
        parsedSession.existing_answers.forEach((ans) => {
          answersMap.set(ans.question_id, {
            question_id: ans.question_id,
            selected_option: ans.selected_option,
            text_answer: ans.text_answer ?? null, // numerical and multiple-correct answers
            is_marked_for_review: ans.is_marked_for_review || false,
          });
        });
        setAnswers(answersMap);
      }

      // Check if session is blocked
      const sessionStatus = await sendProctoringEvent<any>(parsedSession.session_id, 'status');
 
      if (sessionStatus?.is_blocked) {
        setIsBlocked(true);
        setViolationCount(sessionStatus.violation_count || 0);
      } else if (sessionStatus) {
        setViolationCount(sessionStatus.violation_count || 0);
        violationRef.current = sessionStatus.violation_count || 0;
        if (sessionStatus.proctoring_violations && Array.isArray(sessionStatus.proctoring_violations)) {
          setViolations(sessionStatus.proctoring_violations as unknown as ViolationRecord[]);
          violationsRef.current = sessionStatus.proctoring_violations as unknown as ViolationRecord[];
        }
      }
 
      // Load local backup if it exists (very important for network resilience)
      const backup = localStorage.getItem(`exam_backup_${parsedSession.session_id}`);
      if (backup) {
        try {
          const backupAnswers = JSON.parse(backup);
          setAnswers(prev => {
            const merged = new Map(prev);
            Object.entries(backupAnswers).forEach(([qid, ans]: [string, any]) => {
              merged.set(qid, ans);
            });
            return merged;
          });
          console.log('[BACKUP] Restored answers from localStorage');
        } catch (e) {
          console.error('[BACKUP] Failed to parse local backup:', e);
        }
      }
 
      setIsLoading(false);
    };

    loadExamData();

    return () => {
      // Clean up LiveKit connection if still active when component unmounts.
      if (livekitRoomRef.current) {
        livekitRoomRef.current.disconnect();
        livekitRoomRef.current = null;
      }
    };
  }, [examId, navigate, toast]);

  // Real-time questions update subscription
  useEffect(() => {
    if (!session?.exam?.id) return;

    const channel = supabase
      .channel(`public:questions:exam_id=eq.${session.exam.id}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'questions',
          filter: `exam_id=eq.${session.exam.id}`,
        },
        (payload) => {
          console.log('[Real-time] Question updated from admin:', payload.new);
          setQuestions((prevQuestions) => {
            const updatedIndex = prevQuestions.findIndex((q) => q.id === payload.new.id);
            if (updatedIndex === -1) return prevQuestions;
            
            const newQuestions = [...prevQuestions];
            // Merge payload.new while preserving joined fields like subject_name
            newQuestions[updatedIndex] = { ...prevQuestions[updatedIndex], ...payload.new as any };
            return newQuestions;
          });
          
          toast({
            title: 'Question Updated',
            description: 'A question was just updated by the administrator.',
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [session?.exam?.id, toast]);

  // Real-time admin messages subscription
  useEffect(() => {
    if (!session?.exam?.id || !session?.session_id) return;

    const channel = supabase
      .channel(`exam_messages_${session.exam.id}`)
      .on(
        'broadcast',
        { event: 'admin_msg' },
        (payload) => {
          console.log('[Real-time] Admin message received:', payload);
          if (payload.payload?.sessionIds?.includes(session.session_id)) {
            setAdminMessage(payload.payload.message);
            setShowAdminMessageDialog(true);
          }
        }
      )
      .on(
        'broadcast',
        { event: 'force_end' },
        (payload) => {
          console.log('[Real-time] Force end received:', payload);
          if (payload.payload?.sessionId === session.session_id) {
            toast({
              title: 'Exam Terminated',
              description: 'Your exam session has been ended by the administrator.',
              variant: 'destructive',
            });
            handleSubmit(false, true);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [session?.exam?.id, session?.session_id]);

  // Start LiveKit camera streaming once we have a valid session + exam id
  useEffect(() => {
    if (!session?.session_id || !session.exam?.id) return;

    let cancelled = false;

    const startStreaming = async () => {
      try {
        // Avoid creating multiple rooms if effect re-runs
        if (livekitRoomRef.current) return;

        const { data, error } = await invokeExternalFunction<any>('get-stream-token', {
          exam_id: session.exam.id,
          session_id: session.session_id,
          role: 'student',
        });
        if (error || !data || cancelled) {
          console.error('get-stream-token error:', error);
          return;
        }

        const room = new Room();
        await room.connect(data.url, data.token);
        livekitRoomRef.current = room;
        
        const camTrack = await createLocalVideoTrack();
        await room.localParticipant.publishTrack(camTrack, { name: 'camera' });

        console.log('[LiveKit] Student camera track published for session', session.session_id);
      } catch (e) {
        console.error('[LiveKit] Failed to start streaming:', e);
      }
    };

    startStreaming();

    return () => {
      cancelled = true;
      if (livekitRoomRef.current) {
        livekitRoomRef.current.disconnect();
        livekitRoomRef.current = null;
      }
    };
  }, [session?.session_id, session?.exam?.id, invokeExternalFunction]);

  // Sync numerical answer when question changes
  useEffect(() => {
    if (currentQuestion && currentQuestion.question_type === 'NUMERICAL') {
      const existingAnswer = answers.get(currentQuestion.id);
      setTempNumericalAnswer(existingAnswer?.text_answer || '');
    }
  }, [currentQuestion, answers]);

  // Online/Offline listeners
  useEffect(() => {
    const handleOnline = () => {
      console.log('[NETWORK] Connection restored. Triggering sync...');
      setSyncStatus('syncing');
      // Sync will be picked up by the retry interval
    };
    const handleOffline = () => {
      console.log('[NETWORK] Connection lost.');
      setSyncStatus('offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Background sync effect for unsynced answers
  useEffect(() => {
    if (unsyncedAnswers.size === 0 || !navigator.onLine) return;

    const interval = setInterval(() => {
      console.log(`[SYNC] Attempting to sync ${unsyncedAnswers.size} unsynced answers...`);
      const qid = Array.from(unsyncedAnswers)[0]; // Try the first one
      const ans = answers.get(qid);
      if (ans) {
        saveAnswer(ans.question_id, ans.selected_option, ans.text_answer || null, ans.is_marked_for_review, 0, true);
      }
    }, 10000); // Try every 10 seconds

    return () => clearInterval(interval);
  }, [unsyncedAnswers, answers]);

  // Save answer to database via edge function with retry logic
  const saveAnswer = useCallback(
    async (
      questionId: string, 
      selectedOption: string | null, 
      textAnswer: string | null, 
      isMarkedForReview: boolean, 
      retryCount = 0,
      isBackgroundSync = false
    ) => {
      if (!session) return;

      const maxRetries = isBackgroundSync ? 0 : 3; // Don't chain retries during background sync
      
      // Update local state and backup immediately
      setAnswers((prev) => {
        const newMap = new Map(prev);
        const ans = {
          question_id: questionId,
          selected_option: selectedOption,
          text_answer: textAnswer,
          is_marked_for_review: !!isMarkedForReview,
        };
        newMap.set(questionId, ans);
        
        // Save full map to localStorage for persistence across reloads
        const backupData = Object.fromEntries(newMap);
        localStorage.setItem(`exam_backup_${session.session_id}`, JSON.stringify(backupData));
        
        return newMap;
      });

      if (!isBackgroundSync) {
        setUnsyncedAnswers(prev => new Set(prev).add(questionId));
        setSyncStatus('syncing');
      }

      try {
        const payload = {
          session_id: session.session_id,
          question_id: questionId,
          selected_option: selectedOption,
          text_answer: textAnswer,
          is_marked_for_review: !!isMarkedForReview,
        };
        
        const saving = invokeExternalFunction<any>('save-answer', payload);
        savesInFlight.current.add(saving);
        const { data: result, error: invocationError } = await saving.finally(() => savesInFlight.current.delete(saving));

        if (invocationError || !result?.success) {
          throw new Error(invocationError?.message || result?.error || 'Save failed');
        }

        // Success!
        setUnsyncedAnswers(prev => {
          const next = new Set(prev);
          next.delete(questionId);
          if (next.size === 0) setSyncStatus('synced');
          return next;
        });
      } catch (err: any) {
        console.error(`[SAVE_ANSWER] Error on question ${questionId}:`, err);
        
        if (retryCount < maxRetries) {
          setTimeout(() => {
            saveAnswer(questionId, selectedOption, textAnswer, isMarkedForReview, retryCount + 1, false);
          }, (retryCount + 1) * 1000);
        } else {
          // All retries failed: keep the answer in the unsynced set + localStorage backup.
          // The background sync interval retries it through save-answer (which enforces the deadline).
          console.error('[SAVE_ANSWER] Save failed after retries; will retry in background');
          setSyncStatus(navigator.onLine ? 'error' : 'offline');
        }
      }
    },
    [session]
  );

  const saveCurrentNumericalAnswer = useCallback(() => {
    if (currentQuestion?.question_type === 'NUMERICAL') {
      const existingAnswer = answers.get(currentQuestion.id);
      // Only save if it has changed
      if (tempNumericalAnswer !== (existingAnswer?.text_answer || '')) {
        saveAnswer(
          currentQuestion.id,
          null,
          tempNumericalAnswer,
          existingAnswer?.is_marked_for_review || false
        );
      }
    }
  }, [currentQuestion, tempNumericalAnswer, answers, saveAnswer]);

  /** Before submitting: the number still in the box and every answer the server does not have yet. */
  saveEverythingRef.current = async () => {
    const waiting = new Map([...unsyncedAnswers].flatMap((id) => {
      const answer = answers.get(id);
      return answer ? [[id, answer] as const] : [];
    }));
    if (currentQuestion?.question_type === 'NUMERICAL') {
      const saved = answers.get(currentQuestion.id);
      if (tempNumericalAnswer !== (saved?.text_answer || '')) {
        waiting.set(currentQuestion.id, {
          question_id: currentQuestion.id, selected_option: null, text_answer: tempNumericalAnswer, is_marked_for_review: saved?.is_marked_for_review || false,
        });
      }
    }
    await Promise.allSettled([...savesInFlight.current]); // an older save must not arrive last
    await Promise.all([...waiting.values()].map((a) => saveAnswer(a.question_id, a.selected_option, a.text_answer || null, a.is_marked_for_review, 0, true)));
  };

  // Handle option selection
  const handleSelectOption = useCallback(
    (option: string) => {
      if (!currentQuestion) return;
      const existingAnswer = answers.get(currentQuestion.id);
      const marked = existingAnswer?.is_marked_for_review || false;
      if (currentQuestion.question_type === 'MULTI') {
        // Tapping an option adds or removes it. Saved as text ("AC").
        const chosen = optionLetters(existingAnswer?.text_answer);
        const next = chosen.includes(option) ? chosen.replace(option, '') : optionLetters(chosen + option);
        saveAnswer(currentQuestion.id, null, next || null, marked);
        return;
      }
      saveAnswer(currentQuestion.id, option, null, marked);
    },
    [currentQuestion, answers, saveAnswer]
  );

  // Clear response
  const handleClearResponse = useCallback(() => {
    if (!currentQuestion) return;
    const existingAnswer = answers.get(currentQuestion.id);
    saveAnswer(currentQuestion.id, null, null, existingAnswer?.is_marked_for_review || false);
  }, [currentQuestion, answers, saveAnswer]);

  // Mark for review
  const handleMarkForReview = useCallback(() => {
    if (!currentQuestion) return;
    const existingAnswer = answers.get(currentQuestion.id);
    
    // If it's numerical, use the temp value
    const textToSave = currentQuestion.question_type === 'NUMERICAL' 
      ? tempNumericalAnswer 
      : (existingAnswer?.text_answer || null);

    saveAnswer(
      currentQuestion.id,
      existingAnswer?.selected_option || null,
      textToSave,
      !existingAnswer?.is_marked_for_review // This will be flipped to boolean by !! in saveAnswer
    );
  }, [currentQuestion, answers, saveAnswer, tempNumericalAnswer]);

  // Navigate to question using 1-based display index
  const handleNavigate = useCallback(
    (displayNumber: number) => {
      saveCurrentNumericalAnswer();
      // displayNumber is 1-based, convert to 0-based index
      const index = displayNumber - 1;
      if (index >= 0 && index < sectionQuestions.length) {
        setCurrentQuestionIndex(index);
      }
    },
    [sectionQuestions.length, saveCurrentNumericalAnswer]
  );

  const handleNext = useCallback(() => {
    saveCurrentNumericalAnswer();
    if (currentQuestionIndex < sectionQuestions.length - 1) {
      setCurrentQuestionIndex((prev) => prev + 1);
    } else if (nextSection) {
      setActiveSection(nextSection);
      setCurrentQuestionIndex(0);
    }
  }, [currentQuestionIndex, sectionQuestions.length, nextSection, saveCurrentNumericalAnswer]);

  const askToSubmit = useCallback(() => {
    saveCurrentNumericalAnswer();
    setShowSubmitDialog(true);
  }, [saveCurrentNumericalAnswer]);

  const handlePrevious = useCallback(() => {
    saveCurrentNumericalAnswer();
    if (currentQuestionIndex > 0) {
      setCurrentQuestionIndex((prev) => prev - 1);
    }
  }, [currentQuestionIndex, saveCurrentNumericalAnswer]);

  // Submit exam
  const handleSubmit = useCallback(
    async (isAutoSubmit = false, isTerminatedByAdmin = false) => {
      // The timer asks every second once the time is over.
      if (!session || submittingRef.current) return;
      submittingRef.current = true;

      setIsSubmitting(true);
      let tooEarly = false;
      let confirmed = false;
      // The server marks what it has, so the last answers go first. A dead connection must not hold the student.
      await Promise.race([saveEverythingRef.current().catch(() => {}), new Promise((r) => setTimeout(r, 10_000))]);

      try {
        console.log('[SUBMIT] Invoking submit-exam via external backend...');
        const { data: result, error: invocationError } = await invokeExternalFunction<any>('submit-exam', {
          session_id: session.session_id,
          // Only an admin's own call counts as terminated, so ending an exam early must not look like the student's choice.
          is_auto_submit: isAutoSubmit || isTerminatedByAdmin,
          is_terminated_by_admin: isTerminatedByAdmin,
        });

        if (invocationError) {
          console.error('[SUBMIT] Function invocation error:', invocationError);
          throw invocationError;
        }

        if (result?.too_early) {
          tooEarly = true;
          toast({ title: 'Not yet', description: result.error });
          return;
        }

        if (!result || !result.success) {
          console.error('[SUBMIT] Submission rejected by server:', result?.error);
          throw new Error(result?.error || 'Submission failed');
        }

        confirmed = true;
        console.log('[SUBMIT] Success! Redirecting...');
      } catch (error: any) {
        console.error('[SUBMIT] Main submission failed:', error);
        
        // Retry the real submission a couple of times. (The old fallback wrote
        // exam_sessions directly, which RLS blocks for anonymous students, and it
        // told students their exam was saved even when no result was created.)
        for (let attempt = 1; attempt <= 2 && !confirmed; attempt++) {
          await new Promise((r) => setTimeout(r, attempt * 1500));
          try {
            const { data: retry, error: retryErr } = await invokeExternalFunction<any>('submit-exam', {
              session_id: session.session_id,
              is_auto_submit: isAutoSubmit || isTerminatedByAdmin,
              is_terminated_by_admin: isTerminatedByAdmin,
            });
            confirmed = !retryErr && !!retry?.success;
          } catch (retryError) {
            console.error('[SUBMIT] Retry failed:', retryError);
          }
        }
      } finally {
        submittingRef.current = false;
        setIsSubmitting(false);
        setShowSubmitDialog(false);
        // Except when it was too early: ALWAYS let the student out of the interface if they clicked submit
        // This prevents them from being held "hostage" by a server error
        if (!tooEarly) {
          sessionStorage.removeItem('examSession');
          navigate(`/exam/${examId}/submitted`, confirmed ? undefined : { state: { unconfirmed: session.session_id } });
        }
      }
    },
    [session, examId, navigate, toast]
  );

  // Handle time up
  const handleTimeUp = useCallback(() => {
    handleSubmit(true);
  }, [handleSubmit]);

  // Handle violation
  const handleViolation = useCallback((type: string) => {
    if (isBlocked) return;
    // Focus/fullscreen loss caused by the browser's screen-share picker is not cheating
    if (screenPickerOpenRef.current) return;
    
    // Prevent double-counting: if a violation occurred within the last 2 seconds, ignore this one.
    // (e.g. Escaping fullscreen triggers 'fullscreenchange' AND 'blur' almost instantly)
    const now = Date.now();
    const lastViolationTime = violationsRef.current.length > 0 
      ? new Date(violationsRef.current[violationsRef.current.length - 1].timestamp).getTime() 
      : 0;
      
    if (now - lastViolationTime < 2000) {
      return;
    }
    
    violationRef.current += 1;
    const newCount = violationRef.current;
    
    const newViolation: ViolationRecord = {
      type,
      timestamp: new Date().toISOString()
    };
    violationsRef.current = [...violationsRef.current, newViolation];
    
    setViolationCount(newCount);
    setViolations(violationsRef.current);
    setLastViolationType(type);
    setShowViolationWarning(true);

    // Save to database
    saveViolationToDatabase(type, newCount, violationsRef.current);

    // Check if should block or auto-submit
    if (newCount >= maxViolations) {
      if (autoSubmitOnViolations) {
        handleSubmit(true);
      } else {
        // Block the exam instead of auto-submit
        blockExamSession();
      }
    }
  }, [isBlocked, maxViolations, autoSubmitOnViolations, saveViolationToDatabase, blockExamSession, handleSubmit]);
  
  // Handle camera proctoring violation
  // Camera violations come from the automatic on-device monitor with their real type
  const handleCameraViolation = useCallback((type: string) => {
    handleViolation(type);
  }, [handleViolation]);

  const handleCameraAutoSubmit = useCallback(() => {
    handleSubmit(true);
  }, [handleSubmit]);

  // Handle audio violation
  const handleAudioViolation = useCallback((type: string) => {
    handleViolation(type);
  }, [handleViolation]);

  // Enter fullscreen
  const enterFullscreen = useCallback(async () => {
    try {
      if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
      setIsFullscreen(true);
    } catch (error) {
      console.log('Fullscreen request failed:', error);
    }
  }, []);

  // Prevent accidental navigation/refresh
  useEffect(() => {
    if (!session || isLoading) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = 'You have an exam in progress. Are you sure you want to leave?';
    };

    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [session, isLoading]);

  // Fullscreen enforcement effect
  useEffect(() => {
    if (!session || isLoading || isBlocked) return;

    // Request fullscreen on mount
    enterFullscreen();

    // Visibility change handler (tab switching)
    const handleVisibilityChange = () => {
      if (document.hidden) {
        handleViolation('Tab Switch Detected');
      }
    };

    // Window blur handler
    const handleBlur = () => {
      // Only trigger if we're in fullscreen to avoid false positives
      if (document.fullscreenElement) {
        handleViolation('Window Focus Lost');
      }
    };

    // Fullscreen exit handler
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
        if (session && !isSubmitting && !isBlocked) {
          handleViolation('Fullscreen Exited');
        }
      } else {
        setIsFullscreen(true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, [session, isLoading, isSubmitting, isBlocked, handleViolation, enterFullscreen]);

  // Get question statuses for navigation grid (using section-relative indices)
  const getQuestionStatuses = useCallback((): Map<number, QuestionStatus> => {
    const statuses = new Map<number, QuestionStatus>();

    sectionQuestions.forEach((q, index) => {
      const answer = answers.get(q.id);
      let status: QuestionStatus = 'not_visited';

      if (answer) {
        const hasResponse =
          !!answer.selected_option ||
          (answer.text_answer !== undefined &&
            answer.text_answer !== null &&
            answer.text_answer.trim() !== '');

        if (hasResponse && answer.is_marked_for_review) {
          status = 'answered_marked';
        } else if (hasResponse) {
          status = 'answered';
        } else if (answer.is_marked_for_review) {
          status = 'marked_for_review';
        } else {
          status = 'not_answered';
        }
      }

      // Use 1-based index for display (not question_number from DB)
      statuses.set(index + 1, status);
    });

    return statuses;
  }, [sectionQuestions, answers]);


  // Calculate summary
  const getSummary = useCallback(() => {
    let answered = 0;
    let notAnswered = 0;
    let markedForReview = 0;

    questions.forEach((q) => {
      const answer = answers.get(q.id);
      const hasResponse =
        !!answer?.selected_option ||
        (answer?.text_answer !== undefined && answer.text_answer !== null && answer.text_answer.trim() !== '');
      if (hasResponse) {
        answered++;
      } else if (answer) {
        notAnswered++;
      }
      if (answer?.is_marked_for_review) {
        markedForReview++;
      }
    });

    return {
      total: questions.length,
      answered,
      notAnswered: questions.length - answered,
      markedForReview,
    };
  }, [questions, answers]);

  // If blocked, poll for admin unblock/resume so the student can continue without refresh.
  useEffect(() => {
    if (!session || !isBlocked) return;
    const interval = setInterval(async () => {
      try {
        const data = await sendProctoringEvent<any>(session.session_id, 'status');

        if (data && data.is_blocked === false && data.exam_status === 'resumed') {
          setIsBlocked(false);
          // Re-enter fullscreen and continue
          enterFullscreen();
        }
      } catch {
        // ignore
      }
    }, 4000);
    return () => clearInterval(interval);
  }, [session, isBlocked, enterFullscreen]);

  // Show blocked overlay if blocked
  if (isBlocked) {
    const last = violations.length > 0 ? violations[violations.length - 1] : null;
    return (
      <ExamBlockedOverlay 
        violationCount={violationCount} 
        maxViolations={maxViolations} 
        reason={last?.type || lastViolationType || 'Maximum violations exceeded'}
        recentViolations={violations.map(v => ({ type: v.type, timestamp: v.timestamp }))}
      />
    );
  }


  if (isLoading || !session || !endTime) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" />
      </div>
    );
  }

  const summary = getSummary();

  // Show fullscreen prompt if not in fullscreen
  if (!isFullscreen && !isSubmitting) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <Card className="max-w-md w-full">
          <CardContent className="pt-6 text-center space-y-4">
            <div className="w-16 h-16 bg-primary/10 rounded-full flex items-center justify-center mx-auto">
              <Maximize className="w-8 h-8 text-primary" />
            </div>
            <h2 className="text-xl font-bold">Fullscreen Required</h2>
            <p className="text-muted-foreground">
              This exam must be taken in fullscreen mode to prevent cheating.
              Exiting fullscreen, switching tabs, or losing focus will count as violations.
            </p>
            <p className="text-sm text-destructive font-medium">
              {autoSubmitOnViolations 
                ? `After ${maxViolations} violations, your exam will be auto-submitted.`
                : `After ${maxViolations} violations, your exam will be blocked.`
              }
            </p>
            <Button onClick={enterFullscreen} className="w-full gap-2">
              <Maximize className="w-4 h-4" />
              Enter Fullscreen & Continue
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Fixed Header */}
      <ExamHeader
        examName={session.exam.exam_name}
        studentName={session.student_name}
        registrationNumber={session.registration_number}
        endTime={endTime}
        onTimeUp={handleTimeUp}
        violationCount={violationCount}
        syncStatus={syncStatus}
        unsyncedCount={unsyncedAnswers.size}
      />

      {/* Main Content */}
      <div className="pt-20 pb-24">
        {/* Camera Monitor - only show if proctoring enabled */}
        {proctoringEnabled && (
          <CameraMonitor
            onViolation={handleCameraViolation}
            onAutoSubmit={handleCameraAutoSubmit}
            isEnabled={proctoringEnabled}
            sessionId={session.session_id}
            sensitivity={session.exam?.liberty_level}
          />
        )}
        
        {/* Audio Monitor - only show if voice monitoring enabled */}
        {voiceMonitoringEnabled && (
          <AudioMonitor
            onViolation={handleAudioViolation}
            isEnabled={voiceMonitoringEnabled}
            sessionId={session.session_id}
          />
        )}

        {/* Screen Capture - only if enabled */}
        {screenRecordingEnabled && (
          <ScreenCapture
            isEnabled={screenRecordingEnabled}
            sessionId={session.session_id}
            onViolation={handleViolation}
            onPickerOpenChange={(open) => { screenPickerOpenRef.current = open; }}
          />
        )}
        
        <div className="container max-w-7xl mx-auto px-4">
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
            {/* Question Area */}
            <div className="lg:col-span-3 space-y-4">
              {/* Section Tabs */}
              {sections.length > 1 && (
                <Tabs
                  value={activeSection}
                  onValueChange={(value) => {
                    setActiveSection(value);
                    setCurrentQuestionIndex(0);
                  }}
                >
                  <TabsList className="w-full justify-start">
                    {sections.map((section) => (
                      <TabsTrigger key={section} value={section}>
                        {section}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </Tabs>
              )}

              {/* Question Panel */}
              {currentQuestion && (
                <div className="bg-card rounded-lg border p-6 shadow-sm">
                  <QuestionPanel
                    question={currentQuestion}
                    selectedOption={currentQuestion.question_type === 'MULTI'
                      ? optionLetters(answers.get(currentQuestion.id)?.text_answer) || null
                      : answers.get(currentQuestion.id)?.selected_option || null}
                    textAnswer={tempNumericalAnswer}
                    isMarkedForReview={
                      answers.get(currentQuestion.id)?.is_marked_for_review || false
                    }
                    onSelectOption={handleSelectOption}
                    onChangeTextAnswer={(value) => setTempNumericalAnswer(value)}
                    optionOrder={currentOptionOrder}
                    showAlt={showAltLanguage}
                    displayNumber={currentDisplayNumber}
                  />
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-4 bg-card rounded-lg border p-4">
                <div className="flex items-center gap-2">
                  {session?.exam?.calculator_enabled && (
                    <Button variant="outline" onClick={() => setShowCalculator((v) => !v)} aria-pressed={showCalculator} className="gap-2">
                      <Calculator className="h-4 w-4" />
                      Calculator
                    </Button>
                  )}
                  {hasAltText && (
                    <Button variant="outline" onClick={() => setShowAltLanguage((v) => !v)} aria-pressed={showAltLanguage} className="gap-2">
                      <Languages className="h-4 w-4" />
                      {showAltLanguage ? 'English' : secondaryLanguage}
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    onClick={handleMarkForReview}
                    className="gap-2"
                  >
                    <Flag className="h-4 w-4" />
                    {answers.get(currentQuestion?.id || '')?.is_marked_for_review
                      ? 'Unmark'
                      : 'Mark for Review'}
                  </Button>
                  <Button
                    variant="outline"
                    onClick={handleClearResponse}
                    className="gap-2"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Clear Response
                  </Button>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    onClick={handlePrevious}
                    disabled={currentQuestionIndex === 0}
                  >
                    <ChevronLeft className="h-4 w-4 mr-1" />
                    Previous
                  </Button>
                  {lastInSection && !nextSection ? (
                    <Button onClick={askToSubmit} disabled={submitLocked || isSubmitting}>
                      Submit Exam
                      <Send className="h-4 w-4 ml-2" />
                    </Button>
                  ) : (
                    <Button onClick={handleNext}>
                      {lastInSection ? `Next: ${nextSection}` : 'Next'}
                      <ChevronRight className="h-4 w-4 ml-1" />
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {/* Navigation Sidebar */}
            <div className="lg:col-span-1">
              <div className="bg-card rounded-lg border p-4 space-y-6 sticky top-24">
                <h3 className="font-semibold text-lg">{activeSection || 'Questions'}</h3>

                <NavigationGrid
                  totalQuestions={sectionQuestions.length}
                  currentQuestion={currentQuestionIndex + 1}
                  questionStatuses={getQuestionStatuses()}
                  onNavigate={handleNavigate}
                />

                {/* Summary */}
                <div className="space-y-2 pt-4 border-t">
                  <h4 className="font-medium text-sm text-muted-foreground">Summary</h4>
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <div className="flex justify-between">
                      <span>Total:</span>
                      <span className="font-medium">{summary.total}</span>
                    </div>
                    <div className="flex justify-between text-success">
                      <span>Answered:</span>
                      <span className="font-medium">{summary.answered}</span>
                    </div>
                    <div className="flex justify-between text-destructive">
                      <span>Not Answered:</span>
                      <span className="font-medium">{summary.notAnswered}</span>
                    </div>
                    <div className="flex justify-between text-purple-600">
                      <span>Marked:</span>
                      <span className="font-medium">{summary.markedForReview}</span>
                    </div>
                  </div>
                </div>

                {/* Submit Button */}
                <Button
                  className="w-full gap-2"
                  size="lg"
                  onClick={askToSubmit}
                  disabled={submitLocked || isSubmitting}
                >
                  <Send className="h-4 w-4" />
                  Submit Exam
                </Button>
                {submitLocked && (
                  <p className="text-sm text-muted-foreground" role="status">
                    You can't submit before the time is over. Your exam is then submitted by itself.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Submit Confirmation Dialog */}
      <AlertDialog open={showSubmitDialog} onOpenChange={setShowSubmitDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-warning" />
              Submit Examination?
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-4">
              <p>Are you sure you want to submit your exam? This action cannot be undone.</p>
              <div className="bg-muted p-4 rounded-lg space-y-2 text-sm">
                <div className="flex justify-between">
                  <span>Total Questions:</span>
                  <span className="font-medium">{summary.total}</span>
                </div>
                <div className="flex justify-between text-success">
                  <span>Answered:</span>
                  <span className="font-medium">{summary.answered}</span>
                </div>
                <div className="flex justify-between text-destructive">
                  <span>Not Answered:</span>
                  <span className="font-medium">{summary.notAnswered}</span>
                </div>
                <div className="flex justify-between text-purple-600">
                  <span>Marked for Review:</span>
                  <span className="font-medium">{summary.markedForReview}</span>
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSubmitting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => handleSubmit(false)}
              disabled={isSubmitting}
              className="bg-primary"
            >
              {isSubmitting ? 'Submitting...' : 'Yes, Submit'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Violation Warning Dialog */}
      <AlertDialog open={showViolationWarning} onOpenChange={setShowViolationWarning}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5" />
              Warning: {lastViolationType}
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-4">
              <p>
                You have <span className="font-bold text-destructive">{violationCount}</span> violation(s). 
                {autoSubmitOnViolations 
                  ? ` After ${maxViolations} violations, your exam will be automatically submitted.`
                  : ` After ${maxViolations} violations, your exam will be blocked and you cannot continue.`
                }
              </p>
              <div className="bg-destructive/10 p-4 rounded-lg text-sm">
                <p className="font-medium">Please ensure:</p>
                <ul className="list-disc list-inside mt-2 space-y-1">
                  <li>Stay in fullscreen mode</li>
                  <li>Do not switch tabs or windows</li>
                  <li>Do not minimize the browser</li>
                  {voiceMonitoringEnabled && <li>Maintain silence during the exam</li>}
                </ul>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction 
              onClick={() => {
                setShowViolationWarning(false);
                enterFullscreen();
              }}
            >
              I Understand - Continue Exam
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {showCalculator && <ScientificCalculator onClose={() => setShowCalculator(false)} />}

      {/* Admin Message Dialog */}
      <AlertDialog open={showAdminMessageDialog} onOpenChange={setShowAdminMessageDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <MessageSquare className="h-5 w-5 text-primary" />
              Notice
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-4 text-base text-foreground whitespace-pre-wrap">
              {adminMessage}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction onClick={() => {
              setShowAdminMessageDialog(false);
              enterFullscreen();
            }}>
              Continue Exam
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
