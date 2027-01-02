import React, { useState, useCallback, useRef } from 'react';
import { useExamMarks } from '@/hooks/useExamMarks';
import { extractQuestionsAccurate, pageList, type OcrQuestion } from '@/lib/pdfOcr';
import { fillQuestions, filledText, fromFile, isOpen } from '@/lib/fillQuestions';
import { StoppedReading, UndoBar, type Undo } from '@/components/admin/StoppedReading';
import { StorageImage } from '@/lib/storageUrl';
import { Upload, FileImage, FileText, Loader2, Check, Save, Edit, Trash2, AlertTriangle, CheckCircle, HelpCircle, StopCircle, Image, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { Progress } from '@/components/ui/progress';
import { MathRenderer } from '@/components/exam/MathRenderer';

interface ExtractedQuestion {
  question_number: number;
  question_text: string;
  question_type?: 'MCQ' | 'NUMERICAL' | 'MATCH_COLUMN';
  option_a?: string;
  option_b?: string;
  option_c?: string;
  option_d?: string;
  section_name: string;
  suggested_marks: number;
  correct_option?: 'A' | 'B' | 'C' | 'D' | null;
  correct_answer?: string | null;
  solution_text?: string | null;
  confidence_score?: number;
  has_image?: boolean;
  image_description?: string | null;
  /** The diagram, cut out of the page */
  image_url?: string | null;
  /** Pictures used as options */
  option_images?: Partial<Record<'A' | 'B' | 'C' | 'D', string>>;
  selected?: boolean;
  /** What an AI filled in, in words. */
  by_ai?: string;
  needs_review?: boolean;
}

type Read = OcrQuestion & Partial<ExtractedQuestion>;
const asRead = (q: ExtractedQuestion) => q as Read;
const statsOf = (list: ExtractedQuestion[]) => ({
  total: list.length,
  withAnswers: list.filter((q) => (q.question_type === 'MCQ' ? q.correct_option : q.correct_answer)).length,
  flagged: list.filter((q) => (q.confidence_score || 0) > 0 && (q.confidence_score || 0) < 0.7).length,
  withImages: list.filter((q) => q.has_image).length,
});

/** AI fills in the answers and options that could not be read. The teacher sees which ones. */
async function fillIn(questions: Read[], stopped: () => boolean, onStatus: (text: string) => void) {
  const list = questions.map((q) => fromFile(q, 'file', 0)), open = list.filter(isOpen);
  if (!open.length) return { questions, text: '' };
  const now = new Map(list.map((c) => [c.id, c]));
  const done = await fillQuestions(open.map((c) => c.id), { stopped, onStatus, get: (id) => now.get(id), update: (id, change) => now.set(id, { ...now.get(id)!, ...change }) });
  return {
    text: filledText(done, stopped()),
    questions: questions.map((q, i): Read => {
      const c = now.get(list[i].id)!;
      if (!done.ids.includes(c.id)) return q;
      const agrees = c.check.status === 'agrees', answered = !list[i].correctOption && !list[i].correctAnswer;
      return {
        ...q, option_a: c.optionA, option_b: c.optionB, option_c: c.optionC, option_d: c.optionD,
        correct_option: (c.correctOption || null) as OcrQuestion['correct_option'],
        correct_answer: c.correctAnswer || (q.question_type === 'MATCH_COLUMN' ? c.correctOption : '') || null,
        confidence_score: agrees ? 0.9 : c.check.status === 'unchecked' ? 0.5 : 0.4,
        by_ai: [c.optionsByAi && `option ${c.optionsByAi}`, answered && 'answer'].filter(Boolean).join(' and '),
        needs_review: !agrees || !!c.optionsByAi,
      };
    }),
  };
}

interface QuestionUploadProps {
  examId: string;
  onQuestionsImported: () => void;
}

// Confidence score badge component
function ConfidenceBadge({ score }: { score: number }) {
  if (score >= 0.8) {
    return (
      <Badge variant="default" className="bg-success hover:bg-success/90">
        <CheckCircle className="w-3 h-3 mr-1" />
        {Math.round(score * 100)}%
      </Badge>
    );
  } else if (score >= 0.5) {
    return (
      <Badge variant="secondary" className="bg-warning text-white hover:bg-warning/90">
        <AlertTriangle className="w-3 h-3 mr-1" />
        {Math.round(score * 100)}%
      </Badge>
    );
  } else {
    return (
      <Badge variant="outline" className="border-destructive text-destructive">
        <HelpCircle className="w-3 h-3 mr-1" />
        {score > 0 ? `${Math.round(score * 100)}%` : 'No answer'}
      </Badge>
    );
  }
}

export function QuestionUpload({ examId, onQuestionsImported }: QuestionUploadProps) {
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractedQuestions, setExtractedQuestions] = useState<ExtractedQuestion[]>([]);
  const examMarks = useExamMarks(examId);
  const examMarksRef = useRef(examMarks); // read by the extraction callbacks, which outlive a render
  examMarksRef.current = examMarks;
  const [showPreview, setShowPreview] = useState(false);
  const [progress, setProgress] = useState(0);
  const [editingQuestion, setEditingQuestion] = useState<ExtractedQuestion | null>(null);
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [extractionStats, setExtractionStats] = useState<{
    total: number;
    withAnswers: number;
    flagged: number;
    withImages: number;
  } | null>(null);
  
  const abortControllerRef = useRef<AbortController | null>(null);
  const [ocrMessage, setOcrMessage] = useState<string | null>(null);
  const [halted, setHalted] = useState<{ questions: OcrQuestion[]; notRead: number[]; file: File } | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);

  const review = useCallback((questions: Read[]) => {
    const mapped: ExtractedQuestion[] = questions.map((q) => ({ ...q, suggested_marks: examMarksRef.current }));
    setExtractionStats(statsOf(mapped));
    setExtractedQuestions(mapped);
    setShowPreview(mapped.length > 0);
    const lost = questions.filter((q) => q.picture_failed).map((q) => q.question_number);
    if (lost.length) toast.warning(`The pictures of question ${lost.join(', ')} could not be stored. Add them by hand, or upload the file again.`);
  }, []);

  // Page by page in the browser, with the real diagrams cut out
  const readPaper = useCallback(async (file: File) => {
    abortControllerRef.current = new AbortController();
    setIsExtracting(true);
    setUndo(null);
    setProgress(5);
    setOcrMessage('Preparing pages...');
    try {
      const { questions, failedPages, models, stopped, notRead } = await extractQuestionsAccurate(file, {
        examId,
        signal: abortControllerRef.current.signal,
        onProgress: (p) => {
          setProgress(Math.max(5, Math.round((p.done / p.total) * 100)));
          setOcrMessage(p.message + (p.failed.length ? ` (failed: ${p.failed.join(', ')})` : ''));
        },
      });

      if (stopped) {
        if (questions.length) setHalted({ questions, notRead, file });
        else toast.info('Reading stopped. No question had been read yet.');
        return;
      }
      // A page that could not be read may be the answer key.
      const filled = failedPages.length ? { questions, text: '' } : await fillIn(questions, () => !!abortControllerRef.current?.signal.aborted, setOcrMessage);
      review(filled.questions);
      if (filled.text) toast.info(filled.text, { duration: 12000 });
      setProgress(100);

      if (questions.length === 0) toast.error('No questions were found in this file.');
      else toast.success(`Extracted ${questions.length} questions (${questions.filter((q) => q.has_image).length} with captured images) using ${models.join(', ')}`);
      if (failedPages.length) {
        toast.warning(`Pages ${failedPages.join(', ')} could not be read. Upload the same file again to retry only those pages.`);
      }
    } catch (e: any) {
      toast.error(e?.message || 'Extraction failed');
      setProgress(0);
    } finally {
      setIsExtracting(false);
      setOcrMessage(null);
    }
  }, [examId, review]);

  const [filling, setFilling] = useState('');
  const openCount = extractedQuestions.filter((q) => isOpen(fromFile(asRead(q), 'file', 0))).length;
  /** For the questions that are in the list already. */
  const fillMissing = async () => {
    const before = extractedQuestions;
    abortControllerRef.current = new AbortController();
    setFilling('Starting');
    try {
      const filled = await fillIn(before.map(asRead), () => !!abortControllerRef.current?.signal.aborted, setFilling);
      // A question that was changed or removed meanwhile stays as it is.
      setExtractedQuestions((list) => {
        const next = list.map((q) => { const i = before.indexOf(q); return i < 0 ? q : { ...q, ...filled.questions[i] }; });
        setExtractionStats(statsOf(next));
        return next;
      });
      toast.info(filled.text, { duration: 12000 });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setFilling('');
    }
  };

  /** The answer to "save the questions already read?" */
  const settle = (keep: boolean) => {
    if (!halted) return;
    const { questions, notRead, file } = halted;
    setHalted(null);
    if (keep) {
      review(questions);
      toast.info(`Page ${pageList(notRead)} ${notRead.length === 1 ? 'was' : 'were'} not read.`);
    } else {
      setUndo({ text: `${questions.length} question${questions.length === 1 ? '' : 's'} from ${file.name} not saved.`, run: () => { setUndo(null); review(questions); } });
    }
  };

  const handleFileUpload = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const allowedTypes = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      toast.error('Please upload a PDF or image file (JPEG, PNG, WebP)');
      return;
    }

    event.target.value = '';
    await readPaper(file);
  }, [readPaper]);

  const handleCancel = () => abortControllerRef.current?.abort();

  const toggleQuestionSelection = (index: number) => {
    setExtractedQuestions(prev => 
      prev.map((q, i) => i === index ? { ...q, selected: !q.selected } : q)
    );
  };

  const toggleSelectAll = () => {
    const allSelected = extractedQuestions.every(q => q.selected);
    setExtractedQuestions(prev => prev.map(q => ({ ...q, selected: !allSelected })));
  };

  const handleEditQuestion = (question: ExtractedQuestion) => {
    setEditingQuestion({ ...question });
    setShowEditDialog(true);
  };

  const handleSaveEdit = () => {
    if (!editingQuestion) return;
    
    setExtractedQuestions(prev =>
      prev.map(q => 
        q.question_number === editingQuestion.question_number ? editingQuestion : q
      )
    );
    setShowEditDialog(false);
    setEditingQuestion(null);
  };

  const handleDeleteQuestion = (index: number) => {
    const gone = extractedQuestions[index];
    setExtractedQuestions(prev => prev.filter((_, i) => i !== index));
    setShowPreview(extractedQuestions.length > 1);
    setUndo({ text: `Question ${gone.question_number} removed.`, run: () => {
      setExtractedQuestions(prev => [...prev.slice(0, index), gone, ...prev.slice(index)]);
      setShowPreview(true);
      setUndo(null);
    } });
  };

  const handleImportQuestions = async () => {
    const selectedQuestions = extractedQuestions.filter(q => q.selected);
    
    if (selectedQuestions.length === 0) {
      toast.error('Please select at least one question to import');
      return;
    }

    const missingAnswers = selectedQuestions.filter(q => q.question_type === 'MCQ' ? !q.correct_option : !q.correct_answer);
    if (missingAnswers.length > 0) {
      toast.error(`Please assign correct answers to all ${missingAnswers.length} selected questions`);
      return;
    }

    setIsImporting(true);

    try {
      // Get current max question number
      const { data: existingQuestions } = await supabase
        .from('questions')
        .select('question_number')
        .eq('exam_id', examId)
        .order('question_number', { ascending: false })
        .limit(1);

      const startNumber = (existingQuestions?.[0]?.question_number || 0) + 1;

      // Insert questions with expanded fields
      const questionsToInsert = selectedQuestions.map((q, index) => ({
        exam_id: examId,
        question_number: startNumber + index,
        question_text: q.question_text,
        question_type: q.question_type || 'MCQ',
        option_a: q.option_a,
        option_b: q.option_b,
        option_c: q.option_c,
        option_d: q.option_d,
        correct_option: q.correct_option,
        correct_answer: q.correct_answer,
        solution_text: q.solution_text,
        section_name: q.section_name || 'General',
        marks: q.suggested_marks || examMarks,
        image_url: q.image_url || null,
        ...(selectedQuestions.some((x) => x.needs_review) ? { needs_review: !!q.needs_review } : {}),
      }));

      const { data: inserted, error } = await supabase.from('questions').insert(questionsToInsert).select('id, question_number');

      if (error) {
        throw new Error('Failed to import questions');
      }

      // Option images -> question_images (exam-login reads these per option)
      const idByNumber = new Map((inserted || []).map((r: { id: string; question_number: number }) => [r.question_number, r.id]));
      const optionRows = selectedQuestions.flatMap((q, index) =>
        Object.entries(q.option_images || {}).map(([key, url]) => ({
          question_id: idByNumber.get(startNumber + index) as string,
          image_url: url as string,
          image_type: 'option_image',
          option_key: key,
        })),
      ).filter((r) => r.question_id && r.image_url);
      if (optionRows.length) {
        const { error: imgErr } = await supabase.from('question_images').insert(optionRows);
        if (imgErr) toast.warning('Questions imported, but some option images could not be linked: ' + imgErr.message);
      }

      toast.success(`Successfully imported ${selectedQuestions.length} questions`);
      setShowPreview(false);
      setExtractedQuestions([]);
      setExtractionStats(null);
      setUndo(null);
      onQuestionsImported();
    } catch (error: any) {
      console.error('Import error:', error);
      toast.error(error.message || 'Failed to import questions');
    } finally {
      setIsImporting(false);
    }
  };

  const setCorrectOption = (index: number, option: 'A' | 'B' | 'C' | 'D') => {
    setExtractedQuestions(prev =>
      prev.map((q, i) => i === index ? { ...q, correct_option: option, confidence_score: 1.0 } : q)
    );
  };

  if (showPreview && extractedQuestions.length > 0) {
    const selectedCount = extractedQuestions.filter(q => q.selected).length;
    const selectedWithAnswers = extractedQuestions.filter(q => q.selected && q.correct_option).length;
    const lowConfidenceCount = extractedQuestions.filter(q => q.confidence_score && q.confidence_score < 0.7 && q.correct_option).length;
    const imageCount = extractedQuestions.filter(q => q.has_image).length;

    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            Review Extracted Questions
            {lowConfidenceCount > 0 && (
              <Badge variant="secondary" className="bg-warning text-white">
                <AlertTriangle className="w-3 h-3 mr-1" />
                {lowConfidenceCount} need review
              </Badge>
            )}
            {imageCount > 0 && (
              <Badge variant="outline" className="border-foreground text-muted-foreground">
                <Image className="w-3 h-3 mr-1" />
                {imageCount} with diagrams
              </Badge>
            )}
          </CardTitle>
          <CardDescription>
            {extractionStats && (
              <div className="flex gap-4 mt-2 flex-wrap">
                <span>Total: <strong>{extractionStats.total}</strong></span>
                <span>Answers: <strong className="text-success">{extractionStats.withAnswers}</strong></span>
                <span>Low Confidence: <strong className="text-warning">{extractionStats.flagged}</strong></span>
                <span>With Diagrams: <strong className="text-foreground">{extractionStats.withImages}</strong></span>
              </div>
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {undo && <UndoBar undo={undo} disabled={isImporting} onClose={() => setUndo(null)} />}
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-4">
              <Checkbox
                checked={extractedQuestions.every(q => q.selected)}
                onCheckedChange={toggleSelectAll}
              />
              <span className="text-sm">Select All ({selectedCount} of {extractedQuestions.length})</span>
            </div>
            <div className="text-sm text-muted-foreground">
              Ready to import: <strong className={selectedWithAnswers === selectedCount ? 'text-success' : 'text-warning'}>
                {selectedWithAnswers}/{selectedCount}
              </strong>
            </div>
          </div>
          {(openCount > 0 || filling) && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded border bg-muted/40 p-3 text-sm" role="status">
              <span>{filling || `${openCount} question${openCount === 1 ? ' has' : 's have'} no answer or missing options.`}</span>
              {filling
                ? <Button size="sm" variant="outline" onClick={handleCancel}><StopCircle className="mr-1.5 h-4 w-4" />Stop</Button>
                : <Button size="sm" disabled={isImporting} onClick={() => void fillMissing()}><Sparkles className="mr-1.5 h-4 w-4" />Fill missing with AI ({openCount})</Button>}
            </div>
          )}

          <div className="max-h-[500px] overflow-y-auto border rounded-lg">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12">Select</TableHead>
                  <TableHead className="w-12">#</TableHead>
                  <TableHead>Question</TableHead>
                  <TableHead>Section</TableHead>
                  <TableHead>Answer</TableHead>
                  <TableHead>Confidence</TableHead>
                  <TableHead>Diagram</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TooltipProvider>
                  {extractedQuestions.map((question, index) => {
                    const isLowConfidence = question.confidence_score !== undefined && question.confidence_score < 0.7 && question.correct_option;
                    return (
                      <TableRow 
                        key={index} 
                        className={`${!question.selected ? 'opacity-50' : ''} ${isLowConfidence ? 'bg-warning/10 ' : ''}`}
                      >
                        <TableCell>
                          <Checkbox
                            checked={question.selected}
                            onCheckedChange={() => toggleQuestionSelection(index)}
                          />
                        </TableCell>
                        <TableCell>
                          {question.question_number}
                          {isLowConfidence && (
                            <Tooltip>
                              <TooltipTrigger>
                                <AlertTriangle className="w-4 h-4 text-warning ml-1 inline" />
                              </TooltipTrigger>
                              <TooltipContent>
                                Low confidence - please verify
                              </TooltipContent>
                            </Tooltip>
                          )}
                        </TableCell>
                        <TableCell className="max-w-xs overflow-hidden">
                          <div className="truncate">
                            <MathRenderer content={question.question_text} />
                          </div>
                          {question.by_ai && <p className="mt-1 text-xs text-warning">By AI: {question.by_ai}. Compare with the paper.</p>}
                        </TableCell>
                        <TableCell>{question.section_name}</TableCell>
                        <TableCell>
                          {question.question_type === 'NUMERICAL' || question.question_type === 'MATCH_COLUMN' ? (
                            <div className="flex flex-col gap-1">
                              <Input 
                                className="w-24 h-8 text-xs font-mono"
                                value={question.correct_answer || ''}
                                onChange={(e) => {
                                  // Update logic for correct_answer
                                  const newQuestions = [...extractedQuestions];
                                  newQuestions[index].correct_answer = e.target.value;
                                  setExtractedQuestions(newQuestions);
                                }}
                                placeholder="Answer"
                              />
                              <span className="text-[9px] text-muted-foreground uppercase font-bold">{question.question_type}</span>
                            </div>
                          ) : (
                            <Select
                              value={question.correct_option || ''}
                              onValueChange={(value) => setCorrectOption(index, value as 'A' | 'B' | 'C' | 'D')}
                            >
                              <SelectTrigger className={`w-24 ${!question.correct_option ? 'border-destructive/40' : ''}`}>
                                <SelectValue placeholder="Select" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="A">A</SelectItem>
                                <SelectItem value="B">B</SelectItem>
                                <SelectItem value="C">C</SelectItem>
                                <SelectItem value="D">D</SelectItem>
                              </SelectContent>
                            </Select>
                          )}
                        </TableCell>
                        <TableCell>
                          <ConfidenceBadge score={question.confidence_score || 0} />
                        </TableCell>
                        <TableCell>
                          {question.has_image ? (
                            <Tooltip>
                              <TooltipTrigger>
                                <Badge variant="outline" className="border-foreground text-muted-foreground">
                                  <Image className="w-3 h-3" />
                                </Badge>
                              </TooltipTrigger>
                              <TooltipContent className="max-w-xs">
                                {question.image_url ? (
                                  <StorageImage src={question.image_url} alt="Captured diagram" className="max-w-[260px] max-h-[200px] bg-white" />
                                ) : (
                                  question.image_description || 'Has diagram/figure'
                                )}
                              </TooltipContent>
                            </Tooltip>
                          ) : (
                            <span className="text-muted-foreground text-xs">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleEditQuestion(question)}
                            >
                              <Edit className="w-4 h-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="text-destructive"
                              onClick={() => handleDeleteQuestion(index)}
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TooltipProvider>
              </TableBody>
            </Table>
          </div>

          <div className="flex justify-between pt-4">
            <Button variant="outline" disabled={isImporting} onClick={() => {
              const list = extractedQuestions;
              setShowPreview(false);
              setExtractedQuestions([]);
              setUndo({ text: `${list.length} question${list.length === 1 ? '' : 's'} not saved.`, run: () => { setExtractedQuestions(list); setShowPreview(true); setUndo(null); } });
            }}>
              Cancel
            </Button>
            <Button 
              onClick={handleImportQuestions} 
              disabled={isImporting || selectedWithAnswers === 0}
            >
              {isImporting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              <Save className="w-4 h-4 mr-2" />
              Import {selectedWithAnswers} Questions
            </Button>
          </div>
        </CardContent>

        {/* Edit Dialog */}
        <Dialog open={showEditDialog} onOpenChange={setShowEditDialog}>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Edit Question</DialogTitle>
              <DialogDescription>
                Modify the extracted question details
              </DialogDescription>
            </DialogHeader>
            {editingQuestion && (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-4">
                  <div>
                    <Label>Question Number</Label>
                    <Input
                      type="number"
                      value={editingQuestion.question_number}
                      onChange={(e) => setEditingQuestion({
                        ...editingQuestion,
                        question_number: parseInt(e.target.value) || 1
                      })}
                    />
                  </div>
                  <div>
                    <Label>Section</Label>
                    <Input
                      value={editingQuestion.section_name}
                      onChange={(e) => setEditingQuestion({
                        ...editingQuestion,
                        section_name: e.target.value
                      })}
                    />
                  </div>
                  <div>
                    <Label>Marks</Label>
                    <Input
                      type="number"
                      value={editingQuestion.suggested_marks}
                      onChange={(e) => setEditingQuestion({
                        ...editingQuestion,
                        suggested_marks: parseInt(e.target.value) || examMarks
                      })}
                    />
                  </div>
                </div>

                <div>
                  <Label>Question Text</Label>
                  <Textarea
                    rows={3}
                    value={editingQuestion.question_text}
                    onChange={(e) => setEditingQuestion({
                      ...editingQuestion,
                      question_text: e.target.value
                    })}
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label>Option A</Label>
                    <Input
                      value={editingQuestion.option_a}
                      onChange={(e) => setEditingQuestion({
                        ...editingQuestion,
                        option_a: e.target.value
                      })}
                    />
                  </div>
                  <div>
                    <Label>Option B</Label>
                    <Input
                      value={editingQuestion.option_b}
                      onChange={(e) => setEditingQuestion({
                        ...editingQuestion,
                        option_b: e.target.value
                      })}
                    />
                  </div>
                  <div>
                    <Label>Option C</Label>
                    <Input
                      value={editingQuestion.option_c}
                      onChange={(e) => setEditingQuestion({
                        ...editingQuestion,
                        option_c: e.target.value
                      })}
                    />
                  </div>
                  <div>
                    <Label>Option D</Label>
                    <Input
                      value={editingQuestion.option_d}
                      onChange={(e) => setEditingQuestion({
                        ...editingQuestion,
                        option_d: e.target.value
                      })}
                    />
                  </div>
                </div>

                <div>
                  <Label>Correct Answer</Label>
                  <Select
                    value={editingQuestion.correct_option || ''}
                    onValueChange={(value) => setEditingQuestion({
                      ...editingQuestion,
                      correct_option: value as 'A' | 'B' | 'C' | 'D',
                      confidence_score: 1.0
                    })}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select correct answer" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="A">Option A</SelectItem>
                      <SelectItem value="B">Option B</SelectItem>
                      <SelectItem value="C">Option C</SelectItem>
                      <SelectItem value="D">Option D</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {editingQuestion.has_image && editingQuestion.image_description && (
                  <div className="p-3 bg-muted rounded-lg">
                    <span className="text-sm font-medium text-foreground ">Diagram Description:</span>
                    <p className="text-sm text-foreground mt-1">{editingQuestion.image_description}</p>
                  </div>
                )}

                {editingQuestion.confidence_score !== undefined && (
                  <div className="flex items-center gap-2 p-3 bg-muted rounded-lg">
                    <span className="text-sm text-muted-foreground">OCR Confidence:</span>
                    <ConfidenceBadge score={editingQuestion.confidence_score} />
                  </div>
                )}
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowEditDialog(false)}>
                Cancel
              </Button>
              <Button onClick={handleSaveEdit}>
                <Check className="w-4 h-4 mr-2" />
                Save Changes
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Upload className="w-5 h-5" />
          Upload Question Paper
        </CardTitle>
        <CardDescription>
          Choose a PDF or photo of the paper. Questions, answers and diagrams are read page by page, and you check them before saving.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {halted && (
          <StoppedReading count={halted.questions.length} notRead={halted.notRead} onKeep={() => settle(true)} onDiscard={() => settle(false)}
            onContinue={() => { setHalted(null); readPaper(halted.file); }} />
        )}
        {undo && !isExtracting && <UndoBar undo={undo} onClose={() => setUndo(null)} />}
        {isExtracting && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Loader2 className="w-5 h-5 animate-spin text-primary" />
                <span className="text-sm font-medium">
                  Reading the paper...
                </span>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="destructive" onClick={handleCancel}>
                  <StopCircle className="w-4 h-4 mr-1" />
                  Cancel
                </Button>
              </div>
            </div>
            
            <Progress value={progress} className="h-2" />
            
            {ocrMessage && <p className="text-xs text-muted-foreground">{ocrMessage}</p>}
          </div>
        )}

        {!isExtracting && (
          <div className="border-2 border-dashed border-muted-foreground/25 rounded-lg p-8 text-center hover:border-primary/50 transition-colors">
            <div className="flex justify-center gap-4 mb-4">
              <FileImage className="w-10 h-10 text-muted-foreground" />
              <FileText className="w-10 h-10 text-muted-foreground" />
            </div>
            <Label 
              htmlFor="file-upload" 
              className="cursor-pointer text-sm text-muted-foreground hover:text-primary transition-colors"
            >
              <span className="font-medium text-foreground underline">Choose a file</span>
              <br />
              <span className="text-xs">PDF, JPEG, PNG or WebP (max 10MB)</span>
            </Label>
            <Input
              id="file-upload"
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp"
              className="hidden"
              onChange={handleFileUpload}
            />
          </div>
        )}

      </CardContent>
    </Card>
  );
}
