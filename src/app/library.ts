import type { Track } from './scene/textures';

/**
 * Two backends behind one interface.
 *  - api:    the Express + SQLite server (local build, `node server/src/index.js`)
 *  - static: plain files on a static host (demo link) — demo tracks from media/,
 *            uploads kept in the browser's IndexedDB
 */

const DB_NAME = 'gramophone-library';
const HIDDEN_KEY = 'gramophone-hidden-demos';
const NAMES_KEY = 'gramophone-demo-names';
const STORE = 'tracks';

type DemoEntry = { file: string; title: string; artist?: string; duration?: number };
type StoredRow = {
  id: string; title: string; artist: string | null; duration: number | null;
  blob: Blob; createdAt: string;
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = fn(t.objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        t.oncomplete = () => db.close();
      }),
  );
}

function probeDuration(url: string): Promise<number | null> {
  return new Promise((resolve) => {
    const a = new Audio();
    const done = (v: number | null) => {
      a.removeAttribute('src');
      resolve(v);
    };
    a.addEventListener('loadedmetadata', () =>
      done(Number.isFinite(a.duration) && a.duration > 0 ? a.duration : null));
    a.addEventListener('error', () => done(null));
    setTimeout(() => done(null), 4000);
    a.preload = 'metadata';
    a.src = url;
  });
}

export class Library {
  mode: 'api' | 'static' = 'api';
  private demoUrls: string[] = [];
  private hidden = new Set<string>();
  private names: Record<string, string> = {};
  private objectUrls = new Map<string, string>();

  async init(): Promise<Track[]> {
    if ((window as any).__GRAMO_STATIC__) {
      this.mode = 'static';
      return this.loadStatic();
    }
    try {
      const res = await fetch('api/tracks', { headers: { accept: 'application/json' } });
      const type = res.headers.get('content-type') || '';
      if (res.ok && type.includes('application/json')) {
        const data = (await res.json()) as { tracks: Track[] };
        this.mode = 'api';
        return data.tracks;
      }
    } catch {
      /* no server here — fall through to static mode */
    }
    this.mode = 'static';
    return this.loadStatic();
  }

  private readHidden() {
    try {
      const raw = localStorage.getItem(HIDDEN_KEY);
      if (raw) this.hidden = new Set(JSON.parse(raw) as string[]);
    } catch {
      /* storage blocked: nothing hidden */
    }
  }

  private readNames() {
    try {
      const raw = localStorage.getItem(NAMES_KEY);
      if (raw) this.names = JSON.parse(raw) as Record<string, string>;
    } catch {
      /* storage blocked: no renames kept */
    }
  }

  private writeNames() {
    try {
      localStorage.setItem(NAMES_KEY, JSON.stringify(this.names));
    } catch {
      /* storage blocked: the new name lasts for this visit only */
    }
  }

  private writeHidden() {
    try {
      localStorage.setItem(HIDDEN_KEY, JSON.stringify([...this.hidden]));
    } catch {
      /* storage blocked: the removal lasts for this visit only */
    }
  }

  private async loadStatic(): Promise<Track[]> {
    this.readHidden();
    this.readNames();
    const out: Track[] = [];
    try {
      const res = await fetch('media/tracks.json');
      if (res.ok) {
        const list = (await res.json()) as DemoEntry[];
        this.demoUrls = list.map((d) => `media/${d.file}`);
        list.forEach((d, i) => {
          const id = `demo-${i}`;
          if (this.hidden.has(id)) return;   // removed from this browser
          out.push({ id, title: this.names[id] ?? d.title, artist: d.artist ?? null, duration: d.duration ?? null });
        });
      }
    } catch {
      /* demo manifest missing: still fine, uploads may exist */
    }
    try {
      const rows = await tx<StoredRow[]>('readonly', (s) => s.getAll() as IDBRequest<StoredRow[]>);
      for (const r of rows) {
        out.push({ id: r.id, title: r.title, artist: r.artist, duration: r.duration, createdAt: r.createdAt });
      }
    } catch {
      /* IndexedDB unavailable (private mode): demo tracks only */
    }
    return out;
  }

  async url(track: Track): Promise<string> {
    if (this.mode === 'api') return `api/tracks/${track.id}/stream`;
    const cached = this.objectUrls.get(track.id);
    if (cached) return cached;
    const demoIdx = track.id.startsWith('demo-') ? Number(track.id.slice(5)) : -1;
    if (demoIdx >= 0 && this.demoUrls[demoIdx]) return this.demoUrls[demoIdx];
    const row = await tx<StoredRow | undefined>('readonly', (s) => s.get(track.id) as IDBRequest<StoredRow | undefined>);
    if (!row) throw new Error('That record is missing from this browser');
    const blobUrl = URL.createObjectURL(row.blob);
    this.objectUrls.set(track.id, blobUrl);
    return blobUrl;
  }

  /** Give a record a different name in this library. */
  async rename(track: Track, title: string): Promise<void> {
    const clean = title.trim().slice(0, 80);
    if (!clean || clean === track.title) return;
    if (this.mode === 'api') {
      const res = await fetch(`api/tracks/${track.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: clean }),
      });
      if (!res.ok) throw new Error(`Could not rename that record (${res.status})`);
      return;
    }
    if (track.id.startsWith('demo-')) {
      this.names[track.id] = clean;
      this.writeNames();
      return;
    }
    const row = await tx<StoredRow | undefined>('readonly', (s) => s.get(track.id) as IDBRequest<StoredRow | undefined>);
    if (!row) throw new Error('That record is missing from this browser');
    row.title = clean;
    await tx('readwrite', (s) => s.put(row) as IDBRequest<IDBValidKey>);
  }

  /** Remove a record from this browser's library. Demo records are hidden; uploads are erased. */
  async remove(track: Track): Promise<void> {
    if (this.mode === 'api') {
      const res = await fetch(`api/tracks/${track.id}`, { method: 'DELETE' });
      if (!res.ok && res.status !== 404) throw new Error(`Could not remove that record (${res.status})`);
      return;
    }
    const cached = this.objectUrls.get(track.id);
    if (cached) {
      URL.revokeObjectURL(cached);
      this.objectUrls.delete(track.id);
    }
    if (track.id.startsWith('demo-')) {
      this.hidden.add(track.id);
      this.writeHidden();
      return;
    }
    await tx('readwrite', (s) => s.delete(track.id) as IDBRequest<undefined>);
  }

  async upload(file: File, title: string): Promise<Track> {
    if (this.mode === 'api') {
      const fd = new FormData();
      fd.append('audio', file);
      fd.append('title', title);
      const res = await fetch('api/tracks', { method: 'POST', body: fd });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.message || `Upload failed (${res.status})`);
      return body.track as Track;
    }

    const id = `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const blobUrl = URL.createObjectURL(file);
    const duration = await probeDuration(blobUrl);
    const row: StoredRow = {
      id,
      title,
      artist: null,
      duration,
      blob: file,
      createdAt: new Date().toISOString(),
    };
    await tx('readwrite', (s) => s.put(row) as IDBRequest<IDBValidKey>);
    this.objectUrls.set(id, blobUrl);
    return { id, title, artist: null, duration, createdAt: row.createdAt };
  }
}
