import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ClipboardCheck, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { shortDate } from '@/lib/dates';
import { examsWithSheets, passScan } from '@/lib/omrData';

/** A file another app shared with the Android app: questions to read, or filled OMR sheets of an exam. */
export function SharedFile({ file, onQuestions, onClose }: { file: File; onQuestions: () => void; onClose: () => void }) {
  const [exams, setExams] = useState<{ id: string; exam_name: string; exam_date: string }[] | null>(null), [asking, setAsking] = useState(false), [failed, setFailed] = useState(false);
  const navigate = useNavigate();
  useEffect(() => {
    if (!asking || exams) return;
    let here = true;
    examsWithSheets().then((l) => here && setExams(l), () => here && setFailed(true));
    return () => { here = false; };
  }, [asking, exams]);
  return (
    <Dialog open onOpenChange={(on) => !on && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{asking ? 'Which exam are the sheets from?' : 'What is in this file?'}</DialogTitle>
          <DialogDescription className="break-words">{file.name}</DialogDescription>
        </DialogHeader>
        {!asking ? (
          <div className="grid gap-2">
            <Button className="h-12 justify-start" onClick={() => setAsking(true)}><ClipboardCheck className="mr-3 h-5 w-5" />Filled OMR sheets</Button>
            <Button className="h-12 justify-start" variant="outline" onClick={onQuestions}><FileText className="mr-3 h-5 w-5" />Questions to read</Button>
          </div>
        ) : failed ? <p role="alert" className="text-sm">The exams could not be loaded. Check your internet and share the file again.</p>
          : !exams ? <p role="status" className="text-sm text-muted-foreground">Loading the exams</p>
          : !exams.length ? <p className="text-sm">No OMR sheets were printed from the portal yet, so there is nothing to check them against.</p> : (
            <ul className="max-h-[50dvh] divide-y overflow-y-auto rounded border">
              {exams.map((e) => (
                <li key={e.id}>
                  <button type="button" className="min-h-12 w-full px-3 py-2 text-left text-sm hover:bg-muted" onClick={() => { passScan(e.id, file); navigate(`/admin/results/${e.id}/scan`); }}>
                    <span className="block break-words font-medium">{e.exam_name}</span><span className="text-muted-foreground">{shortDate(e.exam_date)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
      </DialogContent>
    </Dialog>
  );
}
