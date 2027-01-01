import { FolderOpen } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { inAndroidApp } from '@/lib/androidApp';
import { canWatchFolder, type useScanFolder } from '@/lib/scanFolder';

const many = (n: number) => `${n} file${n === 1 ? '' : 's'}`;

/** New scans are taken from the folder of the scanner, without choosing files. */
export function ScanFolder({ folder: f, disabled }: { folder: ReturnType<typeof useScanFolder>; disabled: boolean }) {
  const tell = (p: Promise<void>) => void p.catch((e) => toast.error((e as Error).message));
  if (!canWatchFolder()) {
    return <p className="mt-4 border-t pt-4 text-sm text-muted-foreground">{inAndroidApp()
      ? 'From your printer app: scan, press Share, choose RKB Exams, then Filled OMR sheets.'
      : 'To take new scans from a folder without choosing files, open this page in Chrome or Edge on a computer, or in Chrome on an Android tablet.'}</p>;
  }
  if (f.state === 'on') {
    return (
      <div className="mt-4 border-t pt-4 text-sm">
        <p role="status" className="font-medium"><span aria-hidden="true" className="mr-2 inline-block h-2 w-2 rounded-full bg-success motion-safe:animate-pulse" />Waiting for new scans in the folder {f.name}</p>
        <p className="mt-1 text-muted-foreground">{f.waiting ? `${many(f.waiting)} found. Reading starts when the file is complete and no sheet is open.` : 'Press Scan on your printer and save the PDF in this folder. Keep this page open.'}</p>
        {f.failed.length > 0 && <p role="alert" className="mt-2">Not read to the end: {f.failed.map((x) => x.name).join(', ')}. <Button size="sm" variant="link" className="h-auto p-0" onClick={f.readFailed}>Try again</Button></p>}
        {f.old.length > 0 && <p className="mt-2 text-muted-foreground">{many(f.old.length)} {f.old.length === 1 ? 'was' : 'were'} there before: {f.old.slice(-3).map((x) => x.name).join(', ')}{f.old.length > 3 && ' and others'}. <Button size="sm" variant="link" className="h-auto p-0" onClick={f.readOld}>Read {f.old.length === 1 ? 'it' : 'them'} too</Button></p>}
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <Button size="sm" variant="outline" onClick={f.stop}>Stop waiting</Button>
          <Button size="sm" variant="ghost" onClick={() => tell(f.choose())}>Other folder</Button>
        </div>
      </div>
    );
  }
  return (
    <div className="mt-4 border-t pt-4 text-sm">
      {f.state === 'lost' && <p role="alert" className="mb-2 font-medium">The folder {f.name} cannot be read any more. Open it again or choose another one.</p>}
      <div className="flex flex-wrap justify-center gap-2">
        {f.name && <Button variant="outline" disabled={disabled} onClick={() => tell(f.again())}><FolderOpen className="mr-2 h-4 w-4" />Use the folder {f.name}</Button>}
        <Button variant={f.name ? 'ghost' : 'outline'} disabled={disabled} onClick={() => tell(f.choose())}>{!f.name && <FolderOpen className="mr-2 h-4 w-4" />}{f.name ? 'Other folder' : 'Take scans from a folder'}</Button>
      </div>
      <p className="mt-2 text-muted-foreground">Choose the folder where your scanner saves its files. New scans are then read by themselves.</p>
    </div>
  );
}
