import type { TaskType } from '@holt/core';
import { type ReactNode, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import logoUrl from '../assets/logo.png';
import logoTileUrl from '../assets/logo-tile.png';
import { useToasts } from '../state';
import { GlassStage, GlassSurface, Wallpaper } from './glass';

/**
 * The otter curled into a spiral. The light theme shows it on a slate tile,
 * because its white body would vanish on a light background.
 */
export function Logo({ size = 32 }: { size?: number }) {
  return (
    <span className="logo" style={{ width: size, height: size }} aria-hidden="true">
      <img className="logo-dark" src={logoUrl} alt="" width={size} height={size} />
      <img className="logo-light" src={logoTileUrl} alt="" width={size} height={size} />
    </span>
  );
}

export function Button({
  children,
  kind = 'secondary',
  small = false,
  ...props
}: {
  children: ReactNode;
  kind?: 'primary' | 'secondary' | 'danger' | 'ghost';
  small?: boolean;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={`button ${kind}${small ? ' small' : ''}`} {...props}>
      <span className="button-label">{children}</span>
      <span className="glass-rim" aria-hidden="true" />
    </button>
  );
}

const TYPE_LABELS: Record<TaskType, string> = {
  feat: 'feat',
  fix: 'fix',
  chore: 'chore',
  refactor: 'refactor',
  doc: 'doc',
};

export function TypeBadge({ type }: { type: TaskType }) {
  return <span className={`badge type-${type}`}>{TYPE_LABELS[type]}</span>;
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: string }) {
  return <span className={`badge tone-${tone}`}>{children}</span>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <Logo size={36} />
      <strong>{title}</strong>
      {children && <div className="muted">{children}</div>}
    </div>
  );
}

export function ErrorBox({ error }: { error: { message: string; hint?: string | undefined } }) {
  return (
    <div className="error-box">
      <strong>{error.message}</strong>
      {error.hint && <div className="muted">{error.hint}</div>}
    </div>
  );
}

export function Modal({
  title,
  children,
  actions,
  onClose,
}: {
  title: string;
  children: ReactNode;
  actions: ReactNode;
  onClose(): void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Move focus into the dialog, and give it back to the opener on close.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    const first =
      dialog?.querySelector<HTMLElement>('input:not([type="hidden"]), textarea') ??
      dialog?.querySelector<HTMLElement>('button, [tabindex]:not([tabindex="-1"])');
    first?.focus();
    return () => opener?.focus?.();
  }, []);

  // The sheet covers the page with the wallpaper, so the dialog's glass
  // refracts exactly what is behind it.
  // Rendered on <body>, above the whole app (the sidebar included).
  return createPortal(
    <GlassStage
      className="modal-stage"
      colorful={document.documentElement.dataset.holtBackdrop !== 'neutral'}
      backdropKey="wallpaper"
      backdrop={<Wallpaper />}
    >
      {/* Escape (above) is the keyboard way to close; clicking outside is the mouse way. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: backdrop click mirrors Escape */}
      <div className="modal-backdrop" onMouseDown={onClose} role="presentation">
        <div
          ref={dialogRef}
          className="modal-frame"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <GlassSurface radius={24} className="modal" contentClassName="modal-content">
            <h2>{title}</h2>
            <div className="modal-body">{children}</div>
            <div className="modal-actions">{actions}</div>
          </GlassSurface>
        </div>
      </div>
    </GlassStage>,
    document.body,
  );
}

export function Toasts() {
  const { toasts, dismiss } = useToasts();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast ${toast.kind}`}>
          <div className="toast-title">{toast.title}</div>
          {toast.paths && toast.paths.length > 0 && (
            <ul className="toast-paths">
              {toast.paths.map((path) => (
                <li key={path}>{path}</li>
              ))}
            </ul>
          )}
          {toast.detail && <div className="toast-detail">{toast.detail}</div>}
          <button type="button" className="toast-close" onClick={() => dismiss(toast.id)}>
            ×
          </button>
        </div>
      ))}
    </div>
  );
}

/** Renders a changelog: `##`/`###` headings and `-` lists. No raw HTML. */
export function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let items: string[] = [];
  const flush = () => {
    if (items.length === 0) return;
    blocks.push(
      <ul key={`list-${blocks.length}`}>
        {items.map((item, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: static list
          <li key={index}>{item}</li>
        ))}
      </ul>,
    );
    items = [];
  };
  for (const line of text.split('\n')) {
    if (line.startsWith('- ')) {
      items.push(line.slice(2));
      continue;
    }
    flush();
    if (line.startsWith('### ')) blocks.push(<h4 key={blocks.length}>{line.slice(4)}</h4>);
    else if (line.startsWith('## ')) blocks.push(<h3 key={blocks.length}>{line.slice(3)}</h3>);
    else if (line.trim()) blocks.push(<p key={blocks.length}>{line}</p>);
  }
  flush();
  return <div className="markdown">{blocks}</div>;
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function timeAgo(iso: string): string {
  const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} d ago`;
  return formatDate(iso);
}

export const short = (hash: string) => hash.slice(0, 8);
