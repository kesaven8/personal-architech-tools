import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Bookmark, CalendarDays, ExternalLink, FileCode2, Globe, Network, NotebookPen, Pencil, Plus, Radio, Trash2 } from 'lucide-react';
import { AppearanceSelect } from './appearance';
import { ApiError, request } from './model';
import { Brand, Dialog } from './navigation';
import { todayUrl, type Shortcut, type Shortcuts } from './workspace-model';

const tools = [
  { name: 'Diagrams', href: '/diagrams', Icon: Network, description: 'Draw system architecture and export it as a PNG.' },
  { name: 'Workspace', href: '/workspace', Icon: NotebookPen, description: 'Keep architecture notes, code, and diagrams in one page.' },
  { name: 'Today', href: todayUrl, Icon: CalendarDays, description: 'See unfinished tasks due today or overdue.' },
  { name: 'Bookmarks', href: '/bookmarks', Icon: Bookmark, description: 'Organize links in colored folders and preview saved pages.' },
  { name: 'API Client', href: '/api-client', Icon: Radio, description: 'Send REST requests, inspect responses, and save collections.' },
  { name: 'Text Editor', href: '/text-editor', Icon: FileCode2, description: 'Format code, clean up JSON, escape strings, and compare text.' },
];

type ShortcutDialog = { action: 'add' } | { action: 'edit' | 'remove'; item: Shortcut };

export function Dashboard() {
  const [data, setData] = useState<Shortcuts>();
  const [dialog, setDialog] = useState<ShortcutDialog>();
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    request<Shortcuts>('/api/shortcuts', 'GET', undefined, controller.signal).then(setData).catch((problem: Error) => {
      if (!controller.signal.aborted) setLoadError(problem.message);
    });
    return () => controller.abort();
  }, [version]);

  function show(next: ShortcutDialog) {
    setError('');
    setDialog(next);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dialog || !data || busy) return;
    const form = new FormData(event.currentTarget);
    const name = String(form.get('name') ?? '').trim();
    const url = String(form.get('url') ?? '').trim();
    const existing = dialog.action === 'add' ? undefined : dialog.item;
    if (existing && !data.shortcuts.some(item => item.id === existing.id)) {
      setError('This shortcut was already removed. Close this dialog to see the updated list.');
      return;
    }
    if (dialog.action !== 'remove' && !name) {
      setError('Enter a shortcut name.');
      return;
    }
    const shortcuts = dialog.action === 'remove'
      ? data.shortcuts.filter(item => item.id !== dialog.item.id)
      : dialog.action === 'edit'
        ? data.shortcuts.map(item => item.id === dialog.item.id ? { ...item, name, url } : item)
        : [...data.shortcuts, { id: crypto.randomUUID(), name, url }];
    setError('');
    setBusy(true);
    try {
      setData(await request('/api/shortcuts', 'PUT', { revision: data.revision, shortcuts }));
      setDialog(undefined);
    } catch (problem) {
      setError((problem as Error).message);
      if (problem instanceof ApiError && problem.status === 409) {
        try { setData(await request('/api/shortcuts')); }
        catch (refreshError) { setError((refreshError as Error).message); }
      }
    } finally {
      setBusy(false);
    }
  }

  const selected = dialog?.action === 'edit' || dialog?.action === 'remove' ? dialog.item : undefined;
  return <div className="system-notebook-shell">
    <header className="topbar"><Brand /><AppearanceSelect /></header>
    <main className="dashboard">
      <h1>Architecture tools</h1>
      <div className="tool-grid">
        {tools.map(({ name, href, Icon, description }) => <a key={name} className="tool-card" href={href}>
          <span className="tool-icon"><Icon size={23} strokeWidth={1.7} /></span>
          <span><strong>{name}</strong><span className="tool-description">{description}</span></span>
          <ArrowRight className="tool-arrow" size={19} aria-hidden="true" />
        </a>)}
      </div>
      <section className="shortcuts" aria-labelledby="shortcuts-heading">
        <div className="section-header">
          <h2 id="shortcuts-heading">Web shortcuts</h2>
          <button className="secondary" disabled={!data || data.shortcuts.length >= 100} onClick={() => show({ action: 'add' })}>
            <Plus size={16} /> Add shortcut
          </button>
        </div>
        {loadError ? <div className="inline-error" role="alert"><span>{loadError}</span>
          <button className="secondary" onClick={() => { setLoadError(''); setVersion(value => value + 1); }}>Retry</button>
        </div> : !data ? <p className="section-empty" role="status">Loading shortcuts…</p>
          : data.shortcuts.length === 0 ? <p className="section-empty">Add links to the web apps you use.</p>
            : <ul className="shortcut-list">
              {data.shortcuts.map(item => <li key={item.id}>
                <a className="shortcut-link" href={item.url} target="_blank" rel="noopener noreferrer">
                  <Globe size={19} aria-hidden="true" /><span><strong>{item.name}</strong>
                    <small>{new URL(item.url).host}</small></span><ExternalLink size={15} aria-label="Opens in a new tab" />
                </a>
                <button className="icon-button" title="Edit shortcut" aria-label={`Edit ${item.name}`} onClick={() => show({ action: 'edit', item })}><Pencil size={16} /></button>
                <button className="icon-button" title="Remove shortcut" aria-label={`Remove ${item.name}`} onClick={() => show({ action: 'remove', item })}><Trash2 size={16} /></button>
              </li>)}
            </ul>}
      </section>
    </main>
    {dialog && <Dialog title={dialog.action === 'remove' ? 'Remove shortcut' : dialog.action === 'edit' ? 'Edit shortcut' : 'Add shortcut'}
      onClose={() => { if (!busy) setDialog(undefined); }}>
      <form onSubmit={submit}>
        {dialog.action === 'remove' ? <p>Remove <strong>{selected?.name}</strong> from the dashboard?</p> : <>
          <label htmlFor="shortcut-name">Name</label>
          <input autoFocus id="shortcut-name" name="name" required maxLength={120} defaultValue={selected?.name} disabled={busy} />
          <label htmlFor="shortcut-url">URL</label>
          <input id="shortcut-url" name="url" type="url" required maxLength={2048} placeholder="https://…" defaultValue={selected?.url} disabled={busy} />
        </>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="secondary" disabled={busy} onClick={() => setDialog(undefined)}>Cancel</button>
          <button type="submit" className={dialog.action === 'remove' ? 'danger' : 'primary'} disabled={busy}>
            {dialog.action === 'remove' ? 'Remove shortcut' : 'Save shortcut'}
          </button>
        </div>
      </form>
    </Dialog>}
  </div>;
}
