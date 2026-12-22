import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { findActiveSegmentIndex } from '../../lib/transcript';
import { TARGET_LANGUAGES, languageDisplayName } from '../../lib/translate';
import type { TranscriptResult, TranscriptSegment } from '../../lib/types';
import { useTranslation, type TranslationController } from '../useTranslation';

interface TranscriptTabProps {
  transcript: TranscriptResult | null;
  loading: boolean;
  currentTime: number;
  language: string;
  onLanguageChange: (lang: string) => void;
  onSeek: (seconds: number) => void;
  onQuote: (text: string, startSec: number) => void;
  onRetry: () => void;
  translateTarget: string;
  onTranslateTargetChange: (lang: string) => void;
}

const SEARCH_DEBOUNCE_MS = 120;

/** Sorot kemunculan kata kunci tanpa dangerouslySetInnerHTML. */
function highlight(text: string, query: string): React.ReactNode {
  if (!query) return text;

  const lower = text.toLowerCase();
  const target = query.toLowerCase();
  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  let index = lower.indexOf(target);

  while (index !== -1) {
    if (index > cursor) nodes.push(text.slice(cursor, index));
    nodes.push(
      <mark key={`${index}-${target}`} className="rounded bg-amber-400/30 px-0.5 text-inherit">
        {text.slice(index, index + query.length)}
      </mark>,
    );
    cursor = index + query.length;
    index = lower.indexOf(target, cursor);
  }

  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

/** Satu baris transkrip yang ringan (bukan komponen terpisah demi performa). */
function SegmentRow({
  segment,
  active,
  query,
  translatedText,
  onSeek,
  onQuote,
}: {
  segment: TranscriptSegment;
  active: boolean;
  query: string;
  translatedText: string | undefined;
  onSeek: (seconds: number) => void;
  onQuote: (text: string, startSec: number) => void;
}): React.JSX.Element {
  return (
    <li
      id={`segment-${segment.id}`}
      data-segment-id={segment.id}
      className={[
        'group relative border-l-2 transition-colors',
        active
          ? 'border-blue-500 bg-blue-500/[0.08]'
          : 'border-transparent hover:bg-[var(--tm-surface-card)]',
      ].join(' ')}
    >
      <button
        type="button"
        onClick={() => onSeek(segment.startSec)}
        aria-label={`Lompat ke ${segment.label}`}
        className="flex w-full items-start gap-2 px-2.5 py-1.5 pr-9 text-left"
      >
        <span
          className={[
            'mt-0.5 shrink-0 rounded px-1 py-0.5 font-mono text-2xs tabular-nums',
            active ? 'bg-blue-500/20 text-blue-400' : 'bg-blue-500/10 text-blue-500',
          ].join(' ')}
        >
          {segment.label}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] leading-relaxed">{highlight(segment.text, query)}</span>
          {translatedText ? (
            <span className="mt-0.5 block border-l-2 border-blue-500/20 pl-1.5 text-[13px] leading-relaxed text-[var(--tm-text-muted)]">
              {highlight(translatedText, query)}
            </span>
          ) : null}
        </span>
      </button>

      <button
        type="button"
        onClick={() => onQuote(segment.text, segment.startSec)}
        aria-label={`Catat baris di ${segment.label}`}
        title="Catat baris ini"
        className="absolute right-1.5 top-1 rounded px-1.5 py-0.5 text-2xs text-blue-500 opacity-0 transition-opacity hover:bg-blue-500/15 focus-visible:opacity-100 group-hover:opacity-100"
      >
        + Catat
      </button>
    </li>
  );
}

/** Panel kecil status terjemahan (loading/progress/error). */
function TranslateStatus({
  controller,
  onStart,
}: {
  controller: TranslationController;
  onStart: () => void;
}): React.JSX.Element | null {
  if (!controller.supported) return null;

  if (controller.error) {
    return (
      <p role="alert" className="text-2xs leading-relaxed text-amber-500">
        {controller.error}
      </p>
    );
  }

  if (!controller.active) return null;

  if (controller.status === 'preparing') {
    const percent = Math.round(controller.progress * 100);
    return (
      <div className="space-y-1" aria-live="polite">
        <p className="text-2xs text-[var(--tm-text-muted)]">
          Menyiapkan terjemahan {languageDisplayName(controller.targetLanguage)}
          {percent > 0 && percent < 100 ? `… ${percent}%` : '…'}
        </p>
        <div className="h-1 overflow-hidden rounded bg-[var(--tm-surface-card)]">
          <div
            className="h-full rounded bg-blue-500 transition-[width] duration-200"
            style={{ width: `${Math.max(8, percent)}%` }}
          />
        </div>
      </div>
    );
  }

  if (controller.status === 'ready') {
    return (
      <p className="text-2xs text-[var(--tm-text-muted)]" aria-live="polite">
        Terjemahan {languageDisplayName(controller.targetLanguage)} aktif · {controller.translatedCount}{' '}
        baris diterjemahkan
        {controller.translatedCount === 0 ? ' (gulir untuk memulai)' : ''}
      </p>
    );
  }

  // status 'error' tanpa pesan (jarang) -> tampilkan ajakan coba lagi.
  return (
    <button
      type="button"
      onClick={onStart}
      className="text-2xs text-blue-500 hover:text-blue-400"
    >
      Coba lagi
    </button>
  );
}

export default function TranscriptTab({
  transcript,
  loading,
  currentTime,
  language,
  onLanguageChange,
  onSeek,
  onQuote,
  onRetry,
  translateTarget,
  onTranslateTargetChange,
}: TranscriptTabProps): React.JSX.Element {
  const [rawQuery, setRawQuery] = useState('');
  const [query, setQuery] = useState('');
  const [autoFollow, setAutoFollow] = useState(true);
  const listRef = useRef<HTMLUListElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const observerRef = useRef<IntersectionObserver | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(rawQuery.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [rawQuery]);

  const segments = transcript?.segments ?? [];
  const sourceLanguage = transcript?.status === 'ok' ? transcript.language : '';

  const translation = useTranslation(segments, sourceLanguage, translateTarget);
  const requestTranslation = translation.requestTranslation;
  const translateActive = translation.active;
  const translateReady = translation.status === 'ready';

  // Hanya segmen yang terlihat di viewport yang diterjemahkan (lazy).
  useEffect(() => {
    const list = listRef.current;
    const root = scrollRef.current;

    if (!translateActive || !translateReady || !list || !root || typeof IntersectionObserver === 'undefined') {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const visibleIds: string[] = [];
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const id = (entry.target as HTMLElement).dataset.segmentId;
          if (id) visibleIds.push(id);
        }
        if (visibleIds.length > 0) requestTranslation(visibleIds);
      },
      { root, rootMargin: '120px 0px', threshold: 0.01 },
    );

    observerRef.current = observer;
    const nodes = list.querySelectorAll<HTMLElement>('[data-segment-id]');
    nodes.forEach((node) => observer.observe(node));

    // Baris yang sudah terlihat sebelum observer sempat memicu callback.
    const visibleNow: string[] = [];
    const rootRect = root.getBoundingClientRect();
    nodes.forEach((node) => {
      const id = node.dataset.segmentId;
      if (!id) return;
      const rect = node.getBoundingClientRect();
      if (rect.bottom >= rootRect.top - 120 && rect.top <= rootRect.bottom + 120) visibleNow.push(id);
    });
    if (visibleNow.length > 0) requestTranslation(visibleNow);

    return () => {
      observer.disconnect();
      observerRef.current = null;
    };
  }, [requestTranslation, translateActive, translateReady, segments]);

  const activeIndex = useMemo(
    () => (autoFollow ? findActiveSegmentIndex(segments, currentTime) : -1),
    [autoFollow, currentTime, segments],
  );

  const translatedMap = translation.translated;

  const filtered = useMemo(() => {
    if (!query) return segments;
    const needle = query.toLowerCase();
    return segments.filter((segment) => {
      if (segment.text.toLowerCase().includes(needle)) return true;
      const translationText = translatedMap[segment.id];
      return translationText ? translationText.toLowerCase().includes(needle) : false;
    });
  }, [query, segments, translatedMap]);

  const activeId = activeIndex >= 0 ? segments[activeIndex]?.id : undefined;

  // Auto-scroll hanya bila baris aktif berubah.
  useEffect(() => {
    if (!autoFollow || !activeId) return;

    const node = listRef.current?.querySelector<HTMLLIElement>(`#segment-${CSS.escape(activeId)}`);
    if (!node) return;

    node.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [activeId, autoFollow]);

  const handleQuote = useCallback(
    (text: string, startSec: number) => onQuote(text, startSec),
    [onQuote],
  );

  const handleToggleTranslation = useCallback(() => {
    if (translation.active) translation.stop();
    else translation.start();
  }, [translation]);

  if (loading && !transcript) {
    return (
      <div className="flex h-full flex-col gap-2 p-3" aria-busy="true">
        <div className="h-8 animate-pulse rounded bg-[var(--tm-surface-card)]" />
        {Array.from({ length: 6 }, (_, index) => (
          <div
            key={index}
            className="h-4 animate-pulse rounded bg-[var(--tm-surface-card)]"
            style={{ width: `${92 - index * 6}%` }}
          />
        ))}
      </div>
    );
  }

  const languages = transcript?.availableLanguages ?? [];
  const canTranslate = translation.supported && transcript?.status === 'ok' && segments.length > 0;

  return (
    <div className="flex h-full flex-col">
      <div className="shrink-0 space-y-1.5 border-b border-[var(--tm-border)] px-2.5 py-2">
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <svg
              aria-hidden="true"
              viewBox="0 0 16 16"
              className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--tm-text-muted)]"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            >
              <circle cx="7" cy="7" r="4.2" />
              <path d="m10.5 10.5 3 3" strokeLinecap="round" />
            </svg>
            <input
              type="search"
              value={rawQuery}
              onChange={(event) => setRawQuery(event.target.value)}
              placeholder="Cari transkrip…"
              aria-label="Cari transkrip"
              className="h-7 w-full rounded border border-[var(--tm-border)] bg-[var(--tm-surface-card)] pl-7 pr-2 text-[13px] outline-none placeholder:text-[var(--tm-text-muted)] focus:border-blue-500"
            />
          </div>

          <button
            type="button"
            onClick={() => setAutoFollow((value) => !value)}
            aria-pressed={autoFollow}
            aria-label={`Ikuti pemutaran: ${autoFollow ? 'aktif' : 'nonaktif'}`}
            className={[
              'flex h-7 shrink-0 items-center gap-1 rounded border px-1.5 text-2xs transition-colors',
              autoFollow
                ? 'border-blue-500/40 bg-blue-500/10 text-blue-500'
                : 'border-[var(--tm-border)] text-[var(--tm-text-muted)] hover:text-[var(--tm-text)]',
            ].join(' ')}
          >
            <span
              aria-hidden="true"
              className={[
                'h-1.5 w-1.5 rounded-full',
                autoFollow ? 'bg-blue-500' : 'bg-[var(--tm-text-muted)]',
              ].join(' ')}
            />
            Auto
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {languages.length > 1 ? (
            <label className="flex min-w-0 flex-1 items-center gap-1.5 text-2xs text-[var(--tm-text-muted)]">
              <span className="sr-only">Bahasa transkrip</span>
              <select
                value={transcript?.language ?? language}
                onChange={(event) => onLanguageChange(event.target.value)}
                className="h-6 min-w-0 flex-1 rounded border border-[var(--tm-border)] bg-[var(--tm-surface-card)] px-1 text-2xs text-[var(--tm-text)] outline-none focus:border-blue-500"
              >
                {languages.map((track) => (
                  <option key={`${track.lang}-${track.isAutoGenerated ? 'asr' : 'man'}`} value={track.lang}>
                    {track.name || languageDisplayName(track.lang)}
                    {track.isAutoGenerated ? ' · otomatis' : ''}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {canTranslate ? (
            <>
              <button
                type="button"
                onClick={handleToggleTranslation}
                aria-pressed={translation.active}
                aria-label={
                  translation.active
                    ? `Matikan terjemahan ${languageDisplayName(translation.targetLanguage)}`
                    : `Terjemahkan transkrip ke ${languageDisplayName(translation.targetLanguage)}`
                }
                className={[
                  'flex h-6 shrink-0 items-center gap-1 rounded border px-1.5 text-2xs transition-colors',
                  translation.active
                    ? 'border-blue-500/40 bg-blue-500/10 text-blue-500'
                    : 'border-[var(--tm-border)] text-[var(--tm-text-muted)] hover:border-blue-500 hover:text-blue-500',
                ].join(' ')}
              >
                <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
                  <path d="M2 4h7M5.5 2.5V4M4 4c.4 2.2 1.8 3.8 4 4.5M7.5 4c-.5 2.6-2 4.7-4.5 6" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M9 13.5 11.5 7l2.5 6.5M9.8 11.6h3.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                {translation.active ? 'Terjemahan' : 'Terjemahkan'}
              </button>

              <select
                value={translation.targetLanguage}
                onChange={(event) => onTranslateTargetChange(event.target.value)}
                aria-label="Bahasa target terjemahan"
                className="h-6 shrink-0 rounded border border-[var(--tm-border)] bg-[var(--tm-surface-card)] px-1 text-2xs text-[var(--tm-text)] outline-none focus:border-blue-500"
              >
                {TARGET_LANGUAGES.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.label}
                  </option>
                ))}
              </select>
            </>
          ) : null}
        </div>

        {canTranslate ? <TranslateStatus controller={translation} onStart={translation.start} /> : null}

        {query ? (
          <p className="text-2xs text-[var(--tm-text-muted)]">
            {filtered.length} dari {segments.length} baris cocok
          </p>
        ) : null}
      </div>

      <div ref={scrollRef} className="tm-scroll min-h-0 flex-1 overflow-y-auto">
        {transcript?.status === 'ok' && filtered.length > 0 ? (
          <ul ref={listRef} className="py-1">
            {filtered.map((segment) => (
              <SegmentRow
                key={segment.id}
                segment={segment}
                active={segment.id === activeId}
                query={query}
                translatedText={translatedMap[segment.id]}
                onSeek={onSeek}
                onQuote={handleQuote}
              />
            ))}
          </ul>
        ) : null}

        {transcript?.status === 'ok' && filtered.length === 0 ? (
          <EmptyState
            title={query ? 'Tidak ada baris yang cocok' : 'Transkrip kosong'}
            body={
              query
                ? `Kata kunci "${query}" tidak ditemukan di transkrip video ini.`
                : 'Caption video ini tidak berisi teks yang bisa ditampilkan. Catatan manual tetap bisa dibuat.'
            }
            onRetry={query ? undefined : onRetry}
          />
        ) : null}

        {transcript?.status === 'no_captions' ? (
          <EmptyState
            title="Tanpa subtitle/caption"
            body={transcript.message}
            hint="Catatan ber-timestamp tetap bisa dibuat lewat tab Catatan."
          />
        ) : null}

        {transcript?.status === 'error' ? (
          <EmptyState title="Transkrip gagal dimuat" body={transcript.message} onRetry={onRetry} />
        ) : null}

        {!transcript && !loading ? (
          <EmptyState
            title="Belum ada transkrip"
            body="Buka video YouTube yang memiliki caption, lalu tekan Sinkronkan."
            onRetry={onRetry}
          />
        ) : null}
      </div>
    </div>
  );
}

function EmptyState({
  title,
  body,
  hint,
  onRetry,
}: {
  title: string;
  body: string;
  hint?: string;
  onRetry?: () => void;
}): React.JSX.Element {
  return (
    <div className="flex flex-col items-center gap-2 px-5 py-10 text-center">
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="h-8 w-8 text-[var(--tm-text-muted)]/60"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
      >
        <rect x="3" y="5" width="18" height="14" rx="2.5" />
        <path d="M7 10h10M7 14h6" strokeLinecap="round" />
      </svg>
      <p className="text-[13px] font-medium">{title}</p>
      <p className="max-w-[260px] text-2xs leading-relaxed text-[var(--tm-text-muted)]">{body}</p>
      {hint ? <p className="max-w-[260px] text-2xs text-[var(--tm-text-muted)]/80">{hint}</p> : null}
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-1 rounded border border-[var(--tm-border)] px-2.5 py-1 text-2xs text-[var(--tm-text)] transition-colors hover:border-blue-500 hover:text-blue-500"
        >
          Coba lagi
        </button>
      ) : null}
    </div>
  );
}
