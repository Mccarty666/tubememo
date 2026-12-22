import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import Header from './components/Header';
import TranscriptTab from './components/TranscriptTab';
import NotesTab from './components/NotesTab';
import ExportTab from './components/ExportTab';
import { Toast, type ToastState } from './components/Toast';
import { useSession } from './useSession';
import type { TabId } from '../lib/types';

const TABS: ReadonlyArray<{ id: TabId; label: string }> = [
  { id: 'transcript', label: 'Transkrip' },
  { id: 'notes', label: 'Catatan' },
  { id: 'export', label: 'Ekspor' },
];

export default function App(): React.JSX.Element {
  const session = useSession();
  const [tab, setTab] = useState<TabId>('transcript');
  const [toast, setToast] = useState<ToastState | null>(null);
  const [draft, setDraft] = useState('');
  const [draftTag, setDraftTag] = useState('');
  const [lockedTime, setLockedTime] = useState<number | null>(null);

  const quickInputRef = useRef<HTMLTextAreaElement | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string) => {
    setToast({ message, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    if (toastTimer.current) clearTimeout(toastTimer.current);

    toastTimer.current = setTimeout(() => setToast(null), 1800);
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, [toast]);

  const captureTime = useCallback((): number => {
    if (lockedTime !== null) return lockedTime;
    return Math.floor(session.currentTime);
  }, [lockedTime, session.currentTime]);

  const focusQuickNote = useCallback(() => {
    setLockedTime(Math.floor(session.currentTime));
    setTab('notes');
    requestAnimationFrame(() => {
      quickInputRef.current?.focus();
      quickInputRef.current?.scrollIntoView({ block: 'nearest' });
    });
  }, [session.currentTime]);

  const saveDraft = useCallback(async () => {
    const text = draft.trim();
    if (!text) {
      setDraft('');
      return;
    }

    const seconds = captureTime();
    const note = await session.addNote({
      text,
      timestampSec: seconds,
      ...(draftTag ? { tag: draftTag } : {}),
    });
    setDraft('');
    setDraftTag('');
    setLockedTime(null);
    showToast(note ? `Tersimpan di ${note.label}` : 'Catatan tidak tersimpan');
  }, [captureTime, draft, draftTag, session, showToast]);

  const quoteLine = useCallback(
    async (segmentText: string, startSec: number) => {
      const note = await session.addNote({
        text: '',
        timestampSec: startSec,
        quote: segmentText,
      });

      showToast(note ? `Kutipan disematkan di ${note.label}` : 'Kutipan gagal disimpan');
      return note;
    },
    [session, showToast],
  );

  // Alt + N: kunci timestamp aktif dan fokus ke input catatan.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key.toLowerCase() !== 'n') return;

      event.preventDefault();
      focusQuickNote();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [focusQuickNote]);

  const tabCounts = useMemo(
    () => ({ transcript: 0, notes: session.notes.length, export: 0 }) satisfies Record<TabId, number>,
    [session.notes.length],
  );

  return (
    <div className="flex h-full min-w-[320px] flex-col bg-[var(--tm-surface)] text-[var(--tm-text)]">
      <Header
        video={session.video}
        noteCount={session.notes.length}
        onExport={() => setTab('export')}
        onRefresh={() => {
          void session.refresh();
          showToast('Menyinkronkan video…');
        }}
      />

      <nav
        className="flex h-9 shrink-0 items-stretch border-b border-[var(--tm-border)]"
        role="tablist"
        aria-label="Bagian TubeMemo"
      >
        {TABS.map((item) => {
          const selected = tab === item.id;
          const count = tabCounts[item.id];

          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-label={`${item.label}${count ? `, ${count} item` : ''}`}
              onClick={() => setTab(item.id)}
              className={[
                'relative flex-1 text-[13px] transition-colors',
                selected
                  ? 'font-medium text-blue-500'
                  : 'text-[var(--tm-text-muted)] hover:text-[var(--tm-text)]',
              ].join(' ')}
            >
              {item.label}
              {count > 0 ? <span className="ml-1 text-2xs tabular-nums">({count})</span> : null}
              {selected ? (
                <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-t bg-blue-500" />
              ) : null}
            </button>
          );
        })}
      </nav>

      <main className="min-h-0 flex-1">
        {tab === 'transcript' ? (
          <TranscriptTab
            key={session.video?.videoId ?? 'none'}
            transcript={session.transcript}
            loading={session.transcriptLoading}
            currentTime={session.currentTime}
            language={session.language}
            onLanguageChange={session.setLanguage}
            translateTarget={session.translateTarget}
            onTranslateTargetChange={session.setTranslateTarget}
            onSeek={(seconds) => {
              void session.seek(seconds);
            }}
            onQuote={(text, startSec) => {
              void quoteLine(text, startSec);
            }}
            onRetry={() => {
              session.retryTranscript();
            }}
          />
        ) : null}

        {tab === 'notes' ? (
          <NotesTab
            notes={session.notes}
            loading={session.transcriptLoading}
            video={session.video}
            currentTime={session.currentTime}
            lockedTime={lockedTime}
            inputRef={quickInputRef}
            draft={draft}
            onDraftChange={setDraft}
            tag={draftTag}
            onTagChange={setDraftTag}
            onLockTime={() => setLockedTime(Math.floor(session.currentTime))}
            onSeek={(seconds) => {
              void session.seek(seconds);
            }}
            onSave={saveDraft}
            onEdit={(noteId, patch) => {
              void session.editNote(noteId, patch);
            }}
            onTextChange={session.saveNoteText}
            onDelete={(noteId) => {
              void session.removeNote(noteId);
              showToast('Catatan dihapus');
            }}
            onToast={showToast}
          />
        ) : null}

        {tab === 'export' ? (
          <ExportTab video={session.video} notes={session.notes} onToast={showToast} />
        ) : null}
      </main>

      <Toast toast={toast} />
    </div>
  );
}
