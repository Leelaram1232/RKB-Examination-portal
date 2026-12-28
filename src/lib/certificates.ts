import { saveFile } from '@/lib/androidApp';
import jsPDF from 'jspdf';
import { CENTRE } from './centre';
import { longDate } from './dates';
import { GOLD, INK, logoData } from './resultPdfs';

export interface CertificateStudent {
  student_name: string;
  registration_number: string;
  obtained_marks: number;
  rank: number | null;
  is_pass: boolean;
}

export interface CertificateExam {
  exam_name: string;
  exam_code: string;
  exam_date: string;
  total_marks: number;
}

const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};

/**
 * One landscape A4 page per student, in a single PDF.
 * kind 'merit': mentions the rank (use for toppers); 'participation': marks only.
 */
export async function generateCertificates(
  students: CertificateStudent[],
  exam: CertificateExam,
  opts: { kind: 'merit' | 'participation'; signatory?: string; organisation?: string } = { kind: 'merit' },
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const logo = await logoData();
  const org = opts.organisation || CENTRE.name;
  const signatory = opts.signatory || 'Exam Coordinator';
  const dateText = longDate(exam.exam_date);

  students.forEach((s, i) => {
    if (i > 0) doc.addPage();
    // Borders
    doc.setDrawColor(...INK);
    doc.setLineWidth(2.5);
    doc.rect(8, 8, W - 16, H - 16);
    doc.setDrawColor(...GOLD);
    doc.setLineWidth(0.8);
    doc.rect(13, 13, W - 26, H - 26);

    if (logo) doc.addImage(logo, 'JPEG', W / 2 - 12, 20, 24, 24);
    doc.setTextColor(...INK);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(org.toUpperCase(), W / 2, 52, { align: 'center' });

    doc.setFont('times', 'bold');
    doc.setFontSize(34);
    doc.text(opts.kind === 'merit' ? 'Certificate of Merit' : 'Certificate of Participation', W / 2, 72, { align: 'center' });

    doc.setFont('times', 'italic');
    doc.setFontSize(15);
    doc.setTextColor(60, 60, 60);
    doc.text('This is to certify that', W / 2, 88, { align: 'center' });

    doc.setFont('times', 'bold');
    doc.setFontSize(28);
    doc.setTextColor(20, 20, 20);
    doc.text(s.student_name.toUpperCase(), W / 2, 103, { align: 'center' });
    doc.setDrawColor(...GOLD);
    doc.setLineWidth(0.5);
    doc.line(W / 2 - 70, 106, W / 2 + 70, 106);

    doc.setFont('times', 'normal');
    doc.setFontSize(14);
    doc.setTextColor(60, 60, 60);
    doc.text(`Registration No. ${s.registration_number}`, W / 2, 115, { align: 'center' });

    const line =
      opts.kind === 'merit' && s.rank
        ? `has secured ${ordinal(s.rank)} rank, scoring ${s.obtained_marks} out of ${exam.total_marks} marks,`
        : `has participated and scored ${s.obtained_marks} out of ${exam.total_marks} marks`;
    doc.text(line, W / 2, 128, { align: 'center' });
    doc.text(`in ${exam.exam_name} (${exam.exam_code}) held on ${dateText}.`, W / 2, 137, { align: 'center' });

    // Footer: date + signature line
    doc.setFontSize(11);
    doc.text(`Issued: ${new Date().toLocaleDateString('en-IN')}`, 30, H - 30);
    doc.line(W - 95, H - 34, W - 30, H - 34);
    doc.text(signatory, W - 62.5, H - 28, { align: 'center' });
  });

  await saveFile(doc.output('blob'), `${exam.exam_code || 'exam'}-${opts.kind}-certificates.pdf`);
}
