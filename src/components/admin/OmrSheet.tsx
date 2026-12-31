import type { CSSProperties } from 'react';
import logo from '@/assets/logo.jpg';
import { CENTRE } from '@/lib/centre';
import { shortDate } from '@/lib/dates';
import { omrPlan, paperSections, SETS, type OmrRow, type SetLetter } from '@/lib/paper';
import type { Paper } from '@/lib/paperData';

/** Room for the circles on one page, in mm. */
const ROOM = 196, ROOM_WIDE = 138;

const Circle = ({ x, letter, full }: { x: number; letter: string; full?: boolean }) => (
  <g>
    <circle cx={x} cy="2.5" r="2.05" fill={full ? '#1b1b19' : 'none'} stroke="#1b1b19" strokeWidth=".22" />
    {!full && <text x={x} y="3.35" textAnchor="middle" fontSize="2.4" fontFamily="Arial, sans-serif" fill="#5d5b54">{letter}</text>}
  </g>
);

function Row({ row, answers }: { row: OmrRow; answers: boolean }) {
  if (row.title) return <div className="omr-title">{row.title}</div>;
  const answer = answers ? row.answer : null;
  return (
    <div className="omr-row" data-no={row.no}>
      <span>{row.no}</span>
      {row.numerical
        ? <b className="omr-write">{answer?.replace(/\$/g, '')}</b>
        : <svg viewBox="0 0 25 5" aria-hidden="true">{SETS.map((s, i) => <Circle key={s} x={2.6 + i * 6.3} letter={s} full={!!answer?.toUpperCase().includes(s)} />)}</svg>}
    </div>
  );
}

/**
 * The OMR sheets of an exam as pages. With `answers` the right circles are full: the teacher's copy to check with.
 * `questions` are those of the set in the order they are printed.
 */
export function omrPages({ exam, questions }: Paper, sets: SetLetter[], answers: false | SetLetter | 'one', wide: boolean) {
  const plan = omrPlan(paperSections(questions), wide ? ROOM_WIDE : ROOM, wide ? 7 : 5);
  return plan.pages.map((columns, page) => (
    <div className={wide ? 'omr omr--wide' : 'omr'} key={page}>
      {['tl', 'tr', 'bl', 'br'].map((c) => <i key={c} className={`omr-corner omr-corner--${c}`} />)}
      <div className="omr-head">
        <img src={logo} alt="" />
        <div><b>{CENTRE.name}</b><span>{exam.exam_name}</span><small>{exam.exam_code}, {shortDate(exam.exam_date)}</small></div>
        <strong>{answers ? <>OMR KEY{answers !== 'one' && <><br />SET {answers}</>}</> : <>OMR ANSWER SHEET{plan.pages.length > 1 && <><br />{page + 1} of {plan.pages.length}</>}</>}</strong>
      </div>
      <div className="omr-who">
        <div><small>Name of the student</small></div>
        <div><small>Hall ticket number</small></div>
        {sets.length > 0 && <div><small>Question paper set</small><svg viewBox="0 0 25 5" aria-hidden="true">{sets.map((s, i) => <Circle key={s} x={2.6 + i * 6.3} letter={s} full={answers === s} />)}</svg></div>}
        <div><small>Student's signature</small></div>
        <div><small>Invigilator's signature</small></div>
      </div>
      <p className="omr-how">
        {answers ? 'Lay this beside a filled sheet of the same set to check it.' : `Use a blue or black ball pen. Fill the whole circle of your answer${questions.some((q) => q.question_type === 'NUMERICAL') ? ' and write number answers in the boxes' : ''}. Do not put marks anywhere else.${sets.length ? ' Fill the circle of your set first.' : ''}`}
      </p>
      <div className="omr-grid" style={{ gridTemplateColumns: `repeat(${plan.columns}, 1fr)`, '--row': `${plan.row}mm` } as CSSProperties}>
        {columns.map((c, i) => <div key={i}>{c.map((r) => <Row key={r.no ?? r.title} row={r} answers={!!answers} />)}</div>)}
      </div>
    </div>
  ));
}
