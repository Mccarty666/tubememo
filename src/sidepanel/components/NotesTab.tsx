import { useMemo, useState } from 'react';

import { formatTimestamp } from '../../lib/time';
import type { Note, VideoContext } from '../../lib/types';

interface NotesTabProps {
  notes: Note[];
  loading: boolean;
  video: VideoContext | null;
  currentTime: number;
  lockedTime: number | null;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  draft: string;
  onDraftChange: (value: string) => void;
  tag: string;
  onTagChange: (tag: string) => void;
  onLockTime: () => void;
  onSeek: (seconds: number) => void;
  onSave: () => void;
  onEdit: (noteId: string, patch: { text?: string; tag?: string }) => void;
  onTextChange: (noteId: string, text: string) => void;
  onDelete: (noteId: string) => void;
  onToast: (message: string) => void;
}

const TAG_SUGGESTIONS = ['penting', 'ide', 'review', 'tanya'] as const;

function NoteRow({
  note,
  onSeek,
  onTextChange,
  onTagChange,
  onDelete,
}: {
  note: Note;
  onSeek: (seconds: number) => void;
  onTextChange: (noteId: string, text: string) => void;
  onTagChange: (noteId: string, tag: string) => void;
  onDelete: (noteId: string) => void;
}): React.JSX.Element {
  const [editingTag, setEditingTag] = useState(false);

  return (
    <li className="group rounded border border-[var(--tm-border)] bg-[var(--tm-surface-card)] p-2.5">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onSeek(note.timestampSec)}
          aria-label={`Lompat ke ${note.label}`}
          className="rounded bg-blue-500/10 px-1.5 py-0.5 font-mono text-2xs tabular-nums text-blue-500 transition-colors hover:bg-blue-500/20"
        >
          {note.label}
        </button>

        {editingTag ? (
          <input
            autoFocus
            defaultValue={note.tag ?? ''}
            aria-label="Tag catatan"
            onBlur={(event) => {
              onTagChange(note.id, event.target.value.trim());
              setEditingTag(false);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
              if (event.key === 'Escape') setEditingTag(false);
            }}
            className="h-5 w-20 rounded border border-[var(--tm-border)] bg-transparent px-1 text-2xs outline-none focus:border-blue-500"
          />
        ) : (
          <button
            type="button"
            onClick={() => setEditingTag(true)}
            aria-label={note.tag ? `Ubah tag ${note.tag}` : 'Tambah tag'}
            className={[
              'rounded px-1 text-2xs transition-colors',
              note.tag
                ? 'text-blue-500/90 hover:bg-blue-500/10'
                : 'text-[var(--tm-text-muted)]/60 opacity-0 hover:bg-[var(--tm-surface)] focus-visible:opacity-100 group-hover:opacity-100',
            ].join(' ')}
          >
            {note.tag ? `#${note.tag}` : '+ tag'}
          </button>
        )}

        <button
          type="button"
          onClick={() => onDelete(note.id)}
          aria-label={`Hapus catatan di ${note.label}`}
          className="ml-auto rounded p-0.5 text-[var(--tm-text-muted)]/60 opacity-0 transition-colors hover:text-red-400 focus-visible:opacity-100 group-hover:opacity-100"
        >
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.4">
            <path d="M3 5h10M6.5 5V3.5h3V5M5 5l.6 8h4.8L11 5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>

      {note.quote ? (
        <blockquote className="mt-1.5 border-l-2 border-blue-500/30 pl-2 text-2xs italic leading-relaxed text-[var(--tm-text-muted)]">
          {note.quote}
        </blockquote>
      ) : null}

      <textarea
        value={note.text}
        onChange={(event) => onTextChange(note.id, event.target.value)}
        aria-label={`Isi catatan di ${note.label}`}
        rows={Math.min(6, Math.max(1, note.text.split('\n').length))}
        placeholder="Tulis catatan…"
        className="mt-1.5 w-full resize-none rounded bg-transparent p-1 text-[13px] leading-relaxed outline-none placeholder:text-[var(--tm-text-muted)]/60 focus:bg-[var(--tm-surface)]"
      />
    </li>
  );
}

export default function NotesTab({
  notes,
  loading,
  video,
  currentTime,
  lockedTime,
  inputRef,
  draft,
  onDraftChange,
  tag,
  onTagChange,
  onLockTime,
  onSeek,
  onSave,
  onEdit,
  onTextChange,
  onDelete,
  onToast,
}: NotesTabProps): React.JSX.Element {
  const grouped = useMemo(
    () => [...notes].sort((a, b) => a.timestampSec - b.timestampSec),
    [notes],
  );

  const stampSeconds = lockedTime ?? Math.floor(currentTime);
  const stampLabel = formatTimestamp(stampSeconds);

  return (
    <div className="flex h-full flex-col">
      <div className="tm-scroll min-h-0 flex-1 overflow-y-auto p-2.5">
        {!video ? (
          <p className="px-1 py-6 text-center text-2xs text-[var(--tm-text-muted)]">
            Buka video YouTube untuk mulai mencatat.
          </p>
        ) : null}

        {video && grouped.length === 0 && !loading ? (
          <div className="flex flex-col items-center gap-1.5 px-4 py-8 text-center">
            <p className="text-[13px] font-medium">Belum ada catatan</p>
            <p className="max-w-[240px] text-2xs leading-relaxed text-[var(--tm-text-muted)]">
              Tekan <kbd className="rounded border border-[var(--tm-border)] px-1">Alt</kbd> +{' '}
              <kbd className="rounded border border-[var(--tm-border)] px-1">N</kbd> atau tulis di kolom
              bawah untuk menangkap timestamp aktif.
            </p>
          </div>
        ) : null}

        {grouped.length > 0 ? (
          <>
            <div className="mb-1.5 flex items-center justify-between px-0.5">
              <span className="text-2xs font-medium uppercase tracking-wide text-[var(--tm-text-muted)]">
                {grouped.length} catatan
              </span>
              <button
                type="button"
                onClick={() => {
                  onLockTime();
                  onToast(`Timestamp dikunci di ${stampLabel}`);
                }}
                className="text-2xs text-blue-500 transition-colors hover:text-blue-400"
              >
                Kunci {stampLabel}
              </button>
            </div>

            <ul className="space-y-1.5">
              {grouped.map((note) => (
                <NoteRow
                  key={note.id}
                  note={note}
                  onSeek={onSeek}
                  onTextChange={onTextChange}
                  onTagChange={(noteId, tag) => onEdit(noteId, { tag })}
                  onDelete={(noteId) => onDelete(noteId)}
                />
              ))}
            </ul>
          </>
        ) : null}
      </div>

      <div className="shrink-0 border-t border-[var(--tm-border)] p-2.5">
        <div className="rounded border border-[var(--tm-border)] bg-[var(--tm-surface-card)] p-2">
          <div className="mb-1 flex items-center gap-1.5">
            <span
              className="rounded bg-blue-500/10 px-1.5 py-0.5 font-mono text-2xs tabular-nums text-blue-500"
              aria-live="polite"
            >
              {stampLabel}
            </span>
            {lockedTime !== null ? (
              <button
                type="button"
                onClick={() => {
                  onLockTime();
                  onToast('Timestamp diperbarui');
                }}
                className="rounded px-1 text-2xs text-[var(--tm-text-muted)] hover:text-[var(--tm-text)]"
              >
                perbarui
              </button>
            ) : (
              <span className="text-2xs text-[var(--tm-text-muted)]/70">mengikuti pemutaran</span>
            )}

            <span className="ml-auto text-2xs text-[var(--tm-text-muted)]/60">
              {draft.length > 0 ? `${draft.length} karakter` : 'Alt+N'}
            </span>
          </div>

          <textarea
            ref={inputRef}
            value={draft}
            onChange={(event) => {
              onDraftChange(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                onSave();
              }
            }}
            rows={2}
            placeholder={`Tambah catatan di ${stampLabel}…`}
            aria-label="Catatan cepat"
            className="w-full resize-none bg-transparent text-[13px] leading-relaxed outline-none placeholder:text-[var(--tm-text-muted)]/60"
          />

          <div className="mt-1 flex items-center gap-1">
            {TAG_SUGGESTIONS.slice(0, 3).map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => onTagChange(tag === suggestion ? '' : suggestion)}
                aria-pressed={tag === suggestion}
                className={[
                  'rounded px-1.5 py-0.5 text-2xs transition-colors',
                  tag === suggestion
                    ? 'bg-blue-500/15 text-blue-500'
                    : 'text-[var(--tm-text-muted)] hover:bg-[var(--tm-surface)]',
                ].join(' ')}
              >
                #{suggestion}
              </button>
            ))}

            <button
              type="button"
              onClick={onSave}
              disabled={!draft.trim() || !video}
              aria-label="Simpan catatan (Enter)"
              className="ml-auto rounded bg-blue-500 px-2.5 py-1 text-2xs font-medium text-white transition-colors hover:bg-blue-600 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Simpan ↵
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
