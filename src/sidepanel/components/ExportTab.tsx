import { useMemo, useState } from 'react';

import {
  buildExportFileName,
  copyToClipboard,
  downloadTextFile,
  toBackupJson,
  toMarkdown,
  toPlainText,
} from '../../lib/exporter';
import * as storage from '../../lib/storage';
import { fileDateStamp } from '../../lib/time';
import type { Note, VideoContext } from '../../lib/types';

interface ExportTabProps {
  video: VideoContext | null;
  notes: Note[];
  onToast: (message: string) => void;
}

const buildRecord = (video: VideoContext | null, notes: Note[]) => ({
  videoId: video?.videoId ?? 'unknown',
  title: video?.title ?? 'Catatan YouTube',
  channel: video?.channel ?? '',
  url: video?.url ?? 'https://www.youtube.com',
  updatedAt: new Date().toISOString(),
  notes,
});

export default function ExportTab({ video, notes, onToast }: ExportTabProps): React.JSX.Element {
  const [busy, setBusy] = useState(false);

  const record = useMemo(() => buildRecord(video, notes), [notes, video]);
  const disabled = notes.length === 0;

  const handleMarkdown = (): void => {
    downloadTextFile(buildExportFileName(record, 'md'), toMarkdown(record), 'text/markdown');
    onToast('Markdown diunduh');
  };

  const handleCopy = async (): Promise<void> => {
    const copied = await copyToClipboard(toMarkdown(record));
    onToast(copied ? 'Tersalin sebagai Markdown' : 'Gagal menyalin');
  };

  const handleTxt = (): void => {
    downloadTextFile(buildExportFileName(record, 'txt'), toPlainText(record), 'text/plain');
    onToast('TXT diunduh');
  };

  const handleBackup = async (): Promise<void> => {
    setBusy(true);
    try {
      const root = await storage.getRoot();
      downloadTextFile(`TubeMemo-backup-${fileDateStamp()}.json`, toBackupJson(root), 'application/json');
      onToast('Backup JSON diunduh');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tm-scroll h-full overflow-y-auto p-2.5">
      <section className="rounded border border-[var(--tm-border)] bg-[var(--tm-surface-card)] p-2.5">
        <h2 className="text-[13px] font-medium">Ekspor catatan</h2>
        <p className="mt-0.5 text-2xs leading-relaxed text-[var(--tm-text-muted)]">
          {disabled
            ? 'Belum ada catatan untuk video ini.'
            : `${notes.length} catatan · ${record.title}`}
        </p>

        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={handleMarkdown}
            disabled={disabled}
            aria-label="Unduh catatan sebagai Markdown"
            className="rounded bg-blue-500 px-2 py-1.5 text-2xs font-medium text-white transition-colors hover:bg-blue-600 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Unduh .md
          </button>

          <button
            type="button"
            onClick={() => {
              void handleCopy();
            }}
            disabled={disabled}
            aria-label="Salin catatan sebagai Markdown"
            className="rounded border border-[var(--tm-border)] px-2 py-1.5 text-2xs transition-colors hover:border-blue-500 hover:text-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Salin Markdown
          </button>

          <button
            type="button"
            onClick={handleTxt}
            disabled={disabled}
            aria-label="Unduh catatan sebagai TXT"
            className="rounded border border-[var(--tm-border)] px-2 py-1.5 text-2xs transition-colors hover:border-blue-500 hover:text-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Unduh .txt
          </button>

          <button
            type="button"
            onClick={() => {
              void handleBackup();
            }}
            disabled={busy}
            aria-label="Unduh backup seluruh catatan sebagai JSON"
            className="rounded border border-[var(--tm-border)] px-2 py-1.5 text-2xs transition-colors hover:border-blue-500 hover:text-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Backup JSON
          </button>
        </div>
      </section>

      <p className="mt-2 px-1 text-2xs leading-relaxed text-[var(--tm-text-muted)]/70">
        Semua catatan diproses lokal di browser ini. Tidak ada data yang diunggah ke server.
      </p>
    </div>
  );
}
