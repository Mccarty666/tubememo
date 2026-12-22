/**
 * Hook sesi Side Panel: menyatukan messaging bertipe, state video aktif,
 * transkrip, dan catatan tersimpan.
 *
 * Side panel adalah *single writer* untuk catatan (chrome.storage.local),
 * sedangkan content script hanya menyediakan konteks video & seek.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import * as storage from '../lib/storage';
import { formatTimestamp } from '../lib/time';
import type {
  ExtensionMessage,
  Note,
  MessageResponse,
  TranscriptResult,
  VideoContext,
} from '../lib/types';

/** Kirim pesan ke service worker dan normalisasi kegagalan. */
export async function sendMessage(message: ExtensionMessage): Promise<MessageResponse> {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
    return {
      ok: false,
      error: 'Ekstensi belum aktif. Muat `dist/` lewat chrome://extensions.',
    };
  }

  try {
    const response = (await chrome.runtime.sendMessage(message)) as MessageResponse | undefined;

    if (!response) {
      return { ok: false, error: 'Tidak ada balasan dari ekstensi. Coba buka ulang Side Panel.' };
    }

    return response;
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'unknown error';
    return { ok: false, error: `Gagal menghubungi ekstensi: ${detail}` };
  }
}

/** `chrome.runtime.onMessage` tidak ada saat halaman dibuka di dev server biasa. */
const runtimeEvents = (): typeof chrome.runtime.onMessage | null =>
  typeof chrome !== 'undefined' && chrome.runtime?.onMessage ? chrome.runtime.onMessage : null;

export const createNoteId = (): string =>
  `note-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const nowIso = (): string => new Date().toISOString();

export interface Session {
  video: VideoContext | null;
  transcript: TranscriptResult | null;
  transcriptLoading: boolean;
  currentTime: number;
  notes: Note[];
  error: string | null;
  language: string;
  setLanguage: (lang: string) => void;
  translateTarget: string;
  setTranslateTarget: (lang: string) => void;
  seek: (seconds: number) => Promise<void>;
  refresh: () => Promise<void>;
  retryTranscript: () => void;
  addNote: (input: { text: string; timestampSec: number; quote?: string; tag?: string }) => Promise<Note | null>;
  editNote: (noteId: string, patch: { text?: string; tag?: string }) => Promise<void>;
  saveNoteText: (noteId: string, text: string) => void;
  removeNote: (noteId: string) => Promise<void>;
}

/** Bahasa pilihan disimpan sebagai preferensi lokal. */
export function useSession(): Session {
  const [video, setVideo] = useState<VideoContext | null>(null);
  const [transcript, setTranscript] = useState<TranscriptResult | null>(null);
  const [transcriptLoading, setTranscriptLoading] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [notes, setNotes] = useState<Note[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [language, setLanguageState] = useState('id');
  const [translateTarget, setTranslateTargetState] = useState('id');

  const requestIdRef = useRef(0);
  const currentVideoIdRef = useRef<string | null>(null);
  const pendingWritesRef = useRef(
    new Map<string, ReturnType<typeof storage.debounce<[string, string, string]>>>(),
  );

  /** Debounce per catatan: mengetik di catatan lain tidak membatalkan tulis ini. */
  const queueWrite = useCallback((videoId: string, noteId: string, text: string) => {
    const pending = pendingWritesRef.current;
    const existing = pending.get(noteId);

    if (existing) {
      existing(videoId, noteId, text);
      return;
    }

    const debouncedWrite = storage.debounce((vId: string, nId: string, value: string) => {
      pending.delete(nId);
      void storage.updateNote(vId, nId, { text: value }).then(setNotes);
    }, 300);

    pending.set(noteId, debouncedWrite);
    debouncedWrite(videoId, noteId, text);
  }, []);

  useEffect(
    () => () => {
      for (const debounced of pendingWritesRef.current.values()) debounced.flush();
      pendingWritesRef.current.clear();
    },
    [],
  );

  const loadTranscript = useCallback(async (lang: string, videoId: string) => {
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;

    setTranscriptLoading(true);
    setTranscript(null);

    const response = await sendMessage({ type: 'GET_TRANSCRIPT', lang });

    if (requestIdRef.current !== requestId || currentVideoIdRef.current !== videoId) return;

    if (response.ok && response.type === 'GET_TRANSCRIPT') {
      setTranscript(response.data);
      setError(response.data.status === 'error' ? response.data.message : null);
    } else if (!response.ok) {
      setError(response.error);
      setTranscript({
        status: 'error',
        source: 'none',
        language: null,
        availableLanguages: [],
        segments: [],
        message: response.error,
      });
    }

    setTranscriptLoading(false);
  }, []);

  const hydrate = useCallback(
    async (context: VideoContext | null) => {
      setVideo(context);

      if (!context) {
        currentVideoIdRef.current = null;
        setNotes([]);
        setTranscript(null);
        setError('Buka video YouTube untuk mulai mencatat.');
        return;
      }

      const isNewVideo = currentVideoIdRef.current !== context.videoId;
      currentVideoIdRef.current = context.videoId;
      setCurrentTime(context.currentTimeSec);

      const [savedNotes, preferences] = await Promise.all([
        storage.getNotes(context.videoId),
        storage.getPreferences(),
      ]);

      setNotes(savedNotes);
      setError(null);

      if (isNewVideo) {
        const lang = preferences.preferredLang || language;
        setLanguageState(lang);
        if (preferences.translateTarget) setTranslateTargetState(preferences.translateTarget);
        await loadTranscript(lang, context.videoId);
      }
    },
    [language, loadTranscript],
  );

  const refresh = useCallback(async () => {
    const response = await sendMessage({ type: 'GET_VIDEO_CONTEXT' });

    if (response.ok && response.type === 'GET_VIDEO_CONTEXT') {
      await hydrate(response.data);
      return;
    }

    setError(response.ok ? 'Konteks video tidak tersedia.' : response.error);
  }, [hydrate]);

  const setLanguage = useCallback(
    (lang: string) => {
      setLanguageState(lang);
      void storage.setPreferences({ preferredLang: lang });

      const videoId = currentVideoIdRef.current;
      if (videoId) void loadTranscript(lang, videoId);
    },
    [loadTranscript],
  );

  const setTranslateTarget = useCallback((lang: string) => {
    setTranslateTargetState(lang);
    void storage.setPreferences({ translateTarget: lang });
  }, []);

  const seek = useCallback(async (seconds: number) => {
    const safe = Math.max(0, seconds);
    setCurrentTime(safe);

    const response = await sendMessage({ type: 'SEEK_VIDEO', seconds: safe });
    if (!response.ok) setError(response.error);
  }, []);

  /** Muat ulang transkrip video aktif saja (tanpa menyentuh catatan). */
  const retryTranscript = useCallback(() => {
    const videoId = currentVideoIdRef.current;
    if (!videoId) {
      void refresh();
      return;
    }

    void loadTranscript(language, videoId);
  }, [language, loadTranscript, refresh]);

  const addNote = useCallback<Session['addNote']>(
    async (input) => {
      const videoId = currentVideoIdRef.current;
      if (!videoId) return null;

      const timestampSec = Math.max(0, Math.floor(input.timestampSec));
      const note: Note = {
        id: createNoteId(),
        timestampSec,
        label: formatTimestamp(timestampSec),
        text: input.text.trim(),
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };

      if (input.quote) note.quote = input.quote.trim();
      if (input.tag) note.tag = input.tag.trim();

      if (!note.text && !note.quote) return null;

      await storage.ensureVideo({
        videoId,
        title: video?.title ?? '',
        channel: video?.channel ?? '',
        url: video?.url ?? `https://www.youtube.com/watch?v=${videoId}`,
      });

      const next = await storage.addNote(videoId, note);
      setNotes(next);
      return note;
    },
    [video],
  );

  const editNote = useCallback<Session['editNote']>(async (noteId, patch) => {
    const videoId = currentVideoIdRef.current;
    if (!videoId) return;

    const next = await storage.updateNote(videoId, noteId, patch);
    setNotes(next);
  }, []);

  /** Update UI instan, tulis ke storage setelah 300ms idle. */
  const saveNoteText = useCallback<Session['saveNoteText']>(
    (noteId, text) => {
      const videoId = currentVideoIdRef.current;
      if (!videoId) return;

      setNotes((previous) =>
        previous.map((note) =>
          note.id === noteId ? { ...note, text, updatedAt: nowIso() } : note,
        ),
      );

      queueWrite(videoId, noteId, text);
    },
    [queueWrite],
  );

  const removeNote = useCallback<Session['removeNote']>(async (noteId) => {
    const videoId = currentVideoIdRef.current;
    if (!videoId) return;

    pendingWritesRef.current.get(noteId)?.cancel();
    pendingWritesRef.current.delete(noteId);
    setNotes(await storage.deleteNote(videoId, noteId));
  }, []);

  // Muat konteks awal.
  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Dengarkan siaran dari content script (VIDEO_CHANGED / TIME_UPDATE).
  useEffect(() => {
    const events = runtimeEvents();
    if (!events) return;

    const listener = (rawMessage: unknown): void => {
      if (typeof rawMessage !== 'object' || rawMessage === null) return;
      const message = rawMessage as ExtensionMessage;

      if (message.type === 'TIME_UPDATE') {
        setCurrentTime(message.payload.seconds);
        return;
      }

      if (message.type === 'VIDEO_CHANGED') {
        const { videoId, title, channel } = message.payload;

        if (currentVideoIdRef.current === videoId) {
          // Metadata bisa terlambat dirender YouTube; perbarui tanpa reset catatan.
          setVideo((previous) =>
            previous && previous.videoId === videoId
              ? {
                  ...previous,
                  title: title || previous.title,
                  channel: channel || previous.channel,
                }
              : previous,
          );
          return;
        }

        currentVideoIdRef.current = videoId;
        setVideo({
          videoId,
          title,
          channel,
          url: `https://www.youtube.com/watch?v=${videoId}`,
          currentTimeSec: 0,
        });
        setNotes([]);
        setError(null);

        void storage.getNotes(videoId).then(setNotes);
        void loadTranscript(language, videoId);
      }
    };

    events.addListener(listener);
    return () => events.removeListener(listener);
  }, [language, loadTranscript]);

  // Sinkron ulang saat tab YouTube berpindah (fokus kembali ke panel).
  useEffect(() => {
    const onFocus = (): void => {
      void refresh();
    };

    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refresh]);

  return {
    video,
    transcript,
    transcriptLoading,
    currentTime,
    notes,
    error,
    language,
    setLanguage,
    translateTarget,
    setTranslateTarget,
    seek,
    refresh,
    retryTranscript,
    addNote,
    editNote,
    saveNoteText,
    removeNote,
  };
}
