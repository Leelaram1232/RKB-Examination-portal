import { useCallback, useEffect, useRef, useState } from 'react';
import { inAndroidApp } from './androidApp';

/**
 * The scanner saves its files in a folder, and the scan page takes the new ones from there. Files are only read, never
 * moved or deleted. Works in Chrome and Edge on a computer and in Chrome on most Android tablets, not inside the Android app.
 */
type Folder = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemHandle>;
  queryPermission?(o: { mode: 'read' }): Promise<PermissionState>;
  requestPermission?(o: { mode: 'read' }): Promise<PermissionState>;
};
type Picker = (o: { id: string; mode: 'read'; startIn: string }) => Promise<Folder>;
const picker = () => (window as unknown as { showDirectoryPicker?: Picker }).showDirectoryPicker;
export const canWatchFolder = () => !!picker() && !inAndroidApp();

// The folder is remembered in this browser. Only this kind of store can keep it.
function store<T>(mode: IDBTransactionMode, ask: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('rkb-scan-folder', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('folder');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const all = open.result.transaction('folder', mode), asked = ask(all.objectStore('folder'));
      all.oncomplete = () => { open.result.close(); resolve(asked.result as T); };
      all.onerror = all.onabort = () => { open.result.close(); reject(all.error); };
    };
  });
}

export interface FolderFile { key: string; name: string; file: File }

/** The PDFs and pictures in the folder and in the folders directly inside it: some printers make one for each day. */
async function filesIn(folder: Folder, deep = true): Promise<FolderFile[]> {
  const out: FolderFile[] = [];
  for await (const entry of folder.values()) {
    if (entry.name.startsWith('.')) continue;
    if (entry.kind === 'directory') { if (deep) out.push(...(await filesIn(entry as Folder, false).catch(() => [])).map((f) => ({ ...f, key: `${entry.name}/${f.key}` }))); continue; }
    if (!/\.(pdf|jpe?g|png)$/i.test(entry.name)) continue;
    const file = await (entry as FileSystemFileHandle).getFile().catch(() => null); // just renamed or still locked: next time
    if (file) out.push({ key: `${entry.name}|${file.size}|${file.lastModified}`, name: entry.name, file });
  }
  return out.sort((a, b) => a.file.lastModified - b.file.lastModified || a.name.localeCompare(b.name));
}

/** A PDF that is still being written has no end yet. */
async function hasEnd(file: File) {
  return !/\.pdf$/i.test(file.name) || /%%EOF/.test(await file.slice(-2048).text());
}

const EVERY = 3000, NO_END = 30000;
export type WatchState = 'off' | 'on' | 'lost';

/** `read` gets one new file at a time and says if it was read to the end. While `busy`, new files wait. */
export function useScanFolder(read: (file: File) => Promise<boolean>, busy: boolean) {
  const [folder, setFolder] = useState<Folder | null>(null), [state, setState] = useState<WatchState>('off');
  const [old, setOld] = useState<FolderFile[]>([]), [failed, setFailed] = useState<FolderFile[]>([]), [waiting, setWaiting] = useState(0);
  const now = useRef({ read, busy }), known = useRef(new Set<string>()), queue = useRef<FolderFile[]>([]);
  now.current = { read, busy };

  useEffect(() => {
    if (!canWatchFolder()) return;
    let here = true;
    store<Folder | undefined>('readonly', (s) => s.get('scans')).then((f) => { if (here && f) setFolder(f); }, () => undefined);
    return () => { here = false; };
  }, []);

  /** From now on new files are read. What is there already may be from another exam, so it is only offered. */
  const begin = useCallback(async (f: Folder) => {
    try {
      const there = await filesIn(f);
      known.current = new Set(there.map((x) => x.key));
      queue.current = [];
      setOld(there); setFailed([]); setWaiting(0); setFolder(f); setState('on');
    } catch { setFolder(f); setState('lost'); }
  }, []);
  const choose = useCallback(async () => {
    let f: Folder;
    try { f = await picker()!({ id: 'rkb-scans', mode: 'read', startIn: 'documents' }); }
    catch (e) { if ((e as Error).name === 'AbortError') return; throw new Error('This folder could not be opened. Make a new folder, for example "OMR scans", and choose that.'); }
    await store('readwrite', (s) => s.put(f, 'scans')).catch(() => undefined); // then it is asked for again next time
    await begin(f);
  }, [begin]);
  /** The folder of last time. The browser may ask for permission, so this needs a click. */
  const again = useCallback(async () => {
    if (!folder) return;
    const ask = { mode: 'read' as const };
    const may = (await folder.queryPermission?.(ask)) === 'granted' || (await folder.requestPermission?.(ask)) === 'granted';
    if (!may) throw new Error('The browser did not get permission to read the folder.');
    await begin(folder);
  }, [folder, begin]);

  useEffect(() => {
    if (state !== 'on' || !folder) return;
    let here = true, timer = 0, running = false;
    const growing = new Map<string, { key: string; since: number }>();
    const look = async () => {
      if (running) return;
      running = true; clearTimeout(timer);
      try {
        const queued = new Set(queue.current.map((f) => f.key)), names = new Set<string>();
        for (const f of await filesIn(folder)) {
          if (known.current.has(f.key) || queued.has(f.key)) continue;
          const path = f.key.split('|')[0], was = growing.get(path);
          names.add(path);
          // Ready when it was the same the last time too, and a PDF has its end.
          if (!was || was.key !== f.key) { growing.set(path, { key: f.key, since: Date.now() }); continue; }
          if (!f.file.size || !((await hasEnd(f.file)) || Date.now() - was.since > NO_END)) continue;
          growing.delete(path); names.delete(path);
          queue.current.push(f);
        }
        for (const path of growing.keys()) if (!names.has(path)) growing.delete(path);
        if (here) setWaiting(queue.current.length + growing.size);
        while (here && queue.current.length && !now.current.busy) {
          const next = queue.current.shift()!;
          known.current.add(next.key);
          setWaiting(queue.current.length);
          if (!(await now.current.read(next.file)) && here) setFailed((l) => [...l, next]);
          await new Promise((r) => setTimeout(r, 50)); // `busy` is that of the page as it is now
        }
      } catch (e) { console.error(e); if (here) setState('lost'); }
      running = false;
      if (here) timer = window.setTimeout(look, EVERY);
    };
    const seen = () => { if (document.visibilityState === 'visible') void look(); };
    document.addEventListener('visibilitychange', seen);
    void look();
    return () => { here = false; clearTimeout(timer); document.removeEventListener('visibilitychange', seen); };
  }, [state, folder]);

  // A tablet must not go to sleep while it waits for the scanner.
  useEffect(() => {
    if (state !== 'on' || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null, here = true;
    const awake = () => { if (document.visibilityState === 'visible') navigator.wakeLock.request('screen').then((l) => { if (here) lock = l; else void l.release(); }, () => undefined); };
    awake();
    document.addEventListener('visibilitychange', awake);
    return () => { here = false; void lock?.release().catch(() => undefined); document.removeEventListener('visibilitychange', awake); };
  }, [state]);

  const enqueue = (list: FolderFile[]) => { queue.current.push(...list); setWaiting(queue.current.length); };
  return {
    name: folder?.name ?? '', state, old, failed, waiting, choose, again,
    stop: () => { queue.current = []; setWaiting(0); setState('off'); },
    readOld: () => { enqueue(old); setOld([]); },
    readFailed: () => { enqueue(failed); setFailed([]); },
  };
}
