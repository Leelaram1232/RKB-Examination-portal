import 'katex/dist/katex.min.css';
import katex from 'katex';
import { memo } from 'react';
import { hasTable, splitTables } from '../../../supabase/functions/_shared/tables';
import { QuestionTable } from './QuestionTable';

interface MathRendererProps {
  content: string;
  className?: string;
  inline?: boolean;
}

// Patterns to detect LaTeX content
const INLINE_MATH_PATTERN = /\$([^$]+)\$|\\\([\s\S]+?\\\)/;
const BLOCK_MATH_PATTERN = /\$\$([^$]+)\$\$|\\\[[\s\S]+?\\\]/;
const LATEX_COMMANDS = /\\[a-zA-Z]+/;
const MATH_OPERATORS = /[\^_]\{[^}]*\}|[\^_][a-zA-Z0-9]/;

// Check if text contains LaTeX
export function containsLatex(text: string): boolean {
  if (!text) return false;
  return (
    INLINE_MATH_PATTERN.test(text) ||
    BLOCK_MATH_PATTERN.test(text) ||
    LATEX_COMMANDS.test(text) ||
    MATH_OPERATORS.test(text)
  );
}

// Normalize control characters that may have been produced by JSON parsing
/* eslint-disable no-control-regex -- matching control characters is the purpose here */
function normalizeLatexString(text: string): string {
  return text
    .replace(/\u0008/g, '\\b')
    .replace(/\u000c/g, '\\f')
    .replace(/\u000d/g, '\\r')
    .replace(/\u0009/g, '\\t')
    .replace(/\u000b/g, '\\v');
}
/* eslint-enable no-control-regex */

// Strip delimiters from a math string
function stripDelimiters(math: string): string {
  const s = math.trim();
  if (s.startsWith('$$') && s.endsWith('$$')) return s.slice(2, -2);
  if (s.startsWith('\\[') && s.endsWith('\\]')) return s.slice(2, -2);
  if (s.startsWith('$') && s.endsWith('$')) return s.slice(1, -1);
  if (s.startsWith('\\(') && s.endsWith('\\)')) return s.slice(2, -2);
  return s;
}

// Fix common typos found in database content
function fixCommonTypos(math: string): string {
  return math
    .replace(/\\rightarrrow/g, '\\rightarrow')
    .replace(/\\leftarrrow/g, '\\leftarrow')
    .replace(/\\rightarow/g, '\\rightarrow')
    .replace(/\\leftarow/g, '\\leftarrow')
    .replace(/\\bold/g, '\\mathbf');
}

// Making a formula is slow and the same ones come back at every change of a page, so the results are kept.
const made = new Map<string, string | null>();
function formula(math: string, displayMode: boolean): string | null {
  const key = `${displayMode}${math}`;
  let html = made.get(key);
  if (html === undefined) {
    try {
      html = katex.renderToString(fixCommonTypos(math), { displayMode, throwOnError: false, errorColor: 'inherit', strict: false, trust: false });
    } catch {
      html = null;
    }
    if (made.size > 3000) made.clear();
    made.set(key, html);
  }
  return html;
}

// Safe KaTeX renderer component; shows the original text when it cannot be read
function SafeMath({ math, displayMode = false }: { math: string; displayMode?: boolean }) {
  const html = formula(stripDelimiters(math), displayMode);
  return html === null ? <span>{math}</span> : <span dangerouslySetInnerHTML={{ __html: html }} />;
}

// The delimiter-based split regex
// Matches: $$...$$, \[...\], $...$, \(...\)
const DELIMITER_REGEX = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\$[\s\S]+?\$|\\\([\s\S]+?\\\))/g;

// Parse and render text with LaTeX
export const MathRenderer = memo(function MathRenderer({ content, className = '' }: MathRendererProps) {
  if (!content) return null;

  if (hasTable(content)) {
    return (
      <div className={className}>
        {splitTables(content).map((p, i) => (p.table
          ? <QuestionTable key={i} table={p.table} say={(c) => <MathRenderer content={c} />} />
          : <MathRenderer key={i} content={p.text} />))}
      </div>
    );
  }

  const normalizedContent = normalizeLatexString(content);

  // First, try to split by standard math delimiters
  const parts = normalizedContent.split(DELIMITER_REGEX);

  if (parts.length > 1) {
    // Delimiters were found — render each part accordingly
    return (
      <span className={className}>
        {parts.map((part, index) => {
          if (!part) return null;

          // Display math: $$...$$ or \[...\]
          if (part.startsWith('$$') || part.startsWith('\\[')) {
            return <SafeMath key={index} math={part} displayMode={true} />;
          }

          // Inline math: $...$ or \(...\)
          if (part.startsWith('$') || part.startsWith('\\(')) {
            return <SafeMath key={index} math={part} displayMode={false} />;
          }

          // Plain text segment — still check for naked LaTeX within it
          if (containsLatex(part)) {
            return <NakedMathText key={index} text={part} />;
          }

          return <span key={index}>{part}</span>;
        })}
      </span>
    );
  }

  // No delimiters found — check if the entire text has naked LaTeX
  if (containsLatex(normalizedContent)) {
    return (
      <span className={className}>
        <NakedMathText text={normalizedContent} />
      </span>
    );
  }

  // Plain text, no math at all
  return <span className={className}>{normalizedContent}</span>;
});

// Finds individual LaTeX-like segments:
// 1. LaTeX commands with any number of braced/bracketed arguments
// 2. Superscripts/subscripts with braces
// 3. Simple superscripts/subscripts
// 4. word^word or word_word patterns
const SEGMENT_REGEX = /(\\[a-zA-Z]+(?:\{[^}]*\}|\[[^\]]*\])*(?:[\^_](?:\{[^}]*\}|[a-zA-Z0-9]))?|[\^_]\{[^}]*\}|(?:[a-zA-Z0-9]+[\^_]\{[^}]*\})|(?:[a-zA-Z0-9]+[\^_][a-zA-Z0-9]+))/g;

/**
 * Renders text that contains naked LaTeX (no delimiters).
 * Only the LaTeX fragments are rendered as math; surrounding text stays plain.
 */
function NakedMathText({ text }: { text: string }) {
  // split() with a group gives text and formulas in turn
  return (
    <span>
      {text.split(SEGMENT_REGEX).map((part, i) => {
        const html = i % 2 ? formula(part, false) : null;
        return html === null ? part : <span key={i} dangerouslySetInnerHTML={{ __html: html }} />;
      })}
    </span>
  );
}

export default MathRenderer;
