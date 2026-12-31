import { useState } from 'react';
import { ZoomIn } from 'lucide-react';
import { ZoomBox } from '@/components/ZoomBox';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

interface QuestionImageProps {
  imageUrl: string;
  altText?: string;
  className?: string;
  /** The picture of an option: smaller, and a tap on it chooses the option. */
  compact?: boolean;
}

export function QuestionImage({ imageUrl, altText = 'Question diagram', className = '', compact = false }: QuestionImageProps) {
  const [open, setOpen] = useState(false);
  const [broken, setBroken] = useState(false);
  if (broken) return null;

  return (
    <>
      <div className={cn('relative overflow-hidden rounded-lg border bg-muted/30', className)}>
        <img
          src={imageUrl}
          alt={altText}
          className={cn('mx-auto h-auto max-w-full object-contain', compact ? 'max-h-32 md:max-h-40' : 'max-h-64 cursor-zoom-in md:max-h-80')}
          onClick={compact ? undefined : () => setOpen(true)}
          onError={() => setBroken(true)}
          loading="lazy"
        />
        <Button
          type="button"
          variant="secondary"
          size={compact ? 'icon' : 'sm'}
          aria-label="Enlarge the picture"
          className={cn('absolute bottom-1 right-1 opacity-85 hover:opacity-100', compact && 'h-8 w-8')}
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(true); }}
        >
          <ZoomIn className={cn('h-4 w-4', !compact && 'mr-1')} />{!compact && 'Enlarge'}
        </Button>
      </div>
      {/* A tap beside the picture closes it. It must not reach the option underneath, or it would be chosen. */}
      <span className="contents" onClick={(e) => e.stopPropagation()}>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-5xl">
          <DialogTitle>{compact ? 'Picture of the option' : 'Picture of the question'}</DialogTitle>
          <DialogDescription className="sr-only">Zoom with the buttons, the mouse wheel or two fingers.</DialogDescription>
          <ZoomBox><img src={imageUrl} alt={altText} draggable={false} className="h-full w-full object-contain p-3" /></ZoomBox>
        </DialogContent>
      </Dialog>
      </span>
    </>
  );
}

export default QuestionImage;
