import { type ReactNode } from 'react';
import type { Table } from '../../../supabase/functions/_shared/tables';

/** A table inside a question. A wide one is moved sideways on a phone; on paper it is made smaller. */
export const QuestionTable = ({ table, say }: { table: Table; say: (text: string) => ReactNode }) => (
  <div className="q-table" role="region" aria-label="Table" tabIndex={0}>
    <table>
      <thead><tr>{table[0].map((c, i) => <th key={i} scope="col">{say(c)}</th>)}</tr></thead>
      <tbody>{table.slice(1).map((row, i) => <tr key={i}>{row.map((c, k) => <td key={k}>{say(c)}</td>)}</tr>)}</tbody>
    </table>
  </div>
);
