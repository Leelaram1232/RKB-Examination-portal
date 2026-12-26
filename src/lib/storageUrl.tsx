import { useEffect, useState, type ImgHTMLAttributes } from 'react';
import { supabase } from '@/integrations/supabase/client';

/**
 * Private-bucket image support.
 *
 * student-uploads (photos/signatures) and question-uploads (question papers) are private.
 * The database still stores their old-style public URLs; this helper turns those into
 * short-lived signed URLs for admins (allowed by storage RLS). Anonymous pages get
 * signed URLs from edge functions instead (e.g. result-login), which pass through unchanged.
 */

const PRIVATE_BUCKETS = new Set(['student-uploads', 'question-uploads']);
const SIGN_SECONDS = 60 * 60;
const signedCache = new Map<string, { url: string; expires: number }>();
const localPreviews = new Map<string, string>();

export function parseStorageUrl(url: string): { bucket: string; path: string } | null {
  const m = url.split('?')[0].match(/\/storage\/v1\/object\/(public|authenticated)\/([^/]+)\/(.+)$/);
  return m ? { bucket: m[2], path: decodeURIComponent(m[3]) } : null;
}

/** Show a just-uploaded file from the user's device (anonymous users cannot sign private URLs). */
export function rememberLocalPreview(storedUrl: string, file: Blob) {
  localPreviews.set(storedUrl, URL.createObjectURL(file));
}

export async function resolveStorageUrl(url: string | null | undefined): Promise<string | null> {
  if (!url) return null;
  const local = localPreviews.get(url);
  if (local) return local;
  const parsed = parseStorageUrl(url);
  if (!parsed || !PRIVATE_BUCKETS.has(parsed.bucket)) return url;

  const hit = signedCache.get(url);
  if (hit && hit.expires > Date.now()) return hit.url;

  const { data, error } = await supabase.storage.from(parsed.bucket).createSignedUrl(parsed.path, SIGN_SECONDS);
  if (error || !data?.signedUrl) return url; // not allowed / missing: fall back (browser shows error state)
  signedCache.set(url, { url: data.signedUrl, expires: Date.now() + (SIGN_SECONDS - 300) * 1000 });
  return data.signedUrl;
}

export function useStorageUrl(url: string | null | undefined) {
  const [resolved, setResolved] = useState<string | null>(() => {
    if (!url) return null;
    if (localPreviews.has(url)) return localPreviews.get(url)!;
    const p = parseStorageUrl(url);
    return p && PRIVATE_BUCKETS.has(p.bucket) ? null : url;
  });
  useEffect(() => {
    let alive = true;
    resolveStorageUrl(url).then((u) => alive && setResolved(u));
    return () => {
      alive = false;
    };
  }, [url]);
  return resolved;
}

/** Drop-in replacement for <img> that works with private storage buckets. */
export function StorageImage({ src, ...rest }: ImgHTMLAttributes<HTMLImageElement>) {
  const resolved = useStorageUrl(typeof src === 'string' ? src : null);
  if (!resolved) return null;
  return <img {...rest} src={resolved} />;
}
