import { useRef, useState } from 'react';
import { Copy, ImagePlus, Loader2, PencilRuler, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { imagePrompt } from '@/lib/figures/imagePrompt';
import { storeQuestionPicture } from '@/lib/questionPicture';
import { cn } from '@/lib/utils';

interface Props {
  questionText: string;
  options: string[];
  /** What the AI says the picture has to show. */
  note?: string;
  busy: boolean;
  drawing: boolean;
  onDraw: () => void;
  onPicture: (url: string) => void;
  onNotNeeded: () => void;
}

/** A question whose diagram could not be drawn here: a prompt for an image maker, and the place for the picture it makes. */
export function PictureNeeded({ questionText, options, note, busy, drawing, onDraw, onPicture, onNotNeeded }: Props) {
  const [prompt, setPrompt] = useState<string | null>(null);
  const [storing, setStoring] = useState(false);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const take = async (file?: File | null) => {
    if (!file || storing) return;
    setStoring(true);
    try {
      onPicture(await storeQuestionPicture(file));
      toast.success('Picture added. Check its labels and values.');
    } catch (e) { toast.error((e as Error).message); } finally { setStoring(false); }
  };
  const picture = (list: DataTransfer | null) => [...(list?.files ?? [])].find((f) => f.type.startsWith('image/'));
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt!);
      toast.success('Prompt copied. Paste it into ChatGPT or Gemini.');
    } catch { toast.error('It could not be copied. Select the text and copy it yourself.'); }
  };

  return (
    <div
      role="group" aria-label="Picture for this question" tabIndex={0}
      className={cn('rounded border border-dashed p-4 outline-none focus-visible:ring-2 focus-visible:ring-ring', over ? 'border-primary bg-primary/5' : 'border-warning bg-warning/10')}
      onPaste={(e) => { const f = picture(e.clipboardData); if (f) { e.preventDefault(); void take(f); } }}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void take(picture(e.dataTransfer)); }}
    >
      <p className="flex items-center gap-2 font-medium"><ImagePlus className="h-4 w-4 shrink-0" />This question needs a picture</p>
      {note && <p className="mt-1 text-sm">{note}</p>}
      <p className="mt-1 text-sm text-muted-foreground">Copy the prompt into ChatGPT or Gemini, then add the picture it makes. You can also drag it here, or click here and paste it.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={() => setPrompt(imagePrompt(questionText, note, options))}><Copy className="mr-1.5 h-4 w-4" />Image prompt</Button>
        <Button type="button" size="sm" variant="outline" disabled={storing} onClick={() => picker.current?.click()}>{storing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Upload className="mr-1.5 h-4 w-4" />}Upload picture</Button>
        <Button type="button" size="sm" variant="outline" disabled={busy || drawing} onClick={onDraw}>{drawing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <PencilRuler className="mr-1.5 h-4 w-4" />}Try to draw it</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onNotNeeded}>No picture needed</Button>
      </div>
      <input ref={picker} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" aria-label="Picture file" onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ''; }} />
      <Dialog open={prompt !== null} onOpenChange={(on) => !on && setPrompt(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Prompt for the picture</DialogTitle>
            <DialogDescription>Paste it into ChatGPT, Gemini or Copilot and save the picture it makes. You can change the text first.</DialogDescription>
          </DialogHeader>
          <Textarea rows={12} value={prompt ?? ''} onChange={(e) => setPrompt(e.target.value)} aria-label="Image prompt" className="text-sm" />
          <p className="text-sm text-muted-foreground">Check the picture before you add it. Image makers often get labels and values wrong.</p>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => { setPrompt(null); picker.current?.click(); }}><Upload className="mr-2 h-4 w-4" />Upload picture</Button>
            <Button type="button" onClick={() => void copy()}><Copy className="mr-2 h-4 w-4" />Copy prompt</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
