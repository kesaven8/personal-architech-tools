import { useEffect, useId, useRef, type MouseEvent, type ReactNode } from 'react';
import { Home, Layers3, X } from 'lucide-react';

export const appName = 'System Workbench';

export type LinkHandler = (event: MouseEvent<HTMLAnchorElement>) => void;

export function followLink(event: MouseEvent<HTMLAnchorElement>, leave: (href: string) => Promise<void>) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  void leave(event.currentTarget.href);
}

export function HomeLink({ onClick }: { onClick?: LinkHandler }) {
  return <a className="toolbar-button home-link" href="/" onClick={onClick} aria-label="Home" title="Home">
    <Home size={17} /><span>Home</span>
  </a>;
}

export function Brand({ section }: { section?: string }) {
  return <div className="brand"><span className="brand-icon"><Layers3 size={21} strokeWidth={2.15} /></span>
    <span>{appName} {section && <strong>{section}</strong>}</span>
  </div>;
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="dialog" aria-labelledby={titleId} onCancel={event => { event.preventDefault(); onClose(); }}>
    <div className="dialog-heading"><h2 id={titleId}>{title}</h2><button type="button" aria-label="Close dialog" className="icon-button" onClick={onClose}><X size={18} /></button></div>
    {children}
  </dialog>;
}
