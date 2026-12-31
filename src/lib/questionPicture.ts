import { supabase } from '@/integrations/supabase/client';
import { rememberLocalPreview } from '@/lib/storageUrl';

const LONGEST = 1400, MOST = 15 * 1024 * 1024;

/** Stores a picture for a question: on white, not larger than needed, so students load it fast. Returns its address. */
export async function storeQuestionPicture(file: Blob): Promise<string> {
  if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) throw new Error('Choose a picture (JPG, PNG or WebP)');
  if (file.size > MOST) throw new Error('This picture is larger than 15 MB. Save it smaller and try again.');
  const picture = await createImageBitmap(file).catch(() => { throw new Error('This picture could not be opened. Save it again as PNG or JPG.'); });
  const k = Math.min(1, LONGEST / Math.max(picture.width, picture.height)), canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(picture.width * k));
  canvas.height = Math.max(1, Math.round(picture.height * k));
  const pen = canvas.getContext('2d')!;
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.88));
  if (!blob) throw new Error('This picture could not be prepared. Try another one.');
  const path = `question-images/picture-${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from('question-uploads').upload(path, blob, { contentType: 'image/jpeg' });
  if (error) throw new Error(`The picture could not be saved: ${error.message}`);
  const url = supabase.storage.from('question-uploads').getPublicUrl(path).data.publicUrl;
  rememberLocalPreview(url, blob);
  return url;
}
