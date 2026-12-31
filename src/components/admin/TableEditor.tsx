import { useState, type ComponentProps } from 'react';
import { Minus, Plus, Table2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { joinParts, MAX_COLUMNS, MAX_ROWS, splitTables, type Table } from '../../../supabase/functions/_shared/tables';

/** Keeps what is typed, also a space at the end, which the saved table does not have. */
function Cell({ value, onText, ...more }: { value: string; onText: (text: string) => void } & Omit<ComponentProps<typeof Input>, 'value' | 'onChange'>) {
  const [typed, setTyped] = useState(value);
  return <Input {...more} value={typed.trim() === value ? typed : value} onChange={(e) => { setTyped(e.target.value); onText(e.target.value); }} />;
}

/** The tables of a question as boxes to type in, and a button for a new one. */
export function TableEditor({ text, onChange }: { text: string; onChange: (text: string) => void }) {
  const parts = splitTables(text), tables = parts.filter((p) => p.table).length;
  const put = (at: number, table: Table | null) => onChange(joinParts(parts.flatMap((p, i) => (i !== at ? [p] : table ? [{ table }] : []))));
  const add = () => onChange(joinParts([...parts.filter((p) => p.table || p.text?.trim()), { table: [['', '', ''], ['', '', ''], ['', '', '']] }]));
  let no = 0;
  return (
    <div className="mt-2 space-y-3">
      {parts.map((p, at) => {
        const t = p.table;
        if (!t) return null;
        const name = tables > 1 ? `Table ${++no}` : 'Table', wide = t[0].length;
        return (
          <fieldset key={at} className="min-w-0 rounded border p-3">
            <legend className="px-1 text-sm font-medium">{name}</legend>
            <div className="overflow-x-auto pb-1">
              <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${wide}, minmax(6.5rem, 1fr))` }}>
                {t.flatMap((row, r) => row.map((c, k) => (
                  <Cell
                    key={`${r}-${k}`} value={c} aria-label={`${name}, ${r ? `row ${r}` : 'heading'}, column ${k + 1}`} placeholder={r ? '' : 'Heading'}
                    className={r ? 'h-10' : 'h-10 bg-muted font-medium'}
                    onText={(text) => put(at, t.map((x, i) => (i === r ? x.map((y, j) => (j === k ? text : y)) : x)))}
                  />
                )))}
              </div>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" disabled={t.length >= MAX_ROWS} onClick={() => put(at, [...t, Array(wide).fill('')])}><Plus className="mr-1 h-4 w-4" />Row</Button>
              <Button type="button" size="sm" variant="outline" disabled={t.length <= 2} onClick={() => put(at, t.slice(0, -1))}><Minus className="mr-1 h-4 w-4" />Last row</Button>
              <Button type="button" size="sm" variant="outline" disabled={wide >= MAX_COLUMNS} onClick={() => put(at, t.map((r) => [...r, '']))}><Plus className="mr-1 h-4 w-4" />Column</Button>
              <Button type="button" size="sm" variant="outline" disabled={wide <= 2} onClick={() => put(at, t.map((r) => r.slice(0, -1)))}><Minus className="mr-1 h-4 w-4" />Last column</Button>
              <Button type="button" size="sm" variant="ghost" className="ml-auto text-destructive" onClick={() => put(at, null)}><Trash2 className="mr-1 h-4 w-4" />Remove table</Button>
            </div>
          </fieldset>
        );
      })}
      {!tables && <Button type="button" size="sm" variant="outline" onClick={add}><Table2 className="mr-2 h-4 w-4" />Add a table</Button>}
    </div>
  );
}
