import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { sendMessage } from '@/lib/liveExam';

const READY: [string, string][] = [
  ['Look at the screen', 'Please keep your face towards the screen. Looking away is counted as a warning.'],
  ['Eyes down for long', 'You have been looking down for a long time. Notes and books are not allowed. Please look at the screen.'],
  ['Face not visible', 'Your face is not clearly visible. Please sit in front of the camera with light on your face.'],
  ['Another person', 'Another person is visible on your camera. Only you may be in the room during the exam.'],
  ['Phone or other device', 'A phone or another device is visible. Please remove it from your desk now.'],
  ['Talking', 'We can hear talking. Please stay silent until the exam is over.'],
  ['Last warning', 'This is your last warning. If it happens again, your exam will be stopped.'],
];

/** A popup on the students' screens. They have to press "I have read it". */
export function MessageStudents({ to, onClose, onSent }: { to: { id: string; name: string }[]; onClose: () => void; onSent?: () => void }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const send = async () => {
    setSending(true);
    try {
      const n = await sendMessage(to.map((s) => s.id), text.trim());
      if (n) toast.success(`Sent to ${n} student${n === 1 ? '' : 's'}`);
      else toast.error('Not sent: the exam is already over for them');
      onSent?.();
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
      setSending(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Message to {to.length === 1 ? to[0].name : `${to.length} students`}</DialogTitle>
          <DialogDescription>It pops up on the exam page at once, and you see when it is read.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          {READY.map(([title, body]) => <Button key={title} size="sm" variant={text === body ? 'default' : 'outline'} onClick={() => setText(body)}>{title}</Button>)}
        </div>
        <div>
          <Label htmlFor="message">Message</Label>
          <Textarea id="message" className="mt-1 min-h-[7rem]" maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Choose one above or write your own" />
        </div>
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button variant="outline" onClick={onClose}>Close</Button>
          <Button disabled={!text.trim() || sending} onClick={send}>{sending ? 'Sending' : 'Send'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
