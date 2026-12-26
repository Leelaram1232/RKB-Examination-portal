import { useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

interface Props { amount: number; fee: number; onChange: (fee: number) => void }

/** Paid exams: what students of the RKB app pay. */
export function AppStudentFee({ amount, fee, onChange }: Props) {
  const [mode, setMode] = useState<'free' | 'less' | 'same'>(fee <= 0 ? 'free' : amount > 0 && fee >= amount ? 'same' : 'less');
  // "Same" follows the exam fee when that is typed or changed later.
  useEffect(() => {
    if (mode === 'same' && fee !== amount) onChange(amount);
  }, [mode, fee, amount, onChange]);
  const pays = mode === 'free' ? 0 : mode === 'same' ? amount : Math.min(fee, amount);
  return (
    <div className="rounded-lg border p-4 space-y-3">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="app-fee-mode">Fee for RKB app students</Label>
          <Select value={mode} onValueChange={(m) => {
            setMode(m as typeof mode);
            onChange(m === 'free' ? 0 : m === 'same' ? amount : Math.round(amount / 2));
          }}>
            <SelectTrigger id="app-fee-mode"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="free">No fee</SelectItem>
              <SelectItem value="less">Discount: a lower fee</SelectItem>
              <SelectItem value="same">Same fee as everyone</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {mode === 'less' && (
          <div className="space-y-2">
            <Label htmlFor="app-fee">They pay (₹)</Label>
            <Input id="app-fee" type="number" min={1} max={amount} value={fee || ''} onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))} />
          </div>
        )}
      </div>
      <p className="text-sm text-muted-foreground" role="status">
        RKB app students pay {pays ? `₹${pays}` : 'nothing'}. Everyone else pays ₹{amount || 0}. On this website a student is recognised
        when the email and mobile number in the form are the same as in the RKB app.
      </p>
    </div>
  );
}
