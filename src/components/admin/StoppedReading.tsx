import { Undo2, X } from 'lucide-react';
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { pageList } from '@/lib/pdfOcr';

interface StoppedProps {
  count: number;
  notRead: number[];
  onKeep: () => void;
  onDiscard: () => void;
  onContinue: () => void;
}

/** Asked when the reading of a paper is cancelled: what to do with the questions read so far. */
export function StoppedReading({ count, notRead, onKeep, onDiscard, onContinue }: StoppedProps) {
  const them = count === 1 ? 'it' : 'them';
  return (
    <AlertDialog open>
      <AlertDialogContent onEscapeKeyDown={(e) => e.preventDefault()}>
        <AlertDialogHeader>
          <AlertDialogTitle>Reading stopped. Save the {count === 1 ? 'question' : `${count} questions`} already read?</AlertDialogTitle>
          <AlertDialogDescription>
            Page {pageList(notRead)} {notRead.length === 1 ? 'was' : 'were'} not read. If the answer key is there, answers will be missing.
            Saved questions go to the review list, where you check {them} before adding {them} to the exam.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2 sm:space-x-0">
          <Button variant="ghost" className="sm:mr-auto" onClick={onContinue}>Continue reading</Button>
          <Button variant="outline" onClick={onDiscard}>Don't save</Button>
          <Button onClick={onKeep}>Save {count}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export interface Undo { text: string; run: () => void }

/** Says what just happened and offers to take it back. Stays until it is used or closed. */
export function UndoBar({ undo, disabled, onClose }: { undo: Undo; disabled?: boolean; onClose: () => void }) {
  return (
    <div role="status" className="flex items-center gap-2 rounded border bg-muted px-3 py-2 text-sm">
      <span className="min-w-0 flex-1">{undo.text}</span>
      <Button variant="outline" size="sm" disabled={disabled} onClick={undo.run}><Undo2 className="mr-1 h-4 w-4" />Undo</Button>
      <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Close" onClick={onClose}><X className="h-4 w-4" /></Button>
    </div>
  );
}
