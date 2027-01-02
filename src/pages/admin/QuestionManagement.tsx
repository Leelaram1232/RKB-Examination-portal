import { createContext, memo, startTransition, useContext, useEffect, useMemo, useState, useRef } from 'react';
import { StorageImage } from '@/lib/storageUrl';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Edit, Trash2, Save, Loader2, Settings2, Image, ListOrdered, GripVertical } from 'lucide-react';
import { Reorder, useDragControls } from 'framer-motion';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Loading } from '@/components/Loading';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { DownloadPaper } from '@/components/admin/DownloadPaper';
import { useExamMarks } from '@/hooks/useExamMarks';
import { useOnReturn } from '@/hooks/useOnReturn';
import { supabase } from '@/integrations/supabase/client';
import { QuickEdit } from '@/components/admin/QuickEdit';
import { QuestionToolsPanel } from '@/components/admin/QuestionToolsPanel';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { Table, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Label } from '@/components/ui/label';
import { QuestionUpload } from '@/components/admin/QuestionUpload';
import { RepeatFinder } from '@/components/admin/RepeatFinder';
import { SectionPlanner } from '@/components/admin/SectionPlanner';
import { SectionTabs } from '@/components/admin/SectionTabs';
import { ExtraQuestions } from '@/components/admin/ExtraQuestions';
import { SendQuestions } from '@/components/admin/SendQuestions';
import { takeBackSent, type Sent } from '@/lib/sendQuestions';
import { tellAppExamChanged } from '@/lib/appSync';
import { renumber } from '@/lib/changeQuestions';
import { Refused, refuseIfStarted } from '@/lib/arrangeQuestions';
import { bankSections, bySection, compareBank, numberJumps, NO_SECTION, sectionOf } from '@/lib/questionBank';
import { subjectIn } from '@/lib/sectionPlan';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { TableEditor } from '@/components/admin/TableEditor';
import { MathRenderer } from '@/components/exam/MathRenderer';
import { answerKey, optionLetters } from '../../../supabase/functions/_shared/scoring';
import { getFormat, TYPE_NAMES, type QuestionType } from '../../../supabase/functions/_shared/examFormats';

interface Question {
  id: string;
  question_number: number;
  question_text: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  correct_option: 'A' | 'B' | 'C' | 'D';
  question_type?: QuestionType | null;
  correct_answer?: string | null;
  section_name: string;
  marks: number;
  subject_id: string | null;
  image_url?: string | null;
  option_a_image?: string | null;
  option_b_image?: string | null;
  option_c_image?: string | null;
  option_d_image?: string | null;
}

interface Exam {
  id: string;
  exam_name: string;
  exam_code: string;
  exam_format?: string | null;
  app_test_id?: string | null;
}

interface Subject {
  id: string;
  name: string;
  code: string | null;
}

const defaultQuestion = {
  question_number: 1,
  question_text: '',
  option_a: '',
  option_b: '',
  option_c: '',
  option_d: '',
  correct_option: 'A' as const,
  question_type: 'MCQ' as const,
  correct_answer: null as string | null,
  section_name: 'General',
  marks: 4,
  subject_id: null as string | null,
  image_url: null as string | null,
  option_a_image: null as string | null,
  option_b_image: null as string | null,
  option_c_image: null as string | null,
  option_d_image: null as string | null,
};

const FIRST_ROWS = 25, MORE_ROWS = 15;

const QuestionManagement = () => {
  const [params, setParams] = useSearchParams();
  const examId = params.get('exam') || undefined;
  const autoCheck = useRef(params.get('check') === '1');
  const editFirst = useRef(params.get('edit'));
  const navigate = useNavigate();
  const [exam, setExam] = useState<Exam | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showQuestionDialog, setShowQuestionDialog] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [currentQuestion, setCurrentQuestion] = useState<Partial<Question>>(defaultQuestion);
  const [exams, setExams] = useState<Exam[]>([]);
  const [selectedExamId, setSelectedExamId] = useState<string>(examId || '');
  const examMarks = useExamMarks(selectedExamId);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [examSubjects, setExamSubjects] = useState<Subject[]>([]);

  const isFillBlankDialog = (currentQuestion.question_type || 'MCQ') === 'NUMERICAL';
  const isMultiDialog = currentQuestion.question_type === 'MULTI';
  
  // Bulk selection state
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<Set<string>>(new Set());
  const [showBulkEditDialog, setShowBulkEditDialog] = useState(false);
  const [bulkEditField, setBulkEditField] = useState<'section' | 'subject' | 'marks'>('section');
  const [bulkEditValue, setBulkEditValue] = useState<string>('');
  const [isBulkUpdating, setIsBulkUpdating] = useState(false);
  
  // Advanced selection state
  const [lastSelectedIndex, setLastSelectedIndex] = useState<number | null>(null);
  const [isDraggingSelection, setIsDraggingSelection] = useState(false);
  const [dragActionType, setDragActionType] = useState<'select' | 'deselect'>('select');
  const mouseYRef = useRef<number>(0);
  const [isReordering, setIsReordering] = useState(false);
  const scrollContainerRef = useRef<HTMLElement | null>(null);
  const [hasOrderChanged, setHasOrderChanged] = useState(false);

  // One section at a time: easier to look through, and much faster than the whole paper
  const [chosenSection, setChosenSection] = useState<string | null | undefined>(undefined); // null = all, undefined = not chosen yet
  const [compareWith, setCompareWith] = useState('');
  const wantedExam = useRef('');
  const format = getFormat(exam?.exam_format) ?? getFormat(compareWith);
  const bank = useMemo(() => questions.map((q) => ({ ...q, subject: subjects.find((s) => s.id === q.subject_id)?.name ?? null })), [questions, subjects]);
  const sections = useMemo(() => bankSections(bank, format), [bank, format]);
  const jumps = useMemo(() => numberJumps(bank), [bank]);
  const compared = useMemo(() => (format ? compareBank(format, bank) : null), [format, bank]);
  const extraIds = useMemo(() => new Set(compared?.extras.map((e) => e.id)), [compared]);
  const section = sections.length < 2 ? null
    : chosenSection === undefined ? sections.find((s) => s.count)?.name ?? null
      : sections.some((s) => s.name === chosenSection) ? chosenSection : null;
  const shown = useMemo(() => {
    if (section === null) return questions;
    const ids = new Set(bank.filter((q) => sectionOf(q) === section).map((q) => q.id));
    return questions.filter((q) => ids.has(q.id));
  }, [questions, bank, section]);
  // A long list is drawn piece by piece, so the page answers at once
  const [howMany, setHowMany] = useState(FIRST_ROWS);
  const drawn = useMemo(() => shown.slice(0, howMany), [shown, howMany]);
  useEffect(() => {
    if (howMany >= shown.length) return;
    const timer = setTimeout(() => startTransition(() => setHowMany((n) => n + MORE_ROWS)), 60);
    return () => clearTimeout(timer);
  }, [howMany, shown.length]);
  const showSection = (name: string | null) => {
    setHowMany(FIRST_ROWS);
    setChosenSection(name);
    // Nothing stays ticked that cannot be seen
    setSelectedQuestionIds(new Set());
    setLastSelectedIndex(null);
  };




  const fetchExams = async () => {
    const { data, error } = await supabase
      .from('exams')
      .select('id, exam_name, exam_code')
      .order('exam_date', { ascending: false });

    if (!error && data) {
      setExams(data);
      if (!examId && data.length > 0) {
        setSelectedExamId(data[0].id);
      }
    }
  };

  const fetchSubjects = async () => {
    const { data, error } = await supabase
      .from('subjects')
      .select('id, name, code')
      .eq('is_active', true)
      .order('name');
    
    if (!error && data) {
      setSubjects(data);
    }
  };

  const fetchExamSubjects = async (examId: string) => {
    const { data, error } = await supabase
      .from('exam_subjects')
      .select('subject_id, subjects(id, name, code)')
      .eq('exam_id', examId)
      .order('display_order');
    
    if (!error && data) {
      const subs = data
        .map((es) => (es as { subjects: Subject | null }).subjects)
        .filter((s: Subject | null): s is Subject => s !== null);
      setExamSubjects(subs);
    } else {
      setExamSubjects([]);
    }
  };

  const fetchExamAndQuestions = async (id: string) => {
    wantedExam.current = id;
    const [{ data: examData, error: examError }, { data: questionsData, error: questionsError }] = await Promise.all([
      supabase.from('exams').select('*').eq('id', id).single(),
      supabase.from('questions').select('*, subjects(id, name, code)').eq('exam_id', id).order('question_number'),
      fetchExamSubjects(id),
    ]);
    if (wantedExam.current !== id) return; // another exam was chosen in the meantime

    if (examError) toast.error('Failed to fetch exam details');
    else setExam(examData as unknown as Exam);

    if (questionsError) toast.error('Failed to fetch questions');
    else {
      const fresh = (questionsData as unknown as Question[]) || [];
      setQuestions((old) => (JSON.stringify(old) === JSON.stringify(fresh) ? old : fresh)); // nothing new: nothing to draw
      setHasOrderChanged(false);
    }

    setIsLoading(false);
  };

  useEffect(() => {
    fetchExams();
    fetchSubjects();
  }, []);

  useEffect(() => {
    if (selectedExamId) {
      setIsLoading(true);
      setSelectedQuestionIds(new Set());
      setLastSelectedIndex(null);
      setChosenSection(undefined);
      setCompareWith('');
      fetchExamAndQuestions(selectedExamId);
    } else {
      setIsLoading(false);
    }
    // The other question pages open with the same exam
    if (selectedExamId) setParams({ exam: selectedExamId }, { replace: true });
  }, [selectedExamId]);

  // Not while something is ticked, moved or being edited
  useOnReturn(() => {
    if (selectedExamId && !isLoading && !hasOrderChanged && !isReordering && !isBulkUpdating && !showQuestionDialog && !selectedQuestionIds.size) fetchExamAndQuestions(selectedExamId);
  });

  const uploadImageToQuestionUploads = async (file: File) => {
    if (!selectedExamId) throw new Error('No exam selected');

    const fileName = `${selectedExamId}/${Date.now()}-${file.name}`;
    const { error: uploadError } = await supabase.storage
      .from('question-uploads')
      .upload(fileName, file);

    if (uploadError) {
      throw uploadError;
    }

    const { data: publicData } = supabase.storage
      .from('question-uploads')
      .getPublicUrl(fileName);

    return publicData.publicUrl as string;
  };

  const handleSaveQuestion = async () => {
    if (!selectedExamId) {
      toast.error('Please select an exam first');
      return;
    }

    const questionType = currentQuestion.question_type || 'MCQ';
    const isFillBlank = questionType === 'NUMERICAL';
    const isMulti = questionType === 'MULTI';
    const multiKey = optionLetters(currentQuestion.correct_answer);

    if (!currentQuestion.question_text) {
      toast.error('Please enter question text');
      return;
    }

    if (isFillBlank) {
      if (!currentQuestion.correct_answer) {
        toast.error('Please enter the correct answer for this fill-in-the-blank question');
        return;
      }
    } else {
      // MCQ required fields
      if (!currentQuestion.option_a || !currentQuestion.option_b || !currentQuestion.option_c || !currentQuestion.option_d) {
        toast.error('Please fill in all required fields');
        return;
      }
      if (isMulti && !multiKey) {
        toast.error('Tick every correct option');
        return;
      }
    }

    setIsSaving(true);

    // Supabase types are generated for MCQ fields; for NUMERICAL we set options/correct_option to null.
    // Cast to keep runtime behavior correct while allowing schema flexibility.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const questionData: any = {
      exam_id: selectedExamId,
      question_number: currentQuestion.question_number || questions.length + 1,
      question_text: currentQuestion.question_text,
      section_name: currentQuestion.section_name || 'General',
      marks: currentQuestion.marks || examMarks,
      subject_id: currentQuestion.subject_id || null,
      image_url: currentQuestion.image_url || null,
      question_type: isFillBlank ? 'NUMERICAL' : (questionType || 'MCQ'),
      correct_answer: isFillBlank ? (currentQuestion.correct_answer || null) : isMulti ? multiKey.split('').join(',') : null,
      correct_option: isFillBlank || isMulti ? null : (currentQuestion.correct_option || 'A'),
      option_a: isFillBlank ? null : currentQuestion.option_a,
      option_b: isFillBlank ? null : currentQuestion.option_b,
      option_c: isFillBlank ? null : currentQuestion.option_c,
      option_d: isFillBlank ? null : currentQuestion.option_d,
    };

    let error;
    let savedQuestionId: string | null = null;

    if (isEditing && currentQuestion.id) {
      const { error: updateError } = await supabase
        .from('questions')
        .update(questionData)
        .eq('id', currentQuestion.id);
      error = updateError;
      savedQuestionId = currentQuestion.id;
    } else {
      const { error: insertError, data: inserted } = await supabase
        .from('questions')
        .insert([questionData])
        .select('id')
        .single();
      error = insertError;
      savedQuestionId = inserted?.id || null;
    }

    if (error) {
      setIsSaving(false);
      toast.error(isEditing ? 'Failed to update question' : 'Failed to add question');
      console.error(error);
    } else {
      // Save option images into `question_images`
      if (savedQuestionId) {
        const { error: deleteErr } = await supabase
          .from('question_images')
          .delete()
          .eq('question_id', savedQuestionId)
          .in('option_key', ['A', 'B', 'C', 'D']);

        if (deleteErr) {
          toast.error('Failed to clear existing option images');
          console.error(deleteErr);
          setIsSaving(false);
          return;
        }

        const imageInserts: Array<{
          question_id: string;
          image_url: string;
          image_type: string;
          option_key: 'A' | 'B' | 'C' | 'D';
          display_order: number;
        }> = [];

        const optA = currentQuestion.option_a_image || null;
        const optB = currentQuestion.option_b_image || null;
        const optC = currentQuestion.option_c_image || null;
        const optD = currentQuestion.option_d_image || null;

        if (optA) imageInserts.push({ question_id: savedQuestionId, image_url: optA, image_type: 'option', option_key: 'A', display_order: 1 });
        if (optB) imageInserts.push({ question_id: savedQuestionId, image_url: optB, image_type: 'option', option_key: 'B', display_order: 1 });
        if (optC) imageInserts.push({ question_id: savedQuestionId, image_url: optC, image_type: 'option', option_key: 'C', display_order: 1 });
        if (optD) imageInserts.push({ question_id: savedQuestionId, image_url: optD, image_type: 'option', option_key: 'D', display_order: 1 });

        if (imageInserts.length > 0) {
          const { error: imageErr } = await supabase.from('question_images').insert(imageInserts);
          if (imageErr) {
            toast.error('Failed to save option images');
            console.error(imageErr);
            setIsSaving(false);
            return;
          }
        }
      }

      setIsSaving(false);
      toast.success(isEditing ? 'Question updated' : 'Question added');
      setShowQuestionDialog(false);
      setCurrentQuestion(defaultQuestion);
      setIsEditing(false);
      fetchExamAndQuestions(selectedExamId);
    }
  };

  const handleEditQuestion = (question: Question) => {
    // Load existing option images so they can be edited/saved.
    const loadImages = async () => {
      try {
        const { data: optImgs, error: imgsErr } = await supabase
          .from('question_images')
          .select('option_key, image_url')
          .eq('question_id', question.id)
          .in('option_key', ['A', 'B', 'C', 'D']);

        if (imgsErr) {
          toast.error('Failed to load option images for edit');
          console.error(imgsErr);
          setCurrentQuestion(question);
          setIsEditing(true);
          setShowQuestionDialog(true);
          return;
        }

        const byKey: Record<string, string> = {};
        (optImgs || []).forEach((img) => {
          const key = (img as { option_key: string | null; image_url: string | null }).option_key;
          const url = (img as { option_key: string | null; image_url: string | null }).image_url;
          if (key && url) byKey[String(key).toUpperCase()] = url;
        });

        setCurrentQuestion({
          ...question,
          option_a_image: byKey['A'] || null,
          option_b_image: byKey['B'] || null,
          option_c_image: byKey['C'] || null,
          option_d_image: byKey['D'] || null,
        });
      } finally {
        setIsEditing(true);
        setShowQuestionDialog(true);
      }
    };

    void loadImages();
  };
  // "Edit" on another page opens the question here, once.
  useEffect(() => {
    const q = editFirst.current && questions.find((x) => x.id === editFirst.current);
    if (!q) return;
    editFirst.current = null;
    handleEditQuestion(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the questions are there
  }, [questions]);

  const handleManualReorder = async () => {
    if (!selectedExamId) return;
    
    setIsReordering(true);
    try {
      const order = bySection(bank, sections);
      const moves = order.some((id, i) => questions[i]?.id !== id);
      if (moves) await refuseIfStarted(selectedExamId);
      await renumber(selectedExamId, order);
      await fetchExamAndQuestions(selectedExamId);
      toast.success(sections.length > 1 ? 'Numbers now run section by section, without jumps' : 'Numbers now run from 1 without gaps');
    } catch (error) {
      toast.error(error instanceof Refused ? error.message : 'Failed to rearrange question numbers. Please try again.');
      if (!(error instanceof Refused)) await fetchExamAndQuestions(selectedExamId);
    } finally {
      setIsReordering(false);
    }
  };

  const handleSaveNewOrder = async () => {
    if (!selectedExamId) return;
    
    setIsReordering(true);
    try {
      await renumber(selectedExamId, questions.map((q) => q.id));
      toast.success('New order saved successfully');
      setHasOrderChanged(false);
      // Refresh to ensure everything is in sync
      await fetchExamAndQuestions(selectedExamId);
    } catch (error) {
      console.error('Save order error:', error);
      toast.error('Failed to save the new order');
    } finally {
      setIsReordering(false);
    }
  };

  const handleDeleteQuestion = async (id: string) => {
    const { error } = await supabase.from('questions').delete().eq('id', id);

    if (error) {
      toast.error('Failed to delete question');
    } else {
      toast.success('Question deleted');
      if (selectedExamId) {
        await renumber(selectedExamId);
        fetchExamAndQuestions(selectedExamId);
      }
    }
  };

  const openAddDialog = () => {
    setCurrentQuestion({
      ...defaultQuestion,
      marks: examMarks,
      question_number: questions.length + 1,
      ...(section && subjectIn(section) && { section_name: section, subject_id: subjects.find((s) => subjectIn(s.name) === section)?.id ?? null }),
    });
    setIsEditing(false);
    setShowQuestionDialog(true);
  };

  // Bulk selection handlers
  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedQuestionIds(new Set(shown.map(q => q.id)));
    } else {
      setSelectedQuestionIds(new Set());
    }
  };

  const handleSelectQuestion = (id: string, checked: boolean, index: number, isShiftKey: boolean = false) => {
    const newSelected = new Set(selectedQuestionIds);
    
    if (isShiftKey && lastSelectedIndex !== null) {
      // Range selection
      const start = Math.min(lastSelectedIndex, index);
      const end = Math.max(lastSelectedIndex, index);
      
      const rangeIds = shown.slice(start, end + 1).map(q => q.id);
      
      if (checked) {
        rangeIds.forEach(rangeId => newSelected.add(rangeId));
      } else {
        rangeIds.forEach(rangeId => newSelected.delete(rangeId));
      }
    } else {
      // Single selection
      if (checked) {
        newSelected.add(id);
      } else {
        newSelected.delete(id);
      }
    }
    
    setSelectedQuestionIds(newSelected);
    setLastSelectedIndex(index);
  };

  const startDragSelection = (id: string, currentlySelected: boolean, index: number) => {
    setIsDraggingSelection(true);
    const newAction = currentlySelected ? 'deselect' : 'select';
    setDragActionType(newAction);
    
    const newSelected = new Set(selectedQuestionIds);
    if (newAction === 'select') {
      newSelected.add(id);
    } else {
      newSelected.delete(id);
    }
    setSelectedQuestionIds(newSelected);
    setLastSelectedIndex(index);

    // Add global mouseup listener to stop dragging
    const stopDragging = () => {
      setIsDraggingSelection(false);
      window.removeEventListener('mouseup', stopDragging);
    };
    window.addEventListener('mouseup', stopDragging);
  };

  useEffect(() => {
    if (!isDraggingSelection) return;

    let rafId: number;
    const scrollSpeed = 20;
    const scrollThreshold = 120; // Slightly larger threshold for easier triggering

    const handleMouseMove = (e: MouseEvent) => {
      mouseYRef.current = e.clientY;
    };

    const autoScroll = () => {
      if (!scrollContainerRef.current) {
        scrollContainerRef.current = document.querySelector('main');
      }
      
      const container = scrollContainerRef.current;
      if (!container) return;

      const rect = container.getBoundingClientRect();
      const currentY = mouseYRef.current;
      
      if (currentY > rect.bottom - scrollThreshold) {
        // Scroll down
        container.scrollTop += scrollSpeed;
      } else if (currentY < rect.top + scrollThreshold) {
        // Scroll up
        container.scrollTop -= scrollSpeed;
      }
      
      rafId = requestAnimationFrame(autoScroll);
    };

    window.addEventListener('mousemove', handleMouseMove);
    rafId = requestAnimationFrame(autoScroll);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      cancelAnimationFrame(rafId);
    };
  }, [isDraggingSelection]);

  const onMouseEnterRow = (id: string, index: number) => {
    if (!isDraggingSelection) return;

    const newSelected = new Set(selectedQuestionIds);
    if (dragActionType === 'select') {
      newSelected.add(id);
    } else {
      newSelected.delete(id);
    }
    setSelectedQuestionIds(newSelected);
    setLastSelectedIndex(index);
  };

  const handleBulkUpdate = async () => {
    if (selectedQuestionIds.size === 0) {
      toast.error('No questions selected');
      return;
    }

    if (!bulkEditValue && bulkEditField !== 'subject') {
      toast.error('Please enter a value');
      return;
    }

    setIsBulkUpdating(true);

    try {
      const updateData: {
        section_name?: string;
        subject_id?: string | null;
        marks?: number;
      } = {};
      
      if (bulkEditField === 'section') {
        updateData.section_name = bulkEditValue;
      } else if (bulkEditField === 'subject') {
        updateData.subject_id = bulkEditValue === 'none' ? null : bulkEditValue;
      } else if (bulkEditField === 'marks') {
        updateData.marks = parseInt(bulkEditValue) || examMarks;
      }

      const { error } = await supabase
        .from('questions')
        .update(updateData)
        .in('id', Array.from(selectedQuestionIds));

      if (error) throw error;

      toast.success(`Updated ${selectedQuestionIds.size} questions`);
      setSelectedQuestionIds(new Set());
      setShowBulkEditDialog(false);
      setBulkEditValue('');
      fetchExamAndQuestions(selectedExamId);
    } catch (error) {
      console.error('Bulk update error:', error);
      toast.error('Failed to update questions');
    } finally {
      setIsBulkUpdating(false);
    }
  };

  const [sendOpen, setSendOpen] = useState(false);
  const afterSent = (sent: Sent, toApp: boolean) => {
    const from = selectedExamId, tellBoth = () => {
      if (exam?.app_test_id) void tellAppExamChanged(from);
      if (toApp && sent.added.length) void tellAppExamChanged(sent.to);
    };
    setSelectedQuestionIds(new Set());
    if (exam?.app_test_id) void tellAppExamChanged(from);
    toast('Sent by mistake?', { duration: 15000, action: { label: 'Undo', onClick: async () => {
      try { await takeBackSent(from, sent); toast.success('They are back in this exam'); tellBoth(); } catch (e) { toast.error((e as Error).message); }
      if (wantedExam.current === from) await fetchExamAndQuestions(from);
    } } });
  };

  const handleBulkDelete = async () => {
    if (selectedQuestionIds.size === 0) {
      toast.error('No questions selected');
      return;
    }

    try {
      const { error } = await supabase
        .from('questions')
        .delete()
        .in('id', Array.from(selectedQuestionIds));

      if (error) throw error;

      toast.success(`Deleted ${selectedQuestionIds.size} questions`);
      setSelectedQuestionIds(new Set());
      
      if (selectedExamId) {
        await renumber(selectedExamId);
        fetchExamAndQuestions(selectedExamId);
      }
    } catch (error) {
      console.error('Bulk delete error:', error);
      toast.error('Failed to delete questions');
    }
  };

  const openBulkEditDialog = (field: 'section' | 'subject' | 'marks') => {
    setBulkEditField(field);
    setBulkEditValue('');
    setShowBulkEditDialog(true);
  };

  // Always the newest functions, so a row is only drawn again when it changed itself
  const act = useRef<RowActions>(null!);
  act.current = { onMouseEnterRow, startDragSelection, handleSelectQuestion, handleEditQuestion, handleDeleteQuestion, sections: [...new Set([...sections.map((s) => s.name), ...subjects.map((s) => s.name)])].filter((s) => s !== NO_SECTION), subjects,
    changed: (id, changes) => setQuestions((all) => all.map((q) => (q.id === id ? { ...q, ...changes } as Question : q))) };

  // Measuring all rows for dragging is slow, so ticks go to the rows by themselves and do not draw the list again
  const rows = useMemo(() => (
    <Reorder.Group 
      axis="y" 
      values={drawn} 
      onReorder={(newOrder) => {
        // The questions of this section change places, all others stay where they are
        const moving = new Set(newOrder.map((q) => q.id));
        let next = 0;
        setQuestions((all) => all.map((q) => (moving.has(q.id) ? newOrder[next++] : q)));
        setHasOrderChanged(true);
      }} 
      as="tbody"
      className="[&_tr:last-child]:border-0"
    >
      {drawn.map((question, index) => {
        const questionSubject = subjects.find(s => s.id === question.subject_id);
        return (
          <QuestionRow 
            key={question.id}
            question={question}
            index={index}
            questionSubject={questionSubject}
            extra={extraIds.has(question.id)}
            act={act}
          />
        );
      })}
    </Reorder.Group>
  ), [drawn, subjects, extraIds]);

  if (isLoading) {
    return (
      <AdminLayout title="Questions">
        <Loading />
      </AdminLayout>
    );
  }

  return (
    <AdminLayout title="Questions">
      <div className="space-y-6">
        {/* Exam Selector */}
        <Card>
          <CardContent className="pt-6">
            <div className="flex flex-col md:flex-row gap-4 items-start md:items-center justify-between">
              <div className="flex-1 max-w-md">
                <Label className="mb-2 block">Select Exam</Label>
                <Select value={selectedExamId} onValueChange={setSelectedExamId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Choose an exam to manage questions" />
                  </SelectTrigger>
                  <SelectContent>
                    {exams.map((exam) => (
                      <SelectItem key={exam.id} value={exam.id}>
                        {exam.exam_name} ({exam.exam_code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Tabs for Manual Entry and Upload */}
        {selectedExamId && (
          <Tabs defaultValue="questions" className="space-y-4">
            <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
              <TabsList className="w-full lg:w-auto">
                <TabsTrigger value="questions" className="flex-1 lg:flex-none">Questions</TabsTrigger>
                <TabsTrigger value="upload" className="flex-1 lg:flex-none">
                  Upload a paper
                </TabsTrigger>
              </TabsList>
            </div>

            {/* Stays alive, so looking at the other tab does not stop the reading of a paper. */}
            <TabsContent value="upload" forceMount className="data-[state=inactive]:hidden">
              <QuestionUpload 
                examId={selectedExamId} 
                onQuestionsImported={() => fetchExamAndQuestions(selectedExamId)} 
              />
            </TabsContent>

            <TabsContent value="questions">
              <Card>
                <CardHeader className="flex flex-col xl:flex-row items-start xl:items-center justify-between gap-4">
                  <div className="w-full xl:w-auto">
                    <CardTitle className="text-xl">Questions for {exam?.exam_name}</CardTitle>
                    <CardDescription>
                      {questions.length} question{questions.length !== 1 ? 's' : ''} in this exam
                      {selectedQuestionIds.size > 0 && (
                        <span className="ml-2 text-primary font-medium">
                          ({selectedQuestionIds.size} selected)
                        </span>
                      )}
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto">
                    {selectedQuestionIds.size > 0 && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="outline" className="flex-1 xl:flex-none">
                            <Settings2 className="w-4 h-4 mr-2" />
                            Bulk Actions ({selectedQuestionIds.size})
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => openBulkEditDialog('section')}>
                            Change Section
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => openBulkEditDialog('subject')}>
                            Change Subject
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => openBulkEditDialog('marks')}>
                            Change Marks
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onClick={() => setSendOpen(true)}>Send to Another Exam</DropdownMenuItem>
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <DropdownMenuItem 
                                className="text-destructive focus:text-destructive"
                                onSelect={(e) => e.preventDefault()}
                              >
                                Delete Selected
                              </DropdownMenuItem>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>Delete Questions</AlertDialogTitle>
                                <AlertDialogDescription>
                                  Are you sure you want to delete {selectedQuestionIds.size} selected questions? This action cannot be undone.
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>Cancel</AlertDialogCancel>
                                <AlertDialogAction onClick={handleBulkDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                                  Delete All
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                    {questions.length > 0 && (
                      <Button variant="outline" onClick={handleManualReorder} disabled={isReordering} className="flex-1 xl:flex-none">
                        {isReordering ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <ListOrdered className="w-4 h-4 mr-2" />}
                        Auto-Fix Numbers
                      </Button>
                    )}
                    {selectedExamId && <RepeatFinder examId={selectedExamId} questions={questions} onChanged={async () => { await renumber(selectedExamId); await fetchExamAndQuestions(selectedExamId); }} />}
                    {questions.length > 0 && selectedExamId && (
                      <SectionPlanner examId={selectedExamId} questions={questions} subjects={subjects} onChanged={() => fetchExamAndQuestions(selectedExamId)} />
                    )}
                    {questions.length > 0 && selectedExamId && <DownloadPaper examId={selectedExamId} className="flex-1 xl:flex-none" disabled={hasOrderChanged} />}
                    {hasOrderChanged && (
                      <Button onClick={handleSaveNewOrder} disabled={isReordering} className="flex-1 xl:flex-none bg-success hover:bg-success/90">
                        {isReordering ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
                        Save Order
                      </Button>
                    )}
                    {selectedExamId && (
                      <QuestionToolsPanel
                        examId={selectedExamId}
                        exams={exams}
                        autoCheck={autoCheck}
                        onEdit={(id) => { const q = questions.find((x) => x.id === id); if (q) handleEditQuestion(q); }}
                        onChanged={() => fetchExamAndQuestions(selectedExamId)}
                      />
                    )}
                    <Button onClick={openAddDialog} className="flex-1 xl:flex-none">
                      <Plus className="w-4 h-4 mr-2" />
                      Add Question
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="p-0 sm:p-6">
                  {questions.length > 0 && (
                    <div className="space-y-3 px-4 pb-4 sm:px-0">
                      <SectionTabs
                        examId={selectedExamId}
                        sections={sections}
                        total={questions.length}
                        value={section}
                        onChange={showSection}
                        rows={compared?.rows}
                        compare={getFormat(exam?.exam_format) ? undefined : { value: compareWith, onChange: setCompareWith }}
                      />
                    </div>
                  )}
                  {selectedExamId && <SendQuestions open={sendOpen} onOpenChange={setSendOpen} examId={selectedExamId} ids={[...selectedQuestionIds]} onSent={afterSent} onChanged={() => fetchExamAndQuestions(selectedExamId)} />}
                  {jumps.length > 0 && !hasOrderChanged && (() => {
                    const jump = jumps.find((j) => j.name === section) ?? jumps[0];
                    return (
                      <div className="mx-4 mb-4 flex flex-wrap items-center gap-3 rounded border border-warning bg-warning/10 p-3 text-sm sm:mx-0">
                        <ListOrdered className="h-4 w-4 shrink-0 text-warning" />
                        <span className="min-w-0 flex-1 basis-48">{jump.name} jumps from {jump.after} to {jump.next}, because questions of other sections are numbered in between.</span>
                        <Button size="sm" variant="outline" onClick={handleManualReorder} disabled={isReordering}>{isReordering && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Number section by section</Button>
                      </div>
                    );
                  })()}
                  {/* Also there when the last question is removed: it can be undone */}
                      {format && compared && (
                        <div hidden={hasOrderChanged} className="space-y-3 px-4 pb-4 sm:px-0">
                        <ExtraQuestions
                          examId={selectedExamId}
                          fromApp={!!exam?.app_test_id}
                          format={format}
                          comparing={!getFormat(exam?.exam_format)}
                          unplaced={compared.unplaced}
                          questions={bank}
                          extras={compared.extras}
                          subjects={subjects}
                          onEdit={(id) => { const q = questions.find((x) => x.id === id); if (q) handleEditQuestion(q); }}
                          onChanged={() => fetchExamAndQuestions(selectedExamId)}
                        />
                        </div>
                      )}
                  {questions.length > 0 && shown.length === 0 && <p className="py-10 text-center text-muted-foreground">No questions in {section} yet</p>}
                  {shown.length === 0 && questions.length > 0 ? null : questions.length === 0 ? (
                    <div className="text-center py-12">
                      <p className="text-muted-foreground mb-4">No questions added yet</p>
                      <Button onClick={openAddDialog}>
                        <Plus className="w-4 h-4 mr-2" />
                        Add First Question
                      </Button>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <Table fold="list">
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-10"></TableHead>
                          <TableHead className="w-12">
                            <Checkbox
                              checked={selectedQuestionIds.size === shown.length && shown.length > 0}
                              onCheckedChange={handleSelectAll}
                            />
                          </TableHead>
                          <TableHead className="w-16">#</TableHead>
                          <TableHead>Question</TableHead>
                          <TableHead>Subject</TableHead>
                          <TableHead>Section</TableHead>
                          <TableHead>Correct</TableHead>
                          <TableHead>Marks</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TickedQuestions.Provider value={selectedQuestionIds}>{rows}</TickedQuestions.Provider>
                    </Table>

                  </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        )}

        {!selectedExamId && (
          <Card>
            <CardContent className="py-12 text-center">
              <p className="text-muted-foreground">
                Select an exam above to manage its questions
              </p>
            </CardContent>
          </Card>
        )}

        {/* Question Dialog */}
        <Dialog open={showQuestionDialog} onOpenChange={setShowQuestionDialog}>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{isEditing ? 'Edit Question' : 'Add New Question'}</DialogTitle>
              <DialogDescription>
                {isEditing ? 'Update the question details' : 'Fill in the question details'}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <Label>Question Number</Label>
                  <Input
                    type="number"
                    min={1}
                    value={currentQuestion.question_number || ''}
                    onChange={(e) => setCurrentQuestion({
                      ...currentQuestion,
                      question_number: parseInt(e.target.value) || 1
                    })}
                  />
                </div>
                <div>
                  <Label>Section</Label>
                  <Input
                    value={currentQuestion.section_name || ''}
                    onChange={(e) => setCurrentQuestion({
                      ...currentQuestion,
                      section_name: e.target.value
                    })}
                    placeholder="e.g., General, Physics"
                  />
                </div>
                <div>
                  <Label>Marks</Label>
                  <Input
                    type="number"
                    min={1}
                    value={currentQuestion.marks || ''}
                    onChange={(e) => setCurrentQuestion({
                      ...currentQuestion,
                      marks: parseInt(e.target.value) || examMarks
                    })}
                  />
                </div>
              </div>

              {/* Subject Selection */}
              <div>
                <Label>Subject {examSubjects.length > 0 ? '' : '(No subjects assigned to this exam)'}</Label>
                <Select
                  value={currentQuestion.subject_id || 'none'}
                  onValueChange={(value) => setCurrentQuestion({
                    ...currentQuestion,
                    subject_id: value === 'none' ? null : value
                  })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select a subject" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No Subject</SelectItem>
                    {examSubjects.length > 0 ? (
                      examSubjects.map((subject) => (
                        <SelectItem key={subject.id} value={subject.id}>
                          {subject.name} {subject.code ? `(${subject.code})` : ''}
                        </SelectItem>
                      ))
                    ) : (
                      subjects.map((subject) => (
                        <SelectItem key={subject.id} value={subject.id}>
                          {subject.name} {subject.code ? `(${subject.code})` : ''}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
                {examSubjects.length === 0 && subjects.length > 0 && (
                  <p className="text-xs text-muted-foreground mt-1">
                    Tip: Assign subjects to this exam in the Exam Form for better organization.
                  </p>
                )}
              </div>

              <div>
                <Label>Question Text</Label>
                <Textarea
                  rows={3}
                  value={currentQuestion.question_text || ''}
                  onChange={(e) => setCurrentQuestion({
                    ...currentQuestion,
                    question_text: e.target.value
                  })}
                  placeholder="Enter the question..."
                />
                <TableEditor text={currentQuestion.question_text || ''} onChange={(question_text) => setCurrentQuestion({ ...currentQuestion, question_text })} />
                <div className="mt-2 p-2 border rounded bg-muted/50">
                  <p className="text-[10px] text-muted-foreground mb-1 font-semibold uppercase">Preview:</p>
                  <MathRenderer content={currentQuestion.question_text || ''} />
                </div>
              </div>

              <div className="space-y-2">
                <Label className="flex items-center gap-2">
                  <Image className="w-4 h-4 text-muted-foreground" />
                  Question Image (optional)
                </Label>
                <Input
                  type="file"
                  accept="image/*"
                  disabled={isSaving || isUploadingImage}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;

                    setIsUploadingImage(true);
                    try {
                      const publicUrl = await uploadImageToQuestionUploads(file);
                      setCurrentQuestion((curr) => ({ ...curr, image_url: publicUrl }));
                      toast.success('Question image uploaded');
                    } catch (err) {
                      console.error(err);
                      toast.error('Failed to upload question image');
                    } finally {
                      setIsUploadingImage(false);
                    }
                  }}
                />

                {currentQuestion.image_url && (
                  <div className="space-y-2">
                    <StorageImage
                      src={currentQuestion.image_url}
                      alt="Question diagram"
                      className="max-h-40 w-full object-contain rounded border bg-white"
                      onError={(e) => {
                        (e.target as HTMLImageElement).style.display = 'none';
                      }}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={isSaving || isUploadingImage}
                      onClick={() => setCurrentQuestion((curr) => ({ ...curr, image_url: null }))}
                    >
                      Remove
                    </Button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Option A</Label>
                  <Input
                    value={currentQuestion.option_a || ''}
                    onChange={(e) => setCurrentQuestion({
                      ...currentQuestion,
                      option_a: e.target.value
                    })}
                  />
                  <div className="p-1.5 border rounded bg-muted/30 text-sm mt-1">
                    <MathRenderer content={currentQuestion.option_a || ''} />
                  </div>
                  <Label className="text-xs text-muted-foreground">Image (optional)</Label>
                  <Input
                    type="file"
                    accept="image/*"
                    disabled={isSaving || isUploadingImage}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setIsUploadingImage(true);
                      try {
                        const publicUrl = await uploadImageToQuestionUploads(file);
                        setCurrentQuestion((curr) => ({ ...curr, option_a_image: publicUrl }));
                        toast.success('Option A image uploaded');
                      } catch (err) {
                        console.error(err);
                        toast.error('Failed to upload Option A image');
                      } finally {
                        setIsUploadingImage(false);
                      }
                    }}
                  />
                  {currentQuestion.option_a_image && (
                    <div className="space-y-2">
                      <StorageImage
                        src={currentQuestion.option_a_image}
                        alt="Option A diagram"
                        className="max-h-32 w-full object-contain rounded border bg-white"
                        onError={(e) => {
                          (e.target as HTMLImageElement).style.display = 'none';
                        }}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isSaving || isUploadingImage}
                        onClick={() => setCurrentQuestion((curr) => ({ ...curr, option_a_image: null }))}
                      >
                        Remove
                      </Button>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <Label>Option B</Label>
                  <Input
                    value={currentQuestion.option_b || ''}
                    onChange={(e) => setCurrentQuestion({
                      ...currentQuestion,
                      option_b: e.target.value
                    })}
                  />
                  <div className="p-1.5 border rounded bg-muted/30 text-sm mt-1">
                    <MathRenderer content={currentQuestion.option_b || ''} />
                  </div>
                  <Label className="text-xs text-muted-foreground">Image (optional)</Label>
                  <Input
                    type="file"
                    accept="image/*"
                    disabled={isSaving || isUploadingImage}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setIsUploadingImage(true);
                      try {
                        const publicUrl = await uploadImageToQuestionUploads(file);
                        setCurrentQuestion((curr) => ({ ...curr, option_b_image: publicUrl }));
                        toast.success('Option B image uploaded');
                      } catch (err) {
                        console.error(err);
                        toast.error('Failed to upload Option B image');
                      } finally {
                        setIsUploadingImage(false);
                      }
                    }}
                  />
                  {currentQuestion.option_b_image && (
                    <div className="space-y-2">
                      <StorageImage
                        src={currentQuestion.option_b_image}
                        alt="Option B diagram"
                        className="max-h-32 w-full object-contain rounded border bg-white"
                        onError={(e) => {
                          (e.target as HTMLImageElement).style.display = 'none';
                        }}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isSaving || isUploadingImage}
                        onClick={() => setCurrentQuestion((curr) => ({ ...curr, option_b_image: null }))}
                      >
                        Remove
                      </Button>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <Label>Option C</Label>
                  <Input
                    value={currentQuestion.option_c || ''}
                    onChange={(e) => setCurrentQuestion({
                      ...currentQuestion,
                      option_c: e.target.value
                    })}
                  />
                  <div className="p-1.5 border rounded bg-muted/30 text-sm mt-1">
                    <MathRenderer content={currentQuestion.option_c || ''} />
                  </div>
                  <Label className="text-xs text-muted-foreground">Image (optional)</Label>
                  <Input
                    type="file"
                    accept="image/*"
                    disabled={isSaving || isUploadingImage}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setIsUploadingImage(true);
                      try {
                        const publicUrl = await uploadImageToQuestionUploads(file);
                        setCurrentQuestion((curr) => ({ ...curr, option_c_image: publicUrl }));
                        toast.success('Option C image uploaded');
                      } catch (err) {
                        console.error(err);
                        toast.error('Failed to upload Option C image');
                      } finally {
                        setIsUploadingImage(false);
                      }
                    }}
                  />
                  {currentQuestion.option_c_image && (
                    <div className="space-y-2">
                      <StorageImage
                        src={currentQuestion.option_c_image}
                        alt="Option C diagram"
                        className="max-h-32 w-full object-contain rounded border bg-white"
                        onError={(e) => {
                          (e.target as HTMLImageElement).style.display = 'none';
                        }}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isSaving || isUploadingImage}
                        onClick={() => setCurrentQuestion((curr) => ({ ...curr, option_c_image: null }))}
                      >
                        Remove
                      </Button>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <Label>Option D</Label>
                  <Input
                    value={currentQuestion.option_d || ''}
                    onChange={(e) => setCurrentQuestion({
                      ...currentQuestion,
                      option_d: e.target.value
                    })}
                  />
                  <div className="p-1.5 border rounded bg-muted/30 text-sm mt-1">
                    <MathRenderer content={currentQuestion.option_d || ''} />
                  </div>
                  <Label className="text-xs text-muted-foreground">Image (optional)</Label>
                  <Input
                    type="file"
                    accept="image/*"
                    disabled={isSaving || isUploadingImage}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setIsUploadingImage(true);
                      try {
                        const publicUrl = await uploadImageToQuestionUploads(file);
                        setCurrentQuestion((curr) => ({ ...curr, option_d_image: publicUrl }));
                        toast.success('Option D image uploaded');
                      } catch (err) {
                        console.error(err);
                        toast.error('Failed to upload Option D image');
                      } finally {
                        setIsUploadingImage(false);
                      }
                    }}
                  />
                  {currentQuestion.option_d_image && (
                    <div className="space-y-2">
                      <StorageImage
                        src={currentQuestion.option_d_image}
                        alt="Option D diagram"
                        className="max-h-32 w-full object-contain rounded border bg-white"
                        onError={(e) => {
                          (e.target as HTMLImageElement).style.display = 'none';
                        }}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isSaving || isUploadingImage}
                        onClick={() => setCurrentQuestion((curr) => ({ ...curr, option_d_image: null }))}
                      >
                        Remove
                      </Button>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <Label>Correct Answer</Label>
                <div className="mt-2">
                  <Label className="text-xs text-muted-foreground">Question Type</Label>
                  <Select
                    value={currentQuestion.question_type || 'MCQ'}
                    onValueChange={(value) => {
                      const nextType = value as QuestionType;
                      setCurrentQuestion((curr) => ({
                        ...curr,
                        question_type: nextType,
                        correct_option: nextType === 'NUMERICAL' ? curr.correct_option : (curr.correct_option || 'A'),
                        correct_answer: nextType === 'NUMERICAL' ? '' : nextType === 'MULTI' ? (curr.correct_option || '') : null,
                      }));
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(TYPE_NAMES) as QuestionType[]).map((t) => (
                        <SelectItem key={t} value={t}>{TYPE_NAMES[t]}{t === 'NUMERICAL' ? ' / fill in the blank' : ''}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {isFillBlankDialog ? (
                  <Input
                    value={currentQuestion.correct_answer || ''}
                    onChange={(e) => setCurrentQuestion({
                      ...currentQuestion,
                      correct_answer: e.target.value
                    })}
                    placeholder="Enter the correct fill-in answer"
                  />
                ) : isMultiDialog ? (
                  <div className="mt-2 flex flex-wrap gap-4" role="group" aria-label="Correct options">
                    {['A', 'B', 'C', 'D'].map((k) => {
                      const key = optionLetters(currentQuestion.correct_answer);
                      return (
                        <label key={k} className="flex items-center gap-2 text-sm">
                          <Checkbox
                            checked={key.includes(k)}
                            onCheckedChange={(on) => setCurrentQuestion({
                              ...currentQuestion,
                              correct_answer: on ? optionLetters(key + k) : key.replace(k, ''),
                            })}
                          />
                          Option {k}
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <Select
                    value={currentQuestion.correct_option || 'A'}
                    onValueChange={(value) => setCurrentQuestion({
                      ...currentQuestion,
                      correct_option: value as 'A' | 'B' | 'C' | 'D'
                    })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="A">Option A</SelectItem>
                      <SelectItem value="B">Option B</SelectItem>
                      <SelectItem value="C">Option C</SelectItem>
                      <SelectItem value="D">Option D</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowQuestionDialog(false)}>
                Cancel
              </Button>
              <Button onClick={handleSaveQuestion} disabled={isSaving}>
                {isSaving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                <Save className="w-4 h-4 mr-2" />
                {isEditing ? 'Update' : 'Save'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Bulk Edit Dialog */}
        <Dialog open={showBulkEditDialog} onOpenChange={setShowBulkEditDialog}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                Bulk Update {bulkEditField === 'section' ? 'Section' : bulkEditField === 'subject' ? 'Subject' : 'Marks'}
              </DialogTitle>
              <DialogDescription>
                Update {selectedQuestionIds.size} selected questions
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              {bulkEditField === 'section' && (
                <div>
                  <Label>New Section Name</Label>
                  <Input
                    value={bulkEditValue}
                    onChange={(e) => setBulkEditValue(e.target.value)}
                    placeholder="e.g., Physics, Chemistry, General"
                  />
                </div>
              )}
              {bulkEditField === 'subject' && (
                <div>
                  <Label>New Subject</Label>
                  <Select value={bulkEditValue || 'none'} onValueChange={setBulkEditValue}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select a subject" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No Subject</SelectItem>
                      {(examSubjects.length > 0 ? examSubjects : subjects).map((subject) => (
                        <SelectItem key={subject.id} value={subject.id}>
                          {subject.name} {subject.code ? `(${subject.code})` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {bulkEditField === 'marks' && (
                <div>
                  <Label>New Marks Value</Label>
                  <Input
                    type="number"
                    min={1}
                    value={bulkEditValue}
                    onChange={(e) => setBulkEditValue(e.target.value)}
                    placeholder="e.g., 4"
                  />
                </div>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowBulkEditDialog(false)}>
                Cancel
              </Button>
              <Button onClick={handleBulkUpdate} disabled={isBulkUpdating}>
                {isBulkUpdating && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                Update {selectedQuestionIds.size} Questions
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

      </div>
    </AdminLayout>
  );
};

interface RowActions {
  onMouseEnterRow: (id: string, index: number) => void;
  startDragSelection: (id: string, currentlySelected: boolean, index: number) => void;
  handleSelectQuestion: (id: string, checked: boolean, index: number, isShiftKey?: boolean) => void;
  handleEditQuestion: (question: Question) => void;
  handleDeleteQuestion: (id: string) => void;
  sections: string[];
  subjects: Subject[];
  changed: (id: string, changes: Partial<Question>) => void;
}

interface QuestionRowProps {
  question: Question;
  index: number;
  questionSubject: Subject | undefined;
  extra: boolean;
  act: React.MutableRefObject<RowActions>;
}

const TickedQuestions = createContext<Set<string>>(new Set());

function TickBox({ id, index, act }: { id: string; index: number; act: React.MutableRefObject<RowActions> }) {
  const selected = useContext(TickedQuestions).has(id);
  return (
    <div 
      className="flex items-center justify-center h-full w-full py-3"
      onMouseDown={(e) => {
        // Only start drag selection if it's a left click and not a drag start
        if (e.button === 0) {
          act.current.startDragSelection(id, selected, index);
        }
      }}
    >
      <Checkbox
        checked={selected}
        onClick={(e) => {
          e.stopPropagation();
          act.current.handleSelectQuestion(id, !selected, index, e.shiftKey);
        }}
      />
    </div>
  );
}

const QuestionRow = memo(function QuestionRow({ question, index, questionSubject, extra, act }: QuestionRowProps) {
  const controls = useDragControls();
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const [isLongPressed, setIsLongPressed] = useState(false);

  const handlePointerDown = (e: React.PointerEvent) => {
    // Only trigger for primary button
    if (e.button !== 0) return;

    // Start a timer for long press
    timerRef.current = setTimeout(() => {
      setIsLongPressed(true);
      controls.start(e);
      // Vibrate if supported for tactile feedback
      if ('vibrate' in navigator) {
        navigator.vibrate(50);
      }
    }, 400); // 400ms for long press
  };

  const handlePointerUp = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    setIsLongPressed(false);
  };

  return (
    <Reorder.Item
      value={question}
      as="tr"
      dragListener={false}
      dragControls={controls}
      className={cn(
        "border-b transition-colors cursor-default select-none",
        "hover:bg-muted/50 has-[[data-state=checked]]:bg-primary/5 hover:has-[[data-state=checked]]:bg-primary/10",
        isLongPressed && "bg-primary/10 shadow-md scale-[1.01] z-50 relative border-primary/50"
      )}
      onMouseEnter={() => act.current.onMouseEnterRow(question.id, index)}
    >
      <TableCell className="fold-corner w-10">
        <div 
          className="cursor-grab active:cursor-grabbing p-2 text-muted-foreground hover:text-primary transition-colors flex items-center justify-center"
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          title="Long press and drag to reorder"
        >
          <GripVertical className="w-4 h-4" />
        </div>
      </TableCell>
      <TableCell className="w-12">
        <TickBox id={question.id} index={index} act={act} />
      </TableCell>
      <TableCell className="font-medium">{question.question_number}</TableCell>
      <TableCell className="max-w-md">
        <div className="scroll-math"><MathRenderer content={question.question_text} /></div>
      </TableCell>
      <TableCell>
        {questionSubject ? (
          <span className="text-xs bg-secondary px-2 py-1 rounded">
            {questionSubject.name}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">-</span>
        )}
      </TableCell>
      <TableCell>
        <span>{question.section_name}{extra && <Badge variant="outline" className="ml-2 border-warning">Extra</Badge>}</span>
      </TableCell>
      <TableCell>
        <QuickEdit question={question} sections={act.current.sections} subjectId={(name) => act.current.subjects.find((s) => s.name === name)?.id} onSaved={(c) => act.current.changed(question.id, c as Partial<Question>)} />
      </TableCell>
      <TableCell>{question.marks}</TableCell>
      <TableCell className="text-right">
        <div className="flex justify-end gap-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => act.current.handleEditQuestion(question)}
          >
            <Edit className="w-4 h-4" />
          </Button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="ghost" size="icon" className="text-destructive">
                <Trash2 className="w-4 h-4" />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete Question</AlertDialogTitle>
                <AlertDialogDescription>
                  Are you sure you want to delete question #{question.question_number}?
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={() => act.current.handleDeleteQuestion(question.id)}>
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </TableCell>
    </Reorder.Item>
  );
});

export default QuestionManagement;

