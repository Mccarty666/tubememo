/**
 * Hook terjemahan real-time on-device untuk transkrip.
 *
 * - Lazy: hanya segmen yang terlihat di viewport yang masuk antrean.
 * - Concurrency terbatas (2) agar UI tetap responsif.
 * - Cache memori tingkat modul per (target, teks) supaya buka ulang cepat.
 * - `start()` wajib dipanggil dari handler klik agar Chrome mengizinkan
 *   unduhan model (user activation).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  createTranslator,
  detectLanguage,
  getAvailability,
  isTranslatorSupported,
  type TranslatorLike,
} from '../lib/translate';
import type { TranscriptSegment } from '../lib/types';

const CONCURRENCY = 2;
const CACHE_LIMIT = 6000;

/** Cache teks terjemahan lintas video selama sesi panel hidup. */
const translationCache = new Map<string, string>();

const cacheKey = (target: string, text: string): string => `${target}::${text}`;

function cacheSet(key: string, value: string): void {
  if (translationCache.size >= CACHE_LIMIT) {
    const oldest = translationCache.keys().next().value;
    if (typeof oldest === 'string') translationCache.delete(oldest);
  }
  translationCache.set(key, value);
}

const baseLang = (lang: string): string => {
  const lower = lang.trim().toLowerCase();
  if (!lower || lower === 'und') return '';
  return lower.split('-')[0] ?? lower;
};

export type TranslationStatus = 'idle' | 'preparing' | 'ready' | 'error';

export interface TranslationController {
  supported: boolean;
  active: boolean;
  status: TranslationStatus;
  /** 0..1 saat model sedang diunduh. */
  progress: number;
  targetLanguage: string;
  /** Bahasa sumber efektif (hasil deteksi bila caption `und`). */
  sourceLanguage: string | null;
  error: string | null;
  /** Teks terjemahan per id segmen. */
  translated: Record<string, string>;
  /** Jumlah segmen yang sudah diterjemahkan di sesi ini. */
  translatedCount: number;
  start: () => void;
  stop: () => void;
  changeTarget: (lang: string) => void;
  /** Dipanggil saat baris masuk viewport (idempoten). */
  requestTranslation: (ids: string[]) => void;
}

export function useTranslation(
  segments: TranscriptSegment[],
  sourceLanguage: string,
  initialTarget: string,
): TranslationController {
  const [supported] = useState<boolean>(() => isTranslatorSupported());
  const [active, setActive] = useState(false);
  const [status, setStatus] = useState<TranslationStatus>('idle');
  const [progress, setProgress] = useState(0);
  const [targetLanguage, setTargetLanguage] = useState(initialTarget || 'id');
  const [sourceLanguageEffective, setSourceLanguageEffective] = useState<string | null>(
    baseLang(sourceLanguage) || null,
  );
  const [error, setError] = useState<string | null>(null);
  const [translated, setTranslated] = useState<Record<string, string>>({});

  const translatorRef = useRef<TranslatorLike | null>(null);
  const generationRef = useRef(0);
  const queueRef = useRef<string[]>([]);
  const queuedRef = useRef(new Set<string>());
  const inFlightRef = useRef(0);
  /** Segmen yang sudah selesai diterjemahkan (berhasil) pada generasi ini. */
  const doneRef = useRef(new Set<string>());
  const failedRef = useRef(new Set<string>());
  const segmentsRef = useRef(segments);
  const targetRef = useRef(targetLanguage);
  const activeRef = useRef(false);
  const sourceRef = useRef(sourceLanguageEffective);

  segmentsRef.current = segments;
  targetRef.current = targetLanguage;
  activeRef.current = active;
  sourceRef.current = sourceLanguageEffective;

  /** Isi ulang state dari cache untuk segmen yang sudah pernah diterjemahkan. */
  const hydrateFromCache = useCallback((target: string, generation: number) => {
    const hits: Record<string, string> = {};
    for (const segment of segmentsRef.current) {
      const cached = translationCache.get(cacheKey(target, segment.text));
      if (cached !== undefined) {
        hits[segment.id] = cached;
        doneRef.current.add(segment.id);
      }
    }
    if (generationRef.current === generation) setTranslated(hits);
  }, []);

  const pump = useCallback(() => {
    const translator = translatorRef.current;
    if (!translator) return;

    while (inFlightRef.current < CONCURRENCY && queueRef.current.length > 0) {
      const id = queueRef.current.shift();
      if (id === undefined) break;

      const segment = segmentsRef.current.find((item) => item.id === id);
      if (!segment) {
        queuedRef.current.delete(id);
        continue;
      }

      const target = targetRef.current;
      const key = cacheKey(target, segment.text);
      const cached = translationCache.get(key);
      if (cached !== undefined) {
        queuedRef.current.delete(id);
        doneRef.current.add(id);
        setTranslated((previous) => ({ ...previous, [id]: cached }));
        continue;
      }

      const generation = generationRef.current;
      inFlightRef.current += 1;
      queuedRef.current.delete(id);

      void translator
        .translate(segment.text)
        .then((result) => {
          if (generationRef.current !== generation) return;

          const clean = result.trim();
          if (!clean) return;

          cacheSet(key, clean);
          doneRef.current.add(id);
          setTranslated((previous) => ({ ...previous, [id]: clean }));
        })
        .catch(() => {
          if (generationRef.current !== generation) return;
          failedRef.current.add(id);
        })
        .finally(() => {
          inFlightRef.current = Math.max(0, inFlightRef.current - 1);
          if (generationRef.current === generation) pump();
        });
    }
  }, []);

  const requestTranslation = useCallback(
    (ids: string[]) => {
      if (!activeRef.current || !translatorRef.current) return;

      let added = false;
      for (const id of ids) {
        if (doneRef.current.has(id) || failedRef.current.has(id)) continue;
        if (queuedRef.current.has(id) || queueRef.current.includes(id)) continue;
        queuedRef.current.add(id);
        queueRef.current.push(id);
        added = true;
      }

      if (added) pump();
    },
    [pump],
  );

  /** Buat translator + mulai antrean. Dipanggil dari handler klik. */
  const begin = useCallback(
    (target: string) => {
      const generation = generationRef.current + 1;
      generationRef.current = generation;

      // Putus translator lama (jika ada) sebelum membuat yang baru.
      translatorRef.current?.destroy();
      translatorRef.current = null;
      queueRef.current = [];
      queuedRef.current.clear();
      doneRef.current.clear();
      failedRef.current.clear();
      inFlightRef.current = 0;
      setTranslated({});
      setError(null);
      setProgress(0);

      if (!supported) {
        setStatus('error');
        setError('Browser ini belum mendukung terjemahan on-device (butuh Chrome 138+).');
        return;
      }

      const desiredTarget = baseLang(target) || 'id';
      setActive(true);
      setStatus('preparing');

      const run = async (): Promise<void> => {
        let source = sourceRef.current;

        if (!source) {
          const sample = segmentsRef.current
            .slice(0, 8)
            .map((segment) => segment.text)
            .join(' ');
          source = await detectLanguage(sample);
          if (generationRef.current !== generation) return;

          if (!source) {
            setStatus('error');
            setError('Bahasa transkrip tidak dapat dideteksi untuk diterjemahkan.');
            setActive(false);
            return;
          }
          setSourceLanguageEffective(source);
          sourceRef.current = source;
        }

        if (source === desiredTarget) {
          setStatus('ready');
          setError(`Transkrip sudah berbahasa ${desiredTarget.toUpperCase()}.`);
          setActive(false);
          return;
        }

        const availability = await getAvailability({
          sourceLanguage: source,
          targetLanguage: desiredTarget,
        });
        if (generationRef.current !== generation) return;

        if (availability === 'unavailable') {
          setStatus('error');
          setError(
            `Terjemahan ${source.toUpperCase()} → ${desiredTarget.toUpperCase()} tidak tersedia di perangkat ini.`,
          );
          setActive(false);
          return;
        }

        try {
          const translator = await createTranslator(
            { sourceLanguage: source, targetLanguage: desiredTarget },
            ({ loaded, total }) => {
              if (generationRef.current !== generation) return;
              setProgress(total > 0 ? Math.min(1, loaded / total) : 0);
            },
          );

          if (generationRef.current !== generation) {
            translator.destroy();
            return;
          }

          translatorRef.current = translator;
          setProgress(1);
          setStatus('ready');
          hydrateFromCache(desiredTarget, generation);
          pump();
        } catch (caught) {
          if (generationRef.current !== generation) return;
          setStatus('error');
          setActive(false);
          setError(
            caught instanceof Error
              ? `Gagal menyiapkan terjemahan: ${caught.message}`
              : 'Gagal menyiapkan terjemahan.',
          );
        }
      };

      // Panggilan API pertama harus terjadi sinkron di dalam gesture pengguna.
      // `createTranslator` dipanggil setelah beberapa await ringan; Chrome tetap
      // mengizinkan karena unduhan model diprakarsai dari aktivasi ini.
      void run();
    },
    [hydrateFromCache, pump, supported],
  );

  const start = useCallback(() => {
    begin(targetRef.current);
  }, [begin]);

  const stop = useCallback(() => {
    generationRef.current += 1;
    translatorRef.current?.destroy();
    translatorRef.current = null;
    queueRef.current = [];
    queuedRef.current.clear();
    failedRef.current.clear();
    inFlightRef.current = 0;

    setActive(false);
    setStatus('idle');
    setProgress(0);
    setError(null);
    setTranslated({});
  }, []);

  const changeTarget = useCallback(
    (lang: string) => {
      setTargetLanguage(lang);
      targetRef.current = lang;
      if (activeRef.current) begin(lang);
    },
    [begin],
  );

  // Sinkronkan target dari parent (preferensi sesi) -> restart bila berubah.
  useEffect(() => {
    const desired = baseLang(initialTarget) || 'id';
    if (desired === targetRef.current) return;

    setTargetLanguage(desired);
    targetRef.current = desired;
    if (activeRef.current) begin(desired);
  }, [begin, initialTarget]);

  // Sinkronkan bahasa sumber saat pengguna mengganti track caption.
  useEffect(() => {
    const base = baseLang(sourceLanguage);
    if (!base) return;
    if (base === sourceRef.current) return;

    setSourceLanguageEffective(base);
    sourceRef.current = base;
  }, [sourceLanguage]);

  // Transkrip berganti (mis. ganti bahasa caption) -> mulai ulang bila aktif.
  useEffect(() => {
    if (!activeRef.current || segments.length === 0) return;
    begin(targetRef.current);
  }, [segments, begin]);

  // Bersihkan translator saat komponen unmount.
  useEffect(
    () => () => {
      generationRef.current += 1;
      translatorRef.current?.destroy();
      translatorRef.current = null;
    },
    [],
  );

  const translatedCount = useMemo(() => Object.keys(translated).length, [translated]);

  return {
    supported,
    active,
    status,
    progress,
    targetLanguage,
    sourceLanguage: sourceLanguageEffective,
    error,
    translated,
    translatedCount,
    start,
    stop,
    changeTarget,
    requestTranslation,
  };
}
