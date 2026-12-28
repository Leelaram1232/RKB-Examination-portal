import { useSyncExternalStore } from 'react';
import { isPhoneOrTablet } from '../../supabase/functions/_shared/device.ts';

/**
 * true: exams run only in the installed RKB Exam window (public/manifest.webmanifest), and students are asked to install it.
 * false: exams run in the browser on this website, and nothing is offered to install.
 * When changing it, change the steps in the app's invitation email too (examInvites.ts).
 */
export const EXAM_NEEDS_INSTALLED_APP = false;

interface InstallPrompt extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** The portal's own address. Exam links opened on a vercel.app address move here, so only one app gets installed. */
export const PORTAL_SITE = 'https://www.rkbexamination.online';
const APP_MODES = ['standalone', 'minimal-ui', 'window-controls-overlay'].map((m) => window.matchMedia(`(display-mode: ${m})`));

let prompt: InstallPrompt | null = null;
let installed = false; // just installed from this tab
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Called once, before the page is drawn: the browser offers the installation only once. */
export function setUpDesktopApp() {
  const { hostname, pathname, search, hash } = window.location;
  if (hostname.endsWith('.vercel.app') && /^\/(open|exam\/[^/]+\/(launch|login))\/?$/.test(pathname)) {
    window.location.replace(PORTAL_SITE + pathname + search + hash);
    return;
  }
  if (!EXAM_NEEDS_INSTALLED_APP) return;
  const manifest = document.createElement('link');
  manifest.rel = 'manifest';
  manifest.href = '/manifest.webmanifest';
  document.head.append(manifest);
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    prompt = e as InstallPrompt;
    changed();
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    prompt = null;
    changed();
  });
  // After installing, the browser moves this page into the new window: the exam then continues by itself.
  APP_MODES.forEach((m) => m.addEventListener('change', changed));
}

export async function installDesktopApp() {
  const p = prompt;
  if (!p) return;
  prompt = null; // it works once
  await p.prompt();
  await p.userChoice;
  changed();
}

export function useDesktopApp() {
  const inWindow = useSyncExternalStore(subscribe, () => APP_MODES.some((m) => m.matches));
  const canInstall = useSyncExternalStore(subscribe, () => prompt !== null);
  const justInstalled = useSyncExternalStore(subscribe, () => installed);
  return { inWindow, canInstall, justInstalled };
}

export function isLaptopOrDesktop(): boolean {
  const ua = navigator.userAgent;
  if (isPhoneOrTablet(ua)) return false;
  if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return false; // an iPad says it is a Mac
  if (/Linux/.test(ua) && !/CrOS/.test(ua) && navigator.maxTouchPoints > 0) return false; // an Android tablet showing the "desktop site"
  // No mouse or touchpad: a tablet, or a phone showing the "desktop site".
  return window.matchMedia('(any-pointer: fine)').matches;
}

const SCHEME = 'web+rkbexam:';
const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';

/** A link that the browser opens in the installed window. */
export const desktopLink = (examId: string, token?: string) =>
  `${SCHEME}//${token ? `launch/${examId}/${token}` : `login/${examId}`}`;

/** The page such a link is for. Any website can make one, so only our two exact shapes are accepted. */
export function pageForDesktopLink(link: string | null): string | null {
  const launch = link?.match(new RegExp(`^web\\+rkbexam:/*launch/(${UUID})/([0-9a-f]{64})/?$`, 'i'));
  if (launch) return `/exam/${launch[1]}/launch#t=${launch[2]}`;
  const login = link?.match(new RegExp(`^web\\+rkbexam:/*login/(${UUID})/?$`, 'i'));
  return login ? `/exam/${login[1]}/login` : null;
}
