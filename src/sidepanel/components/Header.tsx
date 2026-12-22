import type { VideoContext } from '../../lib/types';

interface HeaderProps {
  video: VideoContext | null;
  noteCount: number;
  onExport: () => void;
  onRefresh: () => void;
}

/** Header ringkas 44px: brand + judul video + aksi cepat (DESIGN.md §2). */
export default function Header({
  video,
  noteCount,
  onExport,
  onRefresh,
}: HeaderProps): React.JSX.Element {
  return (
    <header className="shrink-0 border-b border-[var(--tm-border)] px-3 pb-2 pt-2">
      <div className="flex h-7 items-center gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            aria-hidden="true"
            className="grid h-4 w-4 place-items-center rounded bg-blue-500 text-[9px] font-bold text-white"
          >
            T
          </span>
          <span className="truncate text-[13px] font-semibold tracking-tight">TubeMemo</span>
        </div>

        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={onRefresh}
            aria-label="Sinkronkan video aktif"
            title="Sinkronkan video aktif"
            className="grid h-6 w-6 place-items-center rounded text-[var(--tm-text-muted)] transition-colors hover:bg-[var(--tm-surface-card)] hover:text-[var(--tm-text)]"
          >
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M2.5 8a5.5 5.5 0 0 1 9.4-3.9M13.5 8a5.5 5.5 0 0 1-9.4 3.9" strokeLinecap="round" />
              <path d="M12 1.8v2.6h-2.6M4 14.2v-2.6h2.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>

          <button
            type="button"
            onClick={onExport}
            aria-label={`Buka tab ekspor${noteCount ? `, ${noteCount} catatan siap diekspor` : ''}`}
            className="rounded px-2 py-1 text-2xs font-medium text-blue-500 transition-colors hover:bg-blue-500/10"
          >
            Ekspor
          </button>
        </div>
      </div>

      <p
        className="mt-1 line-clamp-1 text-[13px] text-[var(--tm-text-muted)]"
        title={video?.title ?? undefined}
      >
        {video?.title ?? 'Belum ada video aktif'}
      </p>

      {video?.channel ? (
        <p className="line-clamp-1 text-2xs text-[var(--tm-text-muted)]/80">{video.channel}</p>
      ) : null}
    </header>
  );
}
