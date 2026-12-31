import { useEffect } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { ZoomBox } from '@/components/ZoomBox';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

export interface Photo { key: string; url: string; title: string; note?: string }

/** The photos of a student, one at a time and large, to zoom into. */
export function PhotoViewer({ name, photos, at, onChange, onClose }: { name: string; photos: Photo[]; at: string; onChange: (key: string) => void; onClose: () => void }) {
  const place = Math.max(0, photos.findIndex((p) => p.key === at)), photo = photos[place], many = photos.length > 1;
  const step = (by: number) => onChange(photos[(place + by + photos.length) % photos.length].key);
  useEffect(() => {
    if (!many) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  if (!photo) return null;
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-5xl">
        <DialogTitle className="pr-8">{name}</DialogTitle>
        <DialogDescription>{photo.title}{photo.note && `, ${photo.note}`}{many && ` (${place + 1} of ${photos.length})`}</DialogDescription>
        <ZoomBox
          key={photo.key} className="bg-black"
          extra={many && (
            <span className="ml-3 flex gap-2">
              <Button variant="outline" size="icon" aria-label="Photo before" onClick={() => step(-1)}><ChevronLeft className="h-4 w-4" /></Button>
              <Button variant="outline" size="icon" aria-label="Next photo" onClick={() => step(1)}><ChevronRight className="h-4 w-4" /></Button>
            </span>
          )}
        >
          <img src={photo.url} alt={`${photo.title} of ${name}`} draggable={false} className="h-full w-full object-contain" />
        </ZoomBox>
      </DialogContent>
    </Dialog>
  );
}
