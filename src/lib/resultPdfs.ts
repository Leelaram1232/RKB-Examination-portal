import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import logoUrl from '@/assets/logo.jpg';
import { CENTRE } from './centre';
import { dateTime, longDate } from './dates';

type Colour = [number, number, number];
export const INK: Colour = [43, 43, 38];
export const GREY: Colour = [115, 113, 105];
export const GOLD: Colour = [214, 158, 24];
const LINE: Colour = [222, 220, 213];
const GREEN: Colour = [30, 110, 66];
const RED: Colour = [185, 40, 40];

interface Exam {
  exam_name: string;
  exam_code: string;
  exam_date: string;
  total_marks: number;
  passing_marks: number | null;
}

interface Result {
  student_name: string;
  registration_number: string;
  obtained_marks: number;
  correct_count: number;
  wrong_count: number;
  unanswered_count: number;
  is_pass: boolean;
  rank: number | null;
  percentile: number | null;
  section_wise_scores: Record<string, { correct: number; wrong: number; unanswered: number; marks: number; total_marks: number }> | null;
}

const number = (value: number) => String(Math.round(Number(value) * 100) / 100);

export async function logoData(): Promise<string | null> {
  try {
    const blob = await (await fetch(logoUrl)).blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/** Logo, centre and a gold line on top. Returns where the content starts. */
async function heading(doc: jsPDF, title: string, exam: Exam) {
  const width = doc.internal.pageSize.getWidth(), logo = await logoData();
  if (logo) doc.addImage(logo, 'JPEG', 14, 11, 16, 16);
  doc.setFont('helvetica', 'bold').setFontSize(12).setTextColor(...INK).text(CENTRE.name, 34, 18);
  doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(...GREY).text(title, 34, 24);
  doc.setDrawColor(...GOLD).setLineWidth(0.7).line(14, 31, width - 14, 31);
  doc.setFont('helvetica', 'bold').setFontSize(16).setTextColor(...INK).text(exam.exam_name, 14, 42);
  doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(...GREY).text(`${longDate(exam.exam_date)}   ${exam.exam_code}`, 14, 48);
  return 56;
}

function pageNumbers(doc: jsPDF) {
  const pages = doc.getNumberOfPages(), width = doc.internal.pageSize.getWidth(), height = doc.internal.pageSize.getHeight();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...GREY);
    doc.text(`Made on ${dateTime(new Date())}`, 14, height - 8);
    doc.text(`Page ${page} of ${pages}`, width - 14, height - 8, { align: 'right' });
  }
}

const TABLE = {
  theme: 'plain' as const,
  margin: { left: 14, right: 14, bottom: 16 },
  styles: { fontSize: 9, cellPadding: { vertical: 2, horizontal: 2 }, textColor: INK, lineColor: LINE, lineWidth: { bottom: 0.2 } },
  headStyles: { textColor: GREY, fontStyle: 'normal' as const },
};

/** All students of an exam with rank, subject marks and total. */
export async function rankListPdf(exam: Exam, results: Result[], sections: string[]) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const top = await heading(doc, 'Rank list', exam);
  const passed = results.filter((r) => r.is_pass).length;
  const average = results.reduce((sum, r) => sum + Number(r.obtained_marks), 0) / (results.length || 1);
  doc.setFontSize(10).setTextColor(...INK).text(
    `${results.length} students   ${passed} passed   Average ${number(average)} of ${number(exam.total_marks)}${exam.passing_marks != null ? `   Marks to pass ${number(exam.passing_marks)}` : ''}`,
    14, top + 1,
  );

  const last = sections.length + 6;
  const right = Object.fromEntries(Array.from({ length: last - 3 }, (_, i) => [i + 3, { halign: 'right' as const }]));
  autoTable(doc, {
    ...TABLE,
    startY: top + 6,
    head: [['Rank', 'Reg. number', 'Name', ...sections, 'Total', 'Correct', 'Wrong', 'Result']],
    body: results.map((r) => [
      r.rank ?? '-', r.registration_number, r.student_name,
      ...sections.map((name) => { const s = r.section_wise_scores?.[name]; return s ? number(s.marks) : '-'; }),
      number(r.obtained_marks), r.correct_count, r.wrong_count, r.is_pass ? 'Passed' : 'Not passed',
    ]),
    columnStyles: right,
    didParseCell: ({ section, column, cell, row }) => {
      if (section === 'head' && column.index >= 3 && column.index < last) cell.styles.halign = 'right';
      if (section === 'body' && column.index === last) cell.styles.textColor = results[row.index].is_pass ? GREEN : RED;
      if (section === 'body' && [0, sections.length + 3].includes(column.index)) cell.styles.fontStyle = 'bold';
    },
  });
  pageNumbers(doc);
  return doc;
}

/** One student's scorecard, the file attached to the result email. */
export async function scorecardPdf(exam: Exam, r: Result) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const top = await heading(doc, 'Scorecard', exam);
  doc.setFont('helvetica', 'bold').setFontSize(11).setTextColor(...(r.is_pass ? GREEN : RED));
  doc.text(r.is_pass ? 'Passed' : 'Not passed', 196, 42, { align: 'right' });

  const figures = [
    ['Marks', `${number(r.obtained_marks)} / ${number(exam.total_marks)}`],
    ...(r.rank ? [['Rank', String(r.rank)]] : []),
    ...(r.percentile != null ? [['Percentile', number(r.percentile)]] : []),
  ];
  figures.forEach(([label, value], i) => {
    const x = 14 + i * 50;
    doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...GREY).text(label, x, top + 4);
    doc.setFont('helvetica', 'bold').setFontSize(18).setTextColor(...INK).text(value, x, top + 12);
  });

  autoTable(doc, {
    ...TABLE,
    startY: top + 20,
    body: [
      ['Name', r.student_name],
      ['Registration number', r.registration_number],
      ...(exam.passing_marks != null ? [['Marks needed to pass', number(exam.passing_marks)]] : []),
      ['Answers', `${r.correct_count} correct, ${r.wrong_count} wrong, ${r.unanswered_count} not answered`],
    ],
    columnStyles: { 0: { textColor: GREY, cellWidth: 55 }, 1: { fontStyle: 'bold' } },
  });
  const sections = Object.entries(r.section_wise_scores || {});
  if (sections.length) {
    autoTable(doc, {
      ...TABLE,
      startY: (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10,
      head: [['Subject', 'Correct', 'Wrong', 'Not answered', 'Marks']],
      body: sections.map(([name, s]) => [name, s.correct, s.wrong, s.unanswered, s.total_marks ? `${number(s.marks)} / ${number(s.total_marks)}` : number(s.marks)]),
      columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right', fontStyle: 'bold' } },
      didParseCell: ({ section, column, cell }) => {
        if (section === 'head' && column.index > 0) cell.styles.halign = 'right';
      },
    });
  }
  doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...GREY);
  doc.text(`Made by computer, so it has no signature. Questions? Call ${CENTRE.phone} or write to ${CENTRE.email}.`, 14, 281);
  pageNumbers(doc);
  return doc;
}
