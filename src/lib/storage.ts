/**
 * CRUD `chrome.storage.local` bertipe.
 *
 * Bentuk data mengikuti `StorageRoot` (ARCHITECTURE.md §4) supaya migrasi ke
 * Postgres/Supabase nanti tidak perlu mengubah skema. Hanya catatan + metadata
 * video yang disimpan; transkrip mentah tidak pernah dipersistensikan.
 */

import type { Note, Preferences, StorageRoot, VideoRecord } from './types';

const ROOT_KEY = 'tubememo.root';
const SCHEMA_VERSION = 1 as const;

const DEFAULT_PREFERENCES: Preferences = {
  autoFollowPlayback: true,
  preferredLang: 'id',
};

export const createEmptyRoot = (): StorageRoot => ({
  schemaVersion: SCHEMA_VERSION,
  videos: {},
  preferences: { ...DEFAULT_PREFERENCES },
});

/** Cek ketersediaan API — side panel dev server tidak punya `chrome.storage`. */
const hasChromeStorage = (): boolean =>
  typeof chrome !== 'undefined' && Boolean(chrome.storage?.local);

/** Fallback in-memory agar `npm run dev` tetap bisa dipakai tanpa ekstensi. */
const memoryStore = new Map<string, unknown>();

async function readRaw(key: string): Promise<unknown> {
  if (!hasChromeStorage()) return memoryStore.get(key) ?? null;

  const result = await chrome.storage.local.get(key);
  return result[key] ?? null;
}

async function writeRaw(key: string, value: unknown): Promise<void> {
  if (!hasChromeStorage()) {
    memoryStore.set(key, value);
    return;
  }

  await chrome.storage.local.set({ [key]: value });
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** Normalisasi data tersimpan agar file lama/rusak tidak meruntuhkan UI. */
export function migrateRoot(raw: unknown): StorageRoot {
  if (!isRecord(raw)) return createEmptyRoot();

  const videos: Record<string, VideoRecord> = {};
  const rawVideos = isRecord(raw.videos) ? raw.videos : {};

  for (const [videoId, value] of Object.entries(rawVideos)) {
    if (!isRecord(value)) continue;

    const notes = Array.isArray(value.notes)
      ? value.notes.filter((note): note is Note => isRecord(note) && typeof note.text === 'string')
      : [];

    videos[videoId] = {
      videoId,
      title: typeof value.title === 'string' ? value.title : '',
      channel: typeof value.channel === 'string' ? value.channel : '',
      url: typeof value.url === 'string' ? value.url : `https://www.youtube.com/watch?v=${videoId}`,
      updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : new Date().toISOString(),
      notes,
    };
  }

  const rawPreferences = isRecord(raw.preferences) ? raw.preferences : {};

  return {
    schemaVersion: SCHEMA_VERSION,
    videos,
    preferences: {
      autoFollowPlayback:
        typeof rawPreferences.autoFollowPlayback === 'boolean'
          ? rawPreferences.autoFollowPlayback
          : DEFAULT_PREFERENCES.autoFollowPlayback,
      preferredLang:
        typeof rawPreferences.preferredLang === 'string' && rawPreferences.preferredLang
          ? rawPreferences.preferredLang
          : DEFAULT_PREFERENCES.preferredLang,
      ...(typeof rawPreferences.translateTarget === 'string' && rawPreferences.translateTarget
        ? { translateTarget: rawPreferences.translateTarget }
        : {}),
    },
  };
}

export async function getRoot(): Promise<StorageRoot> {
  return migrateRoot(await readRaw(ROOT_KEY));
}

export async function saveRoot(root: StorageRoot): Promise<void> {
  await writeRaw(ROOT_KEY, root);
}

export async function getPreferences(): Promise<Preferences> {
  return (await getRoot()).preferences;
}

export async function setPreferences(patch: Partial<Preferences>): Promise<Preferences> {
  const root = await getRoot();
  root.preferences = { ...root.preferences, ...patch };
  await saveRoot(root);
  return root.preferences;
}

export async function getVideo(videoId: string): Promise<VideoRecord | null> {
  const root = await getRoot();
  return root.videos[videoId] ?? null;
}

export async function getNotes(videoId: string): Promise<Note[]> {
  const record = await getVideo(videoId);
  return record ? [...record.notes].sort((a, b) => a.timestampSec - b.timestampSec) : [];
}

/** Pastikan record video ada dan metadata-nya terbaru. */
export async function ensureVideo(input: {
  videoId: string;
  title: string;
  channel: string;
  url: string;
}): Promise<VideoRecord> {
  const root = await getRoot();
  const existing = root.videos[input.videoId];
  const now = new Date().toISOString();

  const record: VideoRecord = {
    videoId: input.videoId,
    title: input.title || existing?.title || 'Video YouTube',
    channel: input.channel || existing?.channel || '',
    url: input.url || existing?.url || `https://www.youtube.com/watch?v=${input.videoId}`,
    updatedAt: now,
    notes: existing?.notes ?? [],
  };

  root.videos[input.videoId] = record;
  await saveRoot(root);
  return record;
}

/** Tambah catatan; aman dipanggil berulang berkat `note.id` unik. */
export async function addNote(videoId: string, note: Note): Promise<Note[]> {
  const root = await getRoot();
  const existing = root.videos[videoId] ?? {
    videoId,
    title: '',
    channel: '',
    url: `https://www.youtube.com/watch?v=${videoId}`,
    updatedAt: note.createdAt,
    notes: [],
  };

  existing.notes = [...existing.notes.filter((item) => item.id !== note.id), note].sort(
    (a, b) => a.timestampSec - b.timestampSec,
  );
  existing.updatedAt = new Date().toISOString();
  root.videos[videoId] = existing;

  await saveRoot(root);
  return existing.notes;
}

export async function updateNote(
  videoId: string,
  noteId: string,
  patch: Pick<Partial<Note>, 'text' | 'tag' | 'quote'>,
): Promise<Note[]> {
  const root = await getRoot();
  const existing = root.videos[videoId];
  if (!existing) return [];

  existing.notes = existing.notes
    .map((note) =>
      note.id === noteId
        ? { ...note, ...patch, updatedAt: new Date().toISOString() }
        : note,
    )
    .sort((a, b) => a.timestampSec - b.timestampSec);
  existing.updatedAt = new Date().toISOString();

  await saveRoot(root);
  return existing.notes;
}

export async function deleteNote(videoId: string, noteId: string): Promise<Note[]> {
  const root = await getRoot();
  const existing = root.videos[videoId];
  if (!existing) return [];

  existing.notes = existing.notes.filter((note) => note.id !== noteId);
  existing.updatedAt = new Date().toISOString();

  await saveRoot(root);
  return existing.notes;
}

/** Statistik ringan untuk tab Ekspor (jumlah catatan, estimasi ukuran). */
export async function getStorageStats(): Promise<{
  videoCount: number;
  noteCount: number;
  approxBytes: number;
}> {
  const root = await getRoot();
  const videos = Object.values(root.videos);

  return {
    videoCount: videos.filter((video) => video.notes.length > 0).length,
    noteCount: videos.reduce((total, video) => total + video.notes.length, 0),
    approxBytes: new Blob([JSON.stringify(root)]).size,
  };
}

/** Debounce sederhana untuk input teks (AGENTS.md: 300ms). */
export function debounce<Args extends unknown[]>(
  fn: (...args: Args) => void,
  delayMs = 300,
): ((...args: Args) => void) & { flush: () => void; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pendingArgs: Args | null = null;

  const run = (): void => {
    if (pendingArgs) {
      const args = pendingArgs;
      pendingArgs = null;
      fn(...args);
    }
    timer = null;
  };

  const debounced = (...args: Args): void => {
    pendingArgs = args;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(run, delayMs);
  };

  debounced.flush = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      run();
    }
  };

  debounced.cancel = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    pendingArgs = null;
  };

  return debounced;
}
