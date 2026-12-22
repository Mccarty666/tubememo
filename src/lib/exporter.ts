/**
 * Generator ekspor lokal: Markdown, TXT, dan backup JSON.
 * 100% client-side; tidak ada upload jaringan (di luar scope Fase 1).
 */

import { buildTimestampUrl, fileDateStamp, formatTimestamp } from './time';
import type { StorageRoot, VideoRecord } from './types';

const safeFileName = (input: string): string =>
  (input || 'tubememo')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'tubememo';

/** Nama file ekspor, mis. `TubeMemo-Judul-Video-2026-12-22.md`. */
export function buildExportFileName(video: VideoRecord, extension: string): string {
  return `TubeMemo-${safeFileName(video.title)}-${fileDateStamp()}.${extension}`;
}

const escapeMarkdown = (input: string): string =>
  input.replace(/([\\`*_{}[\]()#+\-.!|>])/g, '\\$1');

/** Markdown rapi dengan link timestamp yang bisa diklik. */
export function toMarkdown(video: VideoRecord): string {
  const lines: string[] = [
    `# ${video.title || 'Catatan YouTube'}`,
    '',
    `**Channel:** ${video.channel || '—'}  `,
    `**Video:** ${video.url}`,
    `**Diekspor:** ${new Date().toLocaleString('id-ID')}`,
    '',
    '---',
    '',
  ];

  if (video.notes.length === 0) {
    lines.push('_Belum ada catatan untuk video ini._', '');
    return lines.join('\n');
  }

  for (const note of video.notes) {
    const stamp = `[${formatTimestamp(note.timestampSec)}](${buildTimestampUrl(video.videoId, note.timestampSec)})`;
    const tag = note.tag ? ` \`#${note.tag}\`` : '';
    lines.push(`## ${stamp}${tag}`, '');

    if (note.quote) {
      lines.push(`> ${escapeMarkdown(note.quote).replace(/\n/g, '\n> ')}`, '');
    }

    if (note.text.trim()) {
      lines.push(note.text.trim(), '');
    }

    lines.push('');
  }

  return lines.join('\n');
}

/** TXT polos untuk ditempel ke aplikasi lain. */
export function toPlainText(video: VideoRecord): string {
  const header = [
    video.title || 'Catatan YouTube',
    video.channel ? `Channel: ${video.channel}` : '',
    `Video: ${video.url}`,
    `Diekspor: ${new Date().toLocaleString('id-ID')}`,
    '',
  ]
    .filter((line) => line !== '')
    .join('\n');

  const body = video.notes
    .map((note) => {
      const parts = [`[${formatTimestamp(note.timestampSec)}]`];
      if (note.tag) parts.push(`#${note.tag}`);
      if (note.quote) parts.push(`"${note.quote}"`);
      parts.push(note.text.trim());
      return parts.filter(Boolean).join(' ');
    })
    .join('\n\n');

  return `${header}\n${body}\n`;
}

/** Backup seluruh penyimpanan lokal sebagai JSON. */
export function toBackupJson(root: StorageRoot): string {
  return JSON.stringify(root, null, 2);
}

/** Ciptakan unduhan dari string tanpa server. */
export function downloadTextFile(fileName: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Salin teks ke clipboard dengan fallback textarea. */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();

    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      textarea.remove();
    }
  }
}
