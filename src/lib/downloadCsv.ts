import { saveFile } from '@/lib/androidApp';
import { toCsv, type CsvColumn } from '@/lib/csv';

export function downloadCsv<T>(filename: string, rows: T[], columns: CsvColumn<T>[]) {
  const blob = new Blob(['﻿' + toCsv(rows, columns)], { type: 'text/csv;charset=utf-8' });
  void saveFile(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
}
