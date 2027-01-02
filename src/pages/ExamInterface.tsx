import { optionLetters } from '../../supabase/functions/_shared/scoring';
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useLocation, useParams, useNavigate } from 'react-router-dom';
import { MessageSquare } from 'lucide-react';
import { invokeExternalFunction } from '@/lib/supabase';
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
import { WarningDialog, type Warning } from '@/components/exam/WarningDialog';
import type { LiveState } from '@/lib/proctorRules';
import { useToast } from '@/hooks/use-toast';
import { ExamHeader } from '@/components/exam/ExamHeader';
import { QuestionPanel } from '@/components/exam/QuestionPanel';
import { NavigationGrid, QuestionStatus } from '@/components/exam/NavigationGrid';
import { CameraMonitor, type CameraEvent } from '@/components/exam/CameraMonitor';
import { ScientificCalculator } from '@/components/exam/ScientificCalculator';
import { shuffleQuestions, optionPermutation, type OptionKey } from '@/lib/shuffle';
import { AudioMonitor } from '@/components/exam/AudioMonitor';
import { useLiveVideo } from '@/hooks/useLiveVideo';
import { useWarningClips } from '@/hooks/useWarningClips';
import { ScreenCapture } from '@/components/exam/ScreenCapture';
import { ExamBlockedOverlay } from '@/components/exam/ExamBlockedOverlay';
import { useExamPulse } from '@/hooks/useExamPulse';
import { useAwayClock } from '@/hooks/useAwayClock';
import { AwayCover } from '@/components/exam/AwayCover';
import { warningHelp } from '@/lib/warningHelp';
import { OUTSIDE, TOO_LONG } from '../../supabase/functions/_shared/warningText';
import { blockExam, type ExamState, type Frames, type ProctorRecord } from '@/lib/proctoring';
import { PageLoader } from '@/components/PageLoader';
import { PageTurn } from '@/components/motion/PageTurn';
import { Ring } from '@/components/motion/Ring';
import { StartCount } from '@/components/exam/StartCount';
import { cn } from '@/lib/utils';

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
  warnings?: number; // counted so far
  paused?: string | null; // why, or null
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
    record_clips?: boolean;
    liberty_level: string | null;
    auto_warnings?: boolean;
    calculator_enabled?: boolean;
    submit_only_at_end?: boolean;
    shuffle_questions?: boolean;
    shuffle_options?: boolean;
    secondary_language?: string | null;
  };
}

/** Kept in this tab, so a reloaded page starts with the right time and number of warnings, and paused when it was paused. */
function storeForReload(change: Pick<ExamSession, 'ends_at' | 'warnings' | 'paused'>) {
  try {
    const stored = JSON.parse(sessionStorage.getItem('examSession') || 'null');
    const same = Object.entries(change).every(([k, v]) => (k === 'ends_at' ? Math.abs((stored?.ends_at ?? 0) - Number(v)) < 3000 : (stored?.[k] ?? null) === v));
    if (!stored || same) return;
    sessionStorage.setItem('examSession', JSON.stringify({ ...stored, ...change }));
  } catch { /* the next pulse corrects it */ }
}

interface Answer {
  question_id: string;
  selected_option: string | null;
  text_answer?: string | null;
  is_marked_for_review: boolean;
}

/** Ways to leave the exam page. One step out can look like several of them. */
const LEAVING = [...OUTSIDE, 'Screen sharing stopped', TOO_LONG];
const ACCEPTED_FOR_MS = 10 * 60_000;
const NOTE_EVERY_MS = 60_000;
/** A message of the computer takes the focus for a moment. Longer is another window. */
const BLUR_MS = 1500;

export default function ExamInterface() {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();
  // Only right after Start, and once: not after a reload, a pause or coming back to full screen.
  const [justStarted, setJustStarted] = useState(!!useLocation().state?.started);
  const countDone = useCallback(() => setJustStarted(false), []);
  useEffect(() => { if (justStarted) window.history.replaceState({ ...window.history.state, usr: null }, ''); }, [justStarted]);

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
  const [warning, setWarning] = useState<Warning | null>(null);
  const [live, setLive] = useState<LiveState | null>(null); // what the camera check sees while a warning is open
  const seen = useRef<{ live: LiveState | null; open: boolean }>({ live: null, open: false });
  const [lastViolationType, setLastViolationType] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const blockedRef = useRef(false);
  const [blockReason, setBlockReason] = useState<string | null>(null);
  const [autoWarnings, setAutoWarnings] = useState(true);
  const [watched, setWatched] = useState(false);
  const [camera, setCamera] = useState<MediaStream | null>(null);
  const [screen, setScreen] = useState<MediaStream | null>(null);
  const [microphone, setMicrophone] = useState<MediaStream | null>(null);
  const [messages, setMessages] = useState<{ id: string; body: string }[]>([]);
  const readIds = useRef(new Set<string>());
  const frames = useRef<Frames>({});

  const hasInitialized = useRef(false);
  const violationRef = useRef(0);
  const submittingRef = useRef(false);
  const savesInFlight = useRef(new Set<Promise<unknown>>());
  const saveEverythingRef = useRef<() => Promise<unknown>>(async () => {});
  const lastLeaving = useRef(0), lastSeen = useRef(0);
  const acceptedAt = useRef<Record<string, number>>({});
  const notedAt = useRef<Record<string, number>>({});
  const screenPickerOpenRef = useRef(false);
  
  // Get proctoring settings from exam
  const proctoringEnabled = session?.exam?.proctoring_enabled ?? false;
  const voiceMonitoringEnabled = session?.exam?.voice_monitoring_enabled ?? false;
  const screenRecordingEnabled = session?.exam?.screen_recording_enabled ?? false;
  const maxViolations = session?.exam?.max_violations ?? 3;
  const autoSubmitOnViolations = session?.exam?.auto_submit_on_violations ?? true;

  const leave = useCallback((unconfirmed = false) => {
    const id = session?.session_id;
    sessionStorage.removeItem('examSession');
    navigate(`/exam/${examId}/submitted`, unconfirmed ? { state: { unconfirmed: id } } : undefined);
  }, [session?.session_id, examId, navigate]);

  /** The server's word is final: pause, time left, warnings and messages. */
  const handleState = useCallback((state: ExamState) => {
    if (submittingRef.current) return;
    if (state.is_completed) {
      if (state.exam_status === 'terminated_by_admin') toast({ title: 'Your teacher ended the exam', description: 'Your answers are submitted.' });
      return leave();
    }
    if (state.auto_warnings !== undefined) setAutoWarnings(state.auto_warnings);
    if (state.violation_count !== undefined) {
      violationRef.current = state.violation_count;
      setViolationCount(state.violation_count);
      storeForReload({ warnings: state.violation_count });
    }
    if (state.messages) setMessages(state.messages.filter((m) => !readIds.current.has(m.id)));
    setWatched(!!state.watch);
    if (state.is_blocked === false && state.seconds_left != null && state.exam_status !== 'resumed') {
      const end = Date.now() + state.seconds_left * 1000;
      setEndTime((old) => (old && Math.abs(old.getTime() - end) < 3000 ? old : new Date(end)));
      storeForReload({ ends_at: end });
    }
    if (state.is_blocked !== undefined) {
      blockedRef.current = state.is_blocked;
      setIsBlocked(state.is_blocked);
      setBlockReason(state.block_reason ?? null);
      storeForReload({ paused: state.is_blocked ? state.block_reason ?? 'warnings' : null });
    }
  }, [leave, toast]);

  useLiveVideo(watched, session?.exam?.id, session?.session_id, camera, screen);
  const { keep: keepClip, over: leaveOver } = useWarningClips(!!session?.exam?.record_clips, session?.session_id, camera, screen, microphone);
  const { record: send, ended, markRead } = useExamPulse(session?.session_id, frames, handleState);

  const readMessage = () => {
    const id = messages[0]?.id;
    if (!id) return;
    readIds.current.add(id);
    setMessages((all) => all.filter((m) => m.id !== id));
    markRead(id);
  };

  // Get unique sections (preferring subject_name over section_name)
  const sections = [...new Set(questions.map((q) => q.subject_name || q.section_name))];

  // Filter questions by section (using subject_name or section_name)
  const sectionQuestions = questions.filter(
    (q) => !activeSection || (q.subject_name || q.section_name) === activeSection
  );

  const currentQuestion = sectionQuestions[currentQuestionIndex];
  // The pictures of the next questions are fetched early, so Next shows them at once.
  const nextPictures = sectionQuestions.slice(currentQuestionIndex + 1, currentQuestionIndex + 3)
    .flatMap((q) => Object.entries(q).filter(([k, v]) => /image/.test(k) && typeof v === 'string' && /^https?:/.test(v)).map(([, v]) => v as string)).join(' ');
  useEffect(() => { for (const url of nextPictures.split(' ').filter(Boolean)) new Image().src = url; }, [nextPictures]);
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

  // Every warning says at which question it was, and has a picture: of the screen when the student left the exam, else of the camera.
  const place = useRef<string>();
  place.current = currentQuestion ? `Question ${currentQuestion.question_number}, ${currentQuestion.subject_name || currentQuestion.section_name}` : undefined;
  const record = useCallback((item: ProctorRecord) => send({ ...item, place: place.current }), [send]);
  const evidence = useCallback((type: string) => (LEAVING.includes(type) ? frames.current.screen?.() : null) ?? frames.current.camera?.(true) ?? null, []);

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
      setAutoWarnings(parsedSession.exam.auto_warnings ?? true);
      violationRef.current = parsedSession.warnings ?? 0;
      setViolationCount(violationRef.current);
      if (parsedSession.paused) { blockedRef.current = true; setIsBlocked(true); setBlockReason(parsedSession.paused); }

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
        } catch (e) {
          console.error('[BACKUP] Failed to parse local backup:', e);
        }
      }
 
      setIsLoading(false);
    };

    loadExamData();
  }, [examId, navigate, toast]);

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
      setSyncStatus('syncing');
      // Sync will be picked up by the retry interval
    };
    const handleOffline = () => {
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
        if (!tooEarly) leave(!confirmed);
      }
    },
    [session, leave, toast]
  );

  // Handle time up
  const handleTimeUp = useCallback(() => {
    if (blockedRef.current) return; // the time stands still during a pause
    handleSubmit(true);
  }, [handleSubmit]);

  /** For the record only. The same thing at most once a minute. */
  const note = useCallback((type: string, details?: string, picture?: string | null, id: string = crypto.randomUUID()) => {
    if (submittingRef.current || Date.now() - (notedAt.current[type] ?? 0) < NOTE_EVERY_MS) return;
    notedAt.current[type] = Date.now();
    record({ id, type, details, picture, counted: false });
    return true;
  }, [record]);

  /** Counted. The last one pauses the exam, or submits it when the exam is set so. */
  const leftWith = useRef<(id: string) => void>(() => {});
  const handleViolation = useCallback(async (type: string, event?: Partial<CameraEvent>) => {
    if (blockedRef.current || submittingRef.current) return;
    // Focus/fullscreen loss caused by the browser's screen-share picker is not cheating
    if (screenPickerOpenRef.current) return;
    const id = event?.id ?? crypto.randomUUID(), leaving = LEAVING.includes(type), outside = type === TOO_LONG || OUTSIDE.includes(type); // stopping the screen sharing is not being away
    if (!autoWarnings) {
      if (note(type, event?.details ?? 'Seen by the computer', event?.picture ?? evidence(type), id)) { keepClip(id, type, outside ? 'outside' : undefined); if (leaving) leftWith.current(id); }
      return;
    }
    // Leaving full screen also loses the focus: that is one warning, not two. A phone at the same moment is another one.
    const last = leaving ? lastLeaving : lastSeen;
    if (type !== TOO_LONG && Date.now() - last.current < 2000) { if (!leaving) note(type, 'At the same moment as another warning', event?.picture, id); return; }
    last.current = Date.now();
    keepClip(id, type, outside ? 'outside' : undefined);
    if (leaving) leftWith.current(id);

    violationRef.current += 1;
    const count = violationRef.current;
    setViolationCount(count);
    setLastViolationType(type);
    setWarning({ type, picture: event?.picture, cloud: event?.cloud });
    setLive(seen.current.live);
    const isLast = count >= maxViolations, submits = isLast && autoSubmitOnViolations, picture = event?.picture ?? evidence(type);
    // Outside for too long pauses the exam, however many warnings there are.
    const pauses = !submits && (isLast || type === TOO_LONG);
    if (pauses) {
      setBlockReason(type === TOO_LONG ? 'outside' : 'warnings');
      blockedRef.current = true;
      setIsBlocked(true);
      // The server takes no answers during a pause, so the open ones go first.
      await Promise.race([saveEverythingRef.current().catch(() => {}), new Promise((r) => setTimeout(r, 5000))]);
    }
    const state = await record({ id, type, details: event?.details, picture, counted: true });
    if (submits) handleSubmit(true);
    else if (pauses && state && state.is_blocked === undefined && session) blockExam(session.session_id); // older server
  }, [autoWarnings, note, keepClip, record, evidence, maxViolations, autoSubmitOnViolations, handleSubmit, session]);

  const handleAccept = useCallback((event: CameraEvent) => {
    setWarning((open) => (open && !open.soft ? open : { type: event.type, message: event.message, picture: event.picture, soft: true }));
    setLive(seen.current.live);
    record({ id: event.id, type: event.type, details: ['Had to accept a warning', event.details].filter(Boolean).join('. '), picture: event.picture ?? evidence(event.type), counted: false });
    keepClip(event.id, event.type);
  }, [record, keepClip, evidence]);

  /** Noise can be a mistake: the first time in ten minutes only has to be accepted. */
  const handleAudioViolation = useCallback((type: string) => {
    if (blockedRef.current) return;
    const before = acceptedAt.current[type];
    if (!autoWarnings || (before && Date.now() - before < ACCEPTED_FOR_MS)) { handleViolation(type); return; }
    acceptedAt.current[type] = Date.now();
    handleAccept({ type, message: 'We heard talking or noise. Stay silent during the exam.', picture: null, id: crypto.randomUUID() });
  }, [autoWarnings, handleViolation, handleAccept]);

  /** Hand signs, making faces and so on. The student is told once in a while that it is seen. */
  const handlePlay = useCallback((event: CameraEvent) => {
    if (blockedRef.current || !note(event.type, event.details, event.picture, event.id)) return;
    keepClip(event.id, event.type, 'play');
    if (autoWarnings) toast({ title: 'Please write your exam calmly', description: `${warningHelp(event.type).what} It is recorded with a picture, and your teacher can see it.` });
  }, [note, keepClip, autoWarnings, toast]);

  const pickerOpen = useCallback(() => screenPickerOpenRef.current, []);
  const away = useAwayClock(!!session && !isLoading && !isSubmitting, isBlocked, session?.session_id, {
    pickerOpen,
    onLate: () => handleViolation(TOO_LONG, { details: autoWarnings ? 'The exam was paused' : undefined }),
    onBack: (id, seconds) => { if (id) ended(id, seconds); leaveOver.current(); },
  });
  leftWith.current = away.leftWith;

  // Closed and opened again, or reloaded
  const reopened = useRef(!justStarted);
  useEffect(() => {
    if (!session || isLoading || !reopened.current) return;
    reopened.current = false;
    note('Page Opened Again');
  }, [session, isLoading, note]);

  // Enter fullscreen
  const enterFullscreen = useCallback(async () => {
    try {
      if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
      setIsFullscreen(true);
    } catch (error) {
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
    let blurTimer: ReturnType<typeof setTimeout> | undefined;
    const handleBlur = () => {
      // Only trigger if we're in fullscreen to avoid false positives
      if (!document.fullscreenElement || screenPickerOpenRef.current) return;
      clearTimeout(blurTimer);
      blurTimer = setTimeout(() => {
        if (document.hidden) return; // counted as a tab switch already
        if (document.hasFocus()) note('Window Focus Lost', 'For a moment, not counted');
        else handleViolation('Window Focus Lost');
      }, BLUR_MS);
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
      clearTimeout(blurTimer);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, [session, isLoading, isSubmitting, isBlocked, handleViolation, enterFullscreen, note]);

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

  if (isLoading || !session || !endTime) {
    return <PageLoader />;
  }

  const summary = getSummary();
  const progress = (section: string) => {
    const own = questions.filter((q) => (q.subject_name || q.section_name) === section);
    return { all: own.length, done: own.filter((q) => { const a = answers.get(q.id); return !!a?.selected_option || !!a?.text_answer?.trim(); }).length };
  };

  const afterLast = autoSubmitOnViolations ? 'submitted' : 'paused until your teacher allows it';
  seen.current.open = !!warning;
  const needsFullscreen = !isFullscreen && !isSubmitting && !isBlocked;

  // The covers lie over the page, so the camera, the clock and the screen sharing go on underneath.
  return (
    <div className="min-h-screen bg-background">
      {isBlocked && (
        <ExamBlockedOverlay reason={blockReason} violationCount={violationCount} maxViolations={maxViolations} lastWarning={lastViolationType}
          outside={away.outside} message={messages[0]?.body} onMessageRead={readMessage} />
      )}
      {needsFullscreen && (
        <AwayCover outside={away.outside} warns={autoWarnings} max={maxViolations} afterLast={afterLast} onBack={enterFullscreen} />
      )}
      {/* Fixed Header */}
      <ExamHeader
        examName={session.exam.exam_name}
        studentName={session.student_name}
        registrationNumber={session.registration_number}
        endTime={endTime}
        onTimeUp={handleTimeUp}
        violationCount={violationCount}
        maxViolations={maxViolations}
        syncStatus={syncStatus}
        unsyncedCount={unsyncedAnswers.size}
        totalSeconds={session.exam.duration_minutes * 60}
      />

      {justStarted && !isBlocked && !needsFullscreen && <StartCount onDone={countDone} />}

      {/* Main Content */}
      <div className="pt-16" {...(isBlocked || needsFullscreen ? { inert: '' } : {})}>
        {/* Camera Monitor - only show if proctoring enabled */}
        {proctoringEnabled && (
          <CameraMonitor
            sessionId={session.session_id}
            sensitivity={session.exam?.liberty_level}
            autoWarnings={autoWarnings}
            paused={isBlocked || isSubmitting}
            watched={watched}
            onStream={setCamera}
            frames={frames}
            quiet={!!warning}
            onLive={(state) => { seen.current.live = state; if (seen.current.open) setLive(state); }}
            onViolation={(event) => handleViolation(event.type, event)}
            onAccept={handleAccept}
            onNote={(event) => { if (note(event.type, event.details ?? event.message, event.picture, event.id) && !autoWarnings && !['Monitor', 'Camera Off'].includes(event.type)) keepClip(event.id, event.type); }}
            onPlay={handlePlay}
            onEnded={ended}
          />
        )}
        
        {/* Audio Monitor - only show if voice monitoring enabled */}
        {voiceMonitoringEnabled && (
          <AudioMonitor
            onViolation={handleAudioViolation}
            paused={isBlocked || isSubmitting}
            onStream={setMicrophone}
          />
        )}

        {/* Screen Capture - only if enabled */}
        {screenRecordingEnabled && (
          <ScreenCapture
            isEnabled={screenRecordingEnabled}
            frames={frames}
            onStream={setScreen}
            onViolation={handleViolation}
            onPickerOpenChange={(open) => { screenPickerOpenRef.current = open; }}
          />
        )}
        
        <div className="grid items-start lg:grid-cols-[minmax(0,1fr)_19rem]">
          <main className="flex min-h-[calc(100vh-4rem)] flex-col">
            {sections.length > 1 && (
              <Tabs
                value={activeSection}
                onValueChange={(value) => {
                  setActiveSection(value);
                  setCurrentQuestionIndex(0);
                }}
                className="border-b bg-card px-4 lg:px-6"
              >
                <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto rounded-none bg-transparent p-0">
                  {sections.map((section) => {
                    const { all, done } = progress(section);
                    return (
                    <TabsTrigger
                      key={section}
                      value={section}
                      className="rounded-none border-b-2 border-transparent px-4 py-3 data-[state=active]:border-gold data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:shadow-none"
                    >
                      <Ring part={done / all} className="mr-2 text-success" />
                      {section}
                      <span className="sr-only">, {done} of {all} answered</span>
                    </TabsTrigger>
                    );
                  })}
                </TabsList>
              </Tabs>
            )}

            <PageTurn page={currentQuestion?.id} place={questions.indexOf(currentQuestion)}>
              {currentQuestion && (
                <QuestionPanel
                  question={currentQuestion}
                  selectedOption={currentQuestion.question_type === 'MULTI'
                    ? optionLetters(answers.get(currentQuestion.id)?.text_answer) || null
                    : answers.get(currentQuestion.id)?.selected_option || null}
                  textAnswer={tempNumericalAnswer}
                  isMarkedForReview={answers.get(currentQuestion.id)?.is_marked_for_review || false}
                  onSelectOption={handleSelectOption}
                  onChangeTextAnswer={(value) => setTempNumericalAnswer(value)}
                  optionOrder={currentOptionOrder}
                  showAlt={showAltLanguage}
                  displayNumber={currentDisplayNumber}
                />
              )}
            </PageTurn>

            <div className={cn('sticky bottom-0 z-30 flex flex-wrap items-center justify-between gap-2 border-t bg-card px-4 py-3 lg:px-6', voiceMonitoringEnabled && 'lg:pl-52')}>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" onClick={handleMarkForReview}>
                  {answers.get(currentQuestion?.id || '')?.is_marked_for_review ? 'Remove mark' : 'Mark for review'}
                </Button>
                <Button variant="outline" onClick={handleClearResponse}>Clear answer</Button>
                {session?.exam?.calculator_enabled && (
                  <Button variant="outline" onClick={() => setShowCalculator((v) => !v)} aria-pressed={showCalculator}>
                    Calculator
                  </Button>
                )}
                {hasAltText && (
                  <Button variant="outline" onClick={() => setShowAltLanguage((v) => !v)} aria-pressed={showAltLanguage}>
                    {showAltLanguage ? 'English' : secondaryLanguage}
                  </Button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button variant="outline" onClick={handlePrevious} disabled={currentQuestionIndex === 0}>Previous</Button>
                {lastInSection && !nextSection ? (
                  <Button onClick={askToSubmit} disabled={submitLocked || isSubmitting}>Submit Exam</Button>
                ) : (
                  <Button onClick={handleNext}>{lastInSection ? `Next: ${nextSection}` : 'Next'}</Button>
                )}
              </div>
            </div>
          </main>

          {/* The camera picture sits in the bottom right corner, so the panel stops above it. */}
          <aside
            aria-label="Question numbers"
            className={cn(
              'flex flex-col border-l bg-muted/40 lg:sticky lg:top-16',
              proctoringEnabled ? 'pb-40 lg:h-[calc(100vh-13rem)] lg:pb-0' : 'lg:h-[calc(100vh-4rem)]'
            )}
          >
            {sections.length > 1 && <h3 className="border-b px-4 py-3 text-sm font-semibold">{activeSection}</h3>}
            <NavigationGrid
              totalQuestions={sectionQuestions.length}
              currentQuestion={currentQuestionIndex + 1}
              questionStatuses={getQuestionStatuses()}
              onNavigate={handleNavigate}
            />
            <div className="flex items-center gap-3 border-t px-4 py-3 text-sm">
              <Ring part={summary.answered / summary.total} size={34} width={5} className="text-success" />
              <p><span className="font-semibold tabular-nums">{summary.answered} of {summary.total}</span> answered{sections.length > 1 && ' in the whole exam'}</p>
            </div>
            <div className="border-t p-4">
              <Button className="w-full" onClick={askToSubmit} disabled={submitLocked || isSubmitting}>Submit Exam</Button>
              {submitLocked && (
                <p className="mt-2 text-xs text-muted-foreground" role="status">
                  You can't submit before the time is over. Your exam is then submitted by itself.
                </p>
              )}
            </div>
          </aside>
        </div>
      </div>

      {/* Submit Confirmation Dialog */}
      <AlertDialog open={showSubmitDialog} onOpenChange={setShowSubmitDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Submit the exam?
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-4">
              <p>You can't change your answers after this.</p>
              <div className="bg-muted p-4 rounded-md space-y-2 text-sm">
                <div className="flex justify-between">
                  <span>Questions</span>
                  <span className="font-medium">{summary.total}</span>
                </div>
                <div className="flex justify-between text-success">
                  <span>Answered</span>
                  <span className="font-medium">{summary.answered}</span>
                </div>
                <div className="flex justify-between text-destructive">
                  <span>Not answered</span>
                  <span className="font-medium">{summary.notAnswered}</span>
                </div>
                <div className="flex justify-between text-purple-700">
                  <span>Marked for review</span>
                  <span className="font-medium">{summary.markedForReview}</span>
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSubmitting}>Go back</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => handleSubmit(false)}
              disabled={isSubmitting}
            >
              {isSubmitting ? 'Submitting...' : 'Yes, Submit'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <WarningDialog open={!!warning && !isBlocked && !needsFullscreen} warning={warning} count={violationCount} max={maxViolations} afterLast={afterLast}
        live={warning?.cloud ? null : live} onClose={() => { if (!warning?.soft) enterFullscreen(); setWarning(null); }} />

      {showCalculator && <ScientificCalculator onClose={() => setShowCalculator(false)} />}

      <AlertDialog open={messages.length > 0 && !isBlocked && !needsFullscreen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2"><MessageSquare className="h-5 w-5" />Message from your teacher</AlertDialogTitle>
            <AlertDialogDescription className="whitespace-pre-wrap text-base text-foreground">{messages[0]?.body}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter><AlertDialogAction onClick={() => { readMessage(); enterFullscreen(); }}>I have read it</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
