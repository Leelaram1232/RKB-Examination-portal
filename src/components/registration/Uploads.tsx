import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { StorageImage, rememberLocalPreview } from '@/lib/storageUrl';
import type { RegistrationForm } from './registration';

interface UploadProps {
  form: RegistrationForm;
  examId: string;
  kind: 'photo' | 'signature';
}

function Upload({ form, examId, kind }: UploadProps) {
  const name = `${kind}_url` as const;
  const url = form.watch(name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const upload = async (file?: File) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png'].includes(file.type)) return setError('Choose a JPG or PNG picture.');
    if (file.size > 2 * 1024 * 1024) return setError('This picture is larger than 2 MB. Choose a smaller one.');
    setBusy(true);
    setError('');
    const path = `${examId}/${kind}_${Date.now()}.${file.type === 'image/png' ? 'png' : 'jpg'}`;
    const { error: failed } = await supabase.storage.from('student-uploads').upload(path, file);
    setBusy(false);
    if (failed) return setError('The picture could not be uploaded. Check your internet and try again.');
    const { publicUrl } = supabase.storage.from('student-uploads').getPublicUrl(path).data;
    // The folder is private: this page shows the student's own file, admins see it through signed links.
    rememberLocalPreview(publicUrl, file);
    form.setValue(name, publicUrl);
  };

  return (
    <div className="flex flex-col gap-3 rounded-md border p-4">
      <h3 className="font-medium">{kind === 'photo' ? 'Your photo' : 'Your signature'}</h3>
      <div className="flex h-44 items-center justify-center rounded bg-muted">
        {url
          ? <StorageImage src={url} alt={kind === 'photo' ? 'Your photo' : 'Your signature'} className="max-h-44 max-w-full object-contain" />
          : <p className="px-6 text-center text-sm text-muted-foreground">{kind === 'photo' ? 'Passport size, face clearly visible.' : 'Sign on white paper and take a picture of it.'} JPG or PNG, up to 2 MB.</p>}
      </div>
      <Button asChild variant="outline">
        <label className="cursor-pointer focus-within:ring-2 focus-within:ring-ring">
          {busy ? 'Uploading...' : url ? 'Change picture' : 'Choose picture'}
          <input
            type="file"
            accept="image/jpeg,image/png"
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              void upload(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
      </Button>
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
    </div>
  );
}

interface Props {
  form: RegistrationForm;
  examId: string;
  photo: boolean;
  signature: boolean;
  onNext: () => void;
  onBack: () => void;
}

export function Uploads({ form, examId, photo, signature, onNext, onBack }: Props) {
  const ready = (!photo || form.watch('photo_url')) && (!signature || form.watch('signature_url'));
  return (
    <div className="space-y-8">
      <div className="grid gap-5 sm:grid-cols-2">
        {photo && <Upload form={form} examId={examId} kind="photo" />}
        {signature && <Upload form={form} examId={examId} kind="signature" />}
      </div>
      <div className="flex justify-between gap-3">
        <Button type="button" variant="outline" size="lg" onClick={onBack}>Back</Button>
        <Button type="button" size="lg" onClick={onNext} disabled={!ready}>Next</Button>
      </div>
    </div>
  );
}
