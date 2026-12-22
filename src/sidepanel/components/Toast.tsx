import { useEffect, useState } from 'react';

export interface ToastState {
  message: string;
  id: number;
}

/** Toast singkat 1,8 detik (DESIGN.md §6). */
export function Toast({ toast }: { toast: ToastState | null }): React.JSX.Element | null {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!toast) {
      setVisible(false);
      return;
    }

    setVisible(true);
    const timer = setTimeout(() => setVisible(false), 1800);
    return () => clearTimeout(timer);
  }, [toast]);

  if (!toast) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={[
        'pointer-events-none fixed inset-x-4 bottom-20 z-50 flex justify-center transition-opacity duration-200',
        visible ? 'opacity-100' : 'opacity-0',
      ].join(' ')}
    >
      <span className="rounded-full bg-slate-900/90 px-3 py-1.5 text-2xs text-slate-100 shadow-lg ring-1 ring-white/10 dark:bg-slate-100/95 dark:text-slate-900">
        {toast.message}
      </span>
    </div>
  );
}
