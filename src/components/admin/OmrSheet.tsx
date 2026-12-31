import qrcode from 'qrcode-generator';
import logo from '@/assets/logo.jpg';
import { CENTRE } from '@/lib/centre';
import { shortDate } from '@/lib/dates';
import { keyCircles, numberCircles, omrCircles, omrSvg, qrText, sheetNumber, type OmrPrint } from '@/lib/omr';
import type { SheetStudent } from '@/lib/omrData';
import { paperSections, paperSet, printedAnswer, type SetLetter } from '@/lib/paper';
import type { Paper } from '@/lib/paperData';

/** Null: a spare sheet, on which the student writes. */
export type SheetFor = Pick<SheetStudent, 'name' | 'number'> | null;

/** The dark squares of the QR code as one line. */
function qrPath(text: string) {
  const qr = qrcode(0, 'M');
  qr.addData(text, 'Alphanumeric');
  qr.make();
  const size = qr.getModuleCount();
  let d = '';
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return { size, d };
}

interface Props { paper: Paper; print: OmrPrint; mix: boolean; page: number; who: SheetFor; /** The teacher's key of this set, with the right circles full. */ answers: false | SetLetter | 'one' }

// The same picture for all students, so it is drawn once.
const drawn = new WeakMap<OmrPrint, Map<string, string>>();
function lines({ paper, print, mix, page, answers }: Props) {
  const made = drawn.get(print) ?? new Map<string, string>(), key = `${page}.${answers}`;
  drawn.set(print, made);
  if (!made.has(key)) {
    const set = answers && answers !== 'one' ? answers : null;
    const questions = answers ? paperSet(paper.questions, set, mix, paper.exam.id) : [];
    const numbers = new Map(paperSections(questions).flatMap((s) => s.questions).filter((q) => q.question_type === 'NUMERICAL').map((q) => [q.no, printedAnswer(q)?.replace(/\$/g, '') ?? 'not saved']));
    made.set(key, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(omrSvg(print.layout, page, answers ? keyCircles(print.layout, questions, set) : undefined, numbers))}`);
  }
  return made.get(key)!;
}

export function OmrSheet(props: Props) {
  const { paper: { exam }, print, page, who, answers } = props, number = who && sheetNumber(who.number), text = qrText(print.code, page, number), many = print.layout.pages.length;
  const qr = answers ? null : qrPath(text), full = new Set(number ? numberCircles('n', number) : []);
  return (
    <div className="omr" data-qr={answers ? undefined : text}>
      <img className="omr-lines" src={lines(props)} alt="" />
      <img className="omr-logo" src={logo} alt="" />
      <div className="omr-exam"><b>{CENTRE.name}</b><span>{exam.exam_name}</span><small>{exam.exam_code}, {shortDate(exam.exam_date)}</small></div>
      <div className="omr-kind">
        {answers ? <>OMR KEY{answers !== 'one' && `, SET ${answers}`}</> : 'OMR ANSWER SHEET'}{many > 1 && <small>Page {page + 1} of {many}</small>}
        <small>Print <b>{print.code}</b></small>
      </div>
      {qr && <svg className="omr-qr" viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges" role="img" aria-label={`QR code ${text}`}><path d={qr.d} fill="#000" /></svg>}
      {qr && <span className="omr-code">{text}</span>}
      {who && <span className="omr-name">{who.name}</span>}
      {who && <span className="omr-number">{who.number}</span>}
      {full.size > 0 && (
        <svg className="omr-filled" viewBox="0 0 210 297" aria-hidden="true">
          {omrCircles(print.layout, page).filter((c) => full.has(c.id)).map((c) => <circle key={c.id} cx={c.x} cy={c.y} r={c.r} fill="#1b1b19" />)}
          {[...number!].map((d, i) => <text key={i} x="120.5" y={print.layout.number.y + i * print.layout.number.dy + 1.3} fontSize="3.6" textAnchor="middle" fontFamily="Arial, sans-serif" fontWeight="bold">{d}</text>)}
        </svg>
      )}
    </div>
  );
}
