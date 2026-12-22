/** Utilitas timestamp: detik <-> label JJ:MM:DD / MM:DD. */

const pad = (value: number, size = 2): string => String(Math.floor(value)).padStart(size, '0');

/** Format detik ke label yang nyaman dibaca (mis. "03:28", "1:02:07"). */
export function formatTimestamp(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;

  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(seconds)}`
    : `${pad(minutes)}:${pad(seconds)}`;
}

/** Ubah label "03:28" atau "1:02:07" menjadi detik. */
export function parseTimestamp(label: string): number {
  const parts = label
    .trim()
    .split(':')
    .map((part) => Number.parseInt(part, 10));

  if (parts.some((part) => !Number.isFinite(part) || part < 0)) return 0;

  return parts.reduce((acc, part) => acc * 60 + part, 0);
}

/** URL YouTube yang menunjuk detik tertentu. */
export function buildTimestampUrl(videoId: string, seconds: number): string {
  return `https://www.youtube.com/watch?v=${videoId}&t=${Math.max(0, Math.floor(seconds))}s`;
}

/** Kunci tanggal ISO untuk nama file ekspor. */
export function fileDateStamp(date = new Date()): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
