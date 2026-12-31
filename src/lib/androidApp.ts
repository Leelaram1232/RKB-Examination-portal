import { toast } from 'sonner';

/**
 * The admin's Android app (folder android/) shows these pages from the vercel.app address. Saving, sharing and printing
 * do not work by themselves inside an app, so they go through PortalAppPlugin.java there.
 */
interface Native { nativePromise?: (plugin: string, method: string, options?: object) => Promise<Record<string, string | undefined>>; getPlatform?: () => string }
declare global {
  interface Window { Capacitor?: Native; rkbBack?: () => string; rkbOpen?: (page: string) => void }
}

export const APP_PACKAGE = 'online.rkbexamination.admin';
export const inAndroidApp = () => !!window.Capacitor?.nativePromise && window.Capacitor.getPlatform?.() === 'android';
const callApp = (method: string, options: object = {}) => window.Capacitor!.nativePromise!('PortalApp', method, options);

const base64Of = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});
const say = (e: unknown) => void toast.error((e as Error)?.message || 'That did not work. Please try again.');

export interface StoredFile { place: string; open: () => void; share: () => void }

/** Downloads a file. In the app it goes to Downloads/RKB Exams, and the answer tells how to open or share it. */
export async function storeFile(blob: Blob, name: string): Promise<StoredFile | null> {
  if (!inAndroidApp()) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return null;
  }
  const file = { name, type: blob.type.split(';')[0] || 'application/octet-stream', data: await base64Of(blob) };
  const saved = await callApp('save', file);
  if (!saved?.uri) return null; // an older phone: the share screen is open
  return {
    place: `${saved.folder}/${name}`,
    open: () => void callApp('open', { uri: saved.uri, type: file.type }).catch(say),
    share: () => void callApp('share', file).catch(say),
  };
}

/** Downloads a file and says so in a message. */
export async function saveFile(blob: Blob, name: string) {
  try {
    const stored = await storeFile(blob, name);
    if (!stored) return;
    toast.success('Saved', {
      description: stored.place,
      duration: 12000,
      action: { label: 'Share', onClick: stored.share },
      cancel: { label: 'Open', onClick: stored.open },
    });
  } catch (e) { say(e); }
}

/** Sends a link with WhatsApp or another app. Where that is not possible, the link is copied. */
export async function shareLink(title: string, text: string, url: string) {
  try {
    if (inAndroidApp()) return void await callApp('share', { title, text: `${text}\n${url}` });
    if (navigator.share && window.matchMedia('(pointer: coarse)').matches) return await navigator.share({ title, text, url });
    await navigator.clipboard.writeText(url);
    toast.success('Link copied');
  } catch (e) {
    if ((e as Error)?.name !== 'AbortError') say(e); // closed without sending
  }
}

export function printPage(name: string) {
  if (inAndroidApp()) callApp('print', { name }).catch(say);
  else window.print();
}

/** The file another app shared with this one, once. */
export async function takeSharedFile(): Promise<File | null> {
  if (!inAndroidApp()) return null;
  const f = await callApp('takeShared');
  if (!f?.data) return null;
  return new File([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], f.name || 'Shared file', { type: f.type || '' });
}

/** In a browser on an Android phone: opens this page in the app, or stays here when the app is not installed. */
export const appLink = (page: string) =>
  `intent://open${page}#Intent;scheme=rkbexams;package=${APP_PACKAGE};S.browser_fallback_url=${encodeURIComponent(window.location.origin + page)};end`;
export const inAndroidBrowser = () => /Android/.test(navigator.userAgent) && !inAndroidApp();

/**
 * The app keeps the pages clear of the camera notch, the clock and the navigation buttons, and those bars are dark.
 * So their icons must be white ("DARK" means a dark bar). Android sets them by the phone's own light or dark mode when the
 * phone is turned or its settings change, so it is said again each time.
 */
function keepBarsReadable() {
  let timer = 0;
  const white = () => {
    void window.Capacitor!.nativePromise!('SystemBars', 'setStyle', { style: 'DARK' }).catch(() => undefined);
  };
  const soon = () => { white(); clearTimeout(timer); timer = window.setTimeout(white, 400); }; // Android may do it a moment later
  soon();
  window.addEventListener('resize', soon);
  document.addEventListener('visibilitychange', soon);
  // The page is not told when the phone changes to dark mode by itself, so the next touch puts it right.
  let last = 0;
  window.addEventListener('pointerdown', () => { if (Date.now() - last > 3000) { last = Date.now(); white(); } }, { passive: true });
}

/** Called once, before the page is drawn. The app asks these when Back is pressed or a link is opened. */
export function setUpAndroidApp() {
  if (!inAndroidApp()) return;
  keepBarsReadable();
  window.rkbOpen = (page) => {
    window.history.pushState({ idx: (window.history.state?.idx ?? 0) + 1, key: Math.random().toString(36).slice(2, 10) }, '', page);
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
  };
  window.rkbBack = () => {
    // A window, menu or list that is open is closed first.
    const open = document.querySelector('[role=dialog][data-state=open],[role=alertdialog][data-state=open],[role=menu][data-state=open],[role=listbox][data-state=open]');
    if (open) {
      (open.contains(document.activeElement) ? document.activeElement! : open).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      return 'stay';
    }
    if (/^\/admin\/(dashboard|login)\/?$/.test(window.location.pathname)) return 'leave';
    if (window.history.state?.idx > 0) window.history.back();
    else window.location.replace('/admin/dashboard');
    return 'stay';
  };
}
