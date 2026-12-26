import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import { MathRenderer, containsLatex } from './MathRenderer';
import { QuestionImage } from './QuestionImage';

interface Question {
  id: string;
  question_number: number;
  question_text: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  section_name: string;
  marks: number;
  negative_marks?: number | null;
  question_type?: 'MCQ' | 'MULTI' | 'NUMERICAL' | 'MATCH_COLUMN' | null;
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

type OptionKey = 'A' | 'B' | 'C' | 'D';

interface QuestionPanelProps {
  question: Question;
  /** the chosen letter, or all chosen letters ("AC") when more than one option can be correct */
  selectedOption: string | null;
  textAnswer?: string | null;
  isMarkedForReview: boolean;
  onSelectOption: (option: string) => void;
  onChangeTextAnswer?: (value: string) => void;
  /** displayed letter -> original letter (option shuffling). Answers are always the ORIGINAL letter. */
  optionOrder?: Record<OptionKey, OptionKey> | null;
  /** show the second-language text where available */
  showAlt?: boolean;
  /** number shown in the badge (position when questions are shuffled) */
  displayNumber?: number;
}

export function QuestionPanel({
  question,
  selectedOption,
  textAnswer,
  isMarkedForReview,
  onSelectOption,
  onChangeTextAnswer,
  optionOrder,
  showAlt = false,
  displayNumber,
}: QuestionPanelProps) {
  const original: Record<OptionKey, { value: string; alt?: string | null; imageUrl?: string | null }> = {
    A: { value: question.option_a, alt: question.option_a_alt, imageUrl: question.option_a_image },
    B: { value: question.option_b, alt: question.option_b_alt, imageUrl: question.option_b_image },
    C: { value: question.option_c, alt: question.option_c_alt, imageUrl: question.option_c_image },
    D: { value: question.option_d, alt: question.option_d_alt, imageUrl: question.option_d_image },
  };
  const options = (['A', 'B', 'C', 'D'] as OptionKey[]).map((displayKey) => {
    const src = optionOrder?.[displayKey] ?? displayKey;
    const o = original[src];
    return {
      key: displayKey, // letter the student sees
      answerKey: src, // letter that is saved and scored
      value: (showAlt && o.alt) || o.value,
      imageUrl: o.imageUrl,
    };
  });
  const questionText = (showAlt && question.question_text_alt) || question.question_text;

  // Determine question type (default MCQ)
  const questionType = question.question_type || 'MCQ';
  const isMulti = questionType === 'MULTI';
  const isChosen = (answerKey: string) => (isMulti ? !!selectedOption?.includes(answerKey) : selectedOption === answerKey);

  // Check if question text contains LaTeX
  const questionHasLatex = containsLatex(questionText);

  return (
    <div className="space-y-6">
      {/* Question Header */}
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <span className="flex items-center justify-center w-10 h-10 rounded-full bg-primary text-primary-foreground font-bold">
            {displayNumber ?? question.question_number}
          </span>
          <div>
            <span className="text-sm text-muted-foreground">{question.section_name}</span>
            <span className="ml-2 text-sm font-medium text-primary">
              (+{question.marks}{question.negative_marks != null ? `, ${question.negative_marks > 0 ? `-${question.negative_marks}` : 'no negative'}` : ' marks'})
            </span>
            {isMulti && <span className="block text-sm font-medium">One or more options may be correct. Choose all of them.</span>}
          </div>
        </div>
        {isMarkedForReview && (
          <span className="px-2 py-1 text-xs font-medium bg-purple-100 text-purple-700 rounded">
            Marked for Review
          </span>
        )}
      </div>

      {/* Question Text */}
      <div className="text-lg leading-relaxed p-4 bg-secondary/50 rounded-lg border">
        {questionHasLatex ? (
          <MathRenderer content={questionText} />
        ) : (
          questionText
        )}
      </div>

      {/* Question Image/Diagram */}
      {question.image_url && (
        <QuestionImage 
          imageUrl={question.image_url} 
          altText={`Diagram for question ${question.question_number}`}
          className="my-4"
        />
      )}

      {/* MCQ options or text answer box based on type */}
      {questionType === 'NUMERICAL' ? (
        <div className="space-y-2">
          <Label htmlFor={`answer-${question.id}`} className="text-sm font-medium">
            Enter your answer
          </Label>
          <input
            id={`answer-${question.id}`}
            type="text"
            className="w-full px-3 py-2 border rounded-md bg-background"
            value={textAnswer || ''}
            onChange={(e) => onChangeTextAnswer?.(e.target.value)}
            placeholder="Type your answer here"
          />
        </div>
      ) : (
        <RadioGroup
          aria-label={isMulti ? 'Choose all correct options' : 'Choose one option'}
          role={isMulti ? 'group' : 'radiogroup'}
          value={options.find((o) => o.answerKey === selectedOption)?.key || ''}
          onValueChange={(displayKey) => onSelectOption(options.find((o) => o.key === displayKey)?.answerKey || displayKey)}
          className="space-y-3"
        >
          {options.map((option) => {
            const optionHasLatex = containsLatex(option.value);
            
            return (
              <div
                key={option.key}
                className={cn(
                  'flex items-start gap-3 p-4 rounded-lg border-2 cursor-pointer transition-all',
                  isChosen(option.answerKey)
                    ? 'border-primary bg-primary/5'
                    : 'border-border hover:border-muted-foreground/50 hover:bg-muted/50'
                )}
                onClick={() => onSelectOption(option.answerKey)}
              >
                {isMulti ? (
                  // The whole row handles the click.
                  <Checkbox
                    checked={isChosen(option.answerKey)}
                    aria-label={`Option ${option.key}`}
                    className="mt-1"
                    onClick={(e) => { e.stopPropagation(); onSelectOption(option.answerKey); }}
                  />
                ) : (
                  <RadioGroupItem
                    value={option.key}
                    id={`option-${option.key}`}
                    className="mt-0.5"
                  />
                )}
                <Label
                  htmlFor={isMulti ? undefined : `option-${option.key}`}
                  className="flex-1 cursor-pointer text-base leading-relaxed"
                >
                  <span className="font-semibold mr-2">({option.key})</span>
                  {optionHasLatex ? (
                    <MathRenderer content={option.value} />
                  ) : (
                    option.value
                  )}
                  {/* Option Image */}
                  {option.imageUrl && (
                    <div className="mt-2">
                      <QuestionImage 
                        imageUrl={option.imageUrl} 
                        altText={`Option ${option.key} diagram`}
                        className="max-h-32"
                        compact
                      />
                    </div>
                  )}
                </Label>
              </div>
            );
          })}
        </RadioGroup>
      )}
    </div>
  );
}
