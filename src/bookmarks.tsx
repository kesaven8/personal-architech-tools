import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { Bookmark as BookmarkIcon, ExternalLink, Eye, Folder, FolderPlus, Globe, Inbox, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { bookmarkColors, summaryAddress } from '../shared/bookmarks.mjs';
import { AppearanceSelect } from './appearance';
import { ApiError, request } from './model';
import { Brand, Dialog, HomeLink } from './navigation';
import './bookmarks.css';

type Color = keyof typeof bookmarkColors;
type Bookmark = { id: number; title: string; url: string; folderId: number | null; revision: number };
type BookmarkFolder = { id: number; name: string; color: Color; revision: number };
type Library = { folders: BookmarkFolder[]; bookmarks: Bookmark[] };
type Selection = 'all' | 'unfiled' | number;
type Summary = { title: string; description: string; image: string | null };
type CachedSummary = { url: string; summary: Summary };
type Editor = { mode: 'edit' | 'delete' } & (
  { kind: 'bookmark'; item?: Bookmark } | { kind: 'folder'; item?: BookmarkFolder }
);

const libraryUrl = '/api/library';
const colorOptions = Object.entries(bookmarkColors);

function FolderIcon({ color }: { color: Color }) {
  return <Folder className="bookmark-folder-icon" data-color={color} size={17} aria-hidden="true" />;
}

function BookmarkPreview({ item, folder, cache, onClose }: {
  item: Bookmark; folder?: BookmarkFolder; cache: Map<number, CachedSummary>; onClose: () => void;
}) {
  const saved = cache.get(item.id);
  const [summary, setSummary] = useState(saved?.url === item.url ? saved.summary : undefined);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function load() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    setError('');
    try {
      const result = await request<Summary>(`/api/bookmarks/${item.id}/preview`, 'POST', { url: item.url }, controller.signal);
      if (controller.signal.aborted) return;
      cache.set(item.id, { url: item.url, summary: result });
      setSummary(result);
    } catch (problem) {
      if (!controller.signal.aborted) setError((problem as Error).message);
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  return <Dialog title="Bookmark preview" onClose={onClose}>
    <div className="bookmark-preview">
      <h3>{item.title}</h3>
      <dl>
        <div><dt>Web address</dt><dd>{item.url}</dd></div>
        <div><dt>Folder</dt><dd>{folder?.name ?? 'Unfiled'}</dd></div>
      </dl>
      <section className="bookmark-summary" aria-label="Page summary" aria-live="polite">
        {summary ? <>
          {summary.image && <img src={summary.image} alt="" onError={event => { event.currentTarget.hidden = true; }} />}
          {summary.title && <h3>{summary.title}</h3>}
          {summary.description && <p>{summary.description}</p>}
          {!summary.title && !summary.description && !summary.image && <p>This page did not provide a summary.</p>}
        </> : summaryAddress(item.url) ? <>
          <p>Loading a page summary sends this address, including any query parameters, to Microlink.</p>
          <button type="button" className="secondary" disabled={loading} onClick={() => void load()}>
            {loading ? 'Loading summary…' : 'Load page summary'}
          </button>
        </> : <p>Page summaries are available for public web addresses.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </section>
    </div>
    <div className="dialog-actions">
      <a className="primary bookmark-open" href={item.url} target="_blank" rel="noopener noreferrer">
        Open bookmark <ExternalLink size={16} aria-hidden="true" />
      </a>
    </div>
  </Dialog>;
}

export function Bookmarks() {
  const [library, setLibrary] = useState<Library>();
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [selection, setSelection] = useState<Selection>('all');
  const [search, setSearch] = useState('');
  const [editor, setEditor] = useState<Editor>();
  const [preview, setPreview] = useState<Bookmark>();
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState<Editor>();
  const [busy, setBusy] = useState(false);
  const [color, setColor] = useState<Color>('violet');
  const [folderChoice, setFolderChoice] = useState('');
  const [status, setStatus] = useState('');
  const addButton = useRef<HTMLButtonElement>(null);
  const editorInput = useRef<HTMLInputElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const cache = useRef(new Map<number, CachedSummary>());
  const editorMode = editor?.mode;
  const editorKind = editor?.kind;

  useEffect(() => {
    const controller = new AbortController();
    request<Library>(libraryUrl, 'GET', undefined, controller.signal).then(setLibrary).catch((problem: Error) => {
      if (!controller.signal.aborted) setLoadError(problem.message);
    });
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    if (editorMode === 'edit') editorInput.current?.focus();
    if (editorMode === 'delete') cancelButton.current?.focus();
  }, [editorMode, editorKind]);

  function showEditor(next: Editor, event: MouseEvent<HTMLElement>) {
    trigger.current = event.currentTarget;
    setError('');
    setConflict(undefined);
    setColor(next.kind === 'folder' ? next.item?.color ?? 'violet' : 'violet');
    setFolderChoice(next.kind === 'bookmark'
      ? String(next.item ? next.item.folderId ?? '' : typeof selection === 'number' ? selection : '') : '');
    setEditor(next);
  }

  function dismissDialog() {
    setEditor(undefined);
    setPreview(undefined);
    const previous = trigger.current;
    requestAnimationFrame(() => (previous?.isConnected ? previous : addButton.current)?.focus());
  }

  function closeDialog() {
    if (!busy) dismissDialog();
  }

  async function reviewConflict(current: Editor) {
    const updated = await request<Library>(libraryUrl);
    setLibrary(updated);
    if (typeof selection === 'number' && !updated.folders.some(folder => folder.id === selection)) setSelection('all');
    if (current.kind === 'folder') {
      const latest = updated.folders.find(item => item.id === current.item?.id);
      if (latest && latest.revision !== current.item?.revision) setConflict({ ...current, item: latest });
    } else {
      const latest = updated.bookmarks.find(item => item.id === current.item?.id);
      if (latest && latest.revision !== current.item?.revision) setConflict({ ...current, item: latest });
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || !library || busy) return;
    const { kind, mode, item } = editor;
    const fields = new FormData(event.currentTarget);
    const base = kind === 'folder' ? '/api/bookmark-folders' : '/api/bookmarks';
    const method = mode === 'delete' ? 'DELETE' : item ? 'PUT' : 'POST';
    const values = mode === 'delete' ? {} : kind === 'folder'
      ? { name: fields.get('name'), color }
      : { title: fields.get('title'), url: fields.get('url'), folderId: folderChoice ? Number(folderChoice) : null };
    setBusy(true);
    setError('');
    setConflict(undefined);
    try {
      if (kind === 'folder') {
        const saved = await request<BookmarkFolder>(item ? `${base}/${item.id}` : base, method, { ...values, revision: item?.revision });
        const folders = library.folders.filter(folder => folder.id !== saved.id);
        if (mode === 'delete') {
          if (selection === saved.id) { setSelection('all'); setSearch(''); }
          setLibrary({ folders, bookmarks: library.bookmarks.map(bookmark => bookmark.folderId === saved.id
            ? { ...bookmark, folderId: null, revision: bookmark.revision + 1 } : bookmark) });
        } else {
          folders.push(saved);
          folders.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
          setLibrary({ ...library, folders });
        }
      } else {
        const saved = await request<Bookmark>(item ? `${base}/${item.id}` : base, method, { ...values, revision: item?.revision });
        const bookmarks = library.bookmarks.filter(bookmark => bookmark.id !== saved.id);
        if (mode !== 'delete') {
          bookmarks.push(saved);
          bookmarks.sort((a, b) => b.id - a.id);
        }
        if (mode === 'delete' || item?.url !== saved.url) cache.current.delete(saved.id);
        setLibrary({ ...library, bookmarks });
      }
      setStatus(`${kind === 'folder' ? 'Folder' : 'Bookmark'} ${mode === 'delete' ? 'deleted' : 'saved'}.`);
      dismissDialog();
    } catch (problem) {
      setError((problem as Error).message);
      if (problem instanceof ApiError && [404, 409].includes(problem.status)) {
        try { await reviewConflict(editor); }
        catch { /* Keep the draft and save error available. */ }
      }
    } finally {
      setBusy(false);
    }
  }

  const folders = library?.folders ?? [];
  const folderById = new Map(folders.map(folder => [folder.id, folder]));
  const counts = new Map<number | null, number>();
  for (const item of library?.bookmarks ?? []) counts.set(item.folderId, (counts.get(item.folderId) ?? 0) + 1);
  const activeFolder = typeof selection === 'number' ? folderById.get(selection) : undefined;
  const selectedId = selection === 'unfiled' ? null : selection;
  const query = search.trim().toLowerCase();
  const items = library?.bookmarks.filter(item => (selection === 'all' || item.folderId === selectedId)
    && (!query || item.title.toLowerCase().includes(query) || item.url.toLowerCase().includes(query))) ?? [];
  const selectedName = activeFolder?.name ?? (selection === 'unfiled' ? 'Unfiled' : 'All bookmarks');
  const action = editor?.mode === 'delete' ? 'Delete' : editor?.item ? 'Edit' : editor?.kind === 'folder' ? 'New' : 'Add';
  const editorBookmark = editor?.kind === 'bookmark' ? editor.item : undefined;
  const editorFolder = editor?.kind === 'folder' ? editor.item : undefined;

  function select(next: Selection) {
    setSelection(next);
    setSearch('');
  }

  return <div className="system-notebook-shell workspace-shell bookmark-shell">
    <header className="topbar workspace-topbar"><HomeLink /><Brand section="Bookmarks" /><AppearanceSelect /></header>
    <div className="notebook-layout">
      <aside className="page-sidebar" aria-labelledby="bookmark-folders-heading">
        <div className="section-header">
          <h2 id="bookmark-folders-heading">Folders</h2>
          <button className="toolbar-button" disabled={!library} onClick={event => showEditor({ kind: 'folder', mode: 'edit' }, event)}>
            <FolderPlus size={16} aria-hidden="true" /> New folder
          </button>
        </div>
        <nav className="page-list bookmark-collections" aria-label="Bookmark collections">
          <button className="toolbar-button" aria-pressed={selection === 'all'} onClick={() => select('all')}>
            <BookmarkIcon size={17} aria-hidden="true" /><span>All bookmarks</span>
            {library && <small aria-hidden="true">{library.bookmarks.length}</small>}
          </button>
          <button className="toolbar-button" aria-pressed={selection === 'unfiled'} onClick={() => select('unfiled')}>
            <Inbox size={17} aria-hidden="true" /><span>Unfiled</span>
            {library && <small aria-hidden="true">{counts.get(null) ?? 0}</small>}
          </button>
          {folders.map(folder => <div className="page-row" key={folder.id}>
            <button className="toolbar-button" aria-pressed={selection === folder.id} onClick={() => select(folder.id)}>
              <FolderIcon color={folder.color} /><span>{folder.name}</span><small aria-hidden="true">{counts.get(folder.id) ?? 0}</small>
            </button>
            <button className="icon-button" title="Edit folder" aria-label={`Edit folder ${folder.name}`}
              onClick={event => showEditor({ kind: 'folder', mode: 'edit', item: folder }, event)}><Pencil size={16} /></button>
          </div>)}
        </nav>
      </aside>
      <main className="bookmark-main">
        <div className="page-heading">
          <h1>{selectedName}</h1>
          <button className="primary" ref={addButton} disabled={!library} onClick={event => showEditor({ kind: 'bookmark', mode: 'edit' }, event)}>
            <Plus size={16} aria-hidden="true" /> Add bookmark
          </button>
        </div>
        <div className="bookmark-filters">
          <label className="search"><Search size={16} aria-hidden="true" />
            <input type="search" aria-label="Search bookmarks" placeholder="Search bookmarks" maxLength={200}
              value={search} disabled={!library} onChange={event => setSearch(event.target.value)} />
          </label>
          {library && <p className="bookmark-count" role="status">{items.length} {items.length === 1 ? 'bookmark' : 'bookmarks'}</p>}
        </div>
        <p className="visually-hidden" role="status">{status}</p>
        {loadError ? <div className="inline-error" role="alert"><span>{loadError}</span>
          <button className="secondary" onClick={() => { setLoadError(''); setAttempt(value => value + 1); }}>Retry</button></div>
          : !library ? <p className="section-empty" role="status">Loading bookmarks…</p>
            : !items.length ? <p className="section-empty bookmark-empty">{query ? 'No matching bookmarks.' : 'No bookmarks here yet.'}</p>
              : <ul className="bookmark-grid" aria-label={selectedName}>
                {items.map(item => {
                  const folder = item.folderId === null ? undefined : folderById.get(item.folderId);
                  return <li className="bookmark-card" key={item.id}>
                    <div className="bookmark-card-heading">
                      <span className="tool-icon"><Globe size={19} aria-hidden="true" /></span>
                      <div><h2>{item.title}</h2><p title={item.url}>{new URL(item.url).host}</p></div>
                    </div>
                    {selection === 'all' && <p className="bookmark-folder-label">
                      {folder ? <FolderIcon color={folder.color} /> : <Inbox size={17} aria-hidden="true" />}{folder?.name ?? 'Unfiled'}
                    </p>}
                    <div className="bookmark-card-actions">
                      <button className="secondary" aria-label={`Preview ${item.title}`} onClick={event => {
                        trigger.current = event.currentTarget; setPreview(item);
                      }}><Eye size={16} aria-hidden="true" /> Preview</button>
                      <span>
                        <a className="icon-button" href={item.url} target="_blank" rel="noopener noreferrer"
                          title="Open in a new tab" aria-label={`Open ${item.title} in a new tab`}><ExternalLink size={16} /></a>
                        <button className="icon-button" title="Edit bookmark" aria-label={`Edit ${item.title}`}
                          onClick={event => showEditor({ kind: 'bookmark', mode: 'edit', item }, event)}><Pencil size={16} /></button>
                        <button className="icon-button" title="Delete bookmark" aria-label={`Delete ${item.title}`}
                          onClick={event => showEditor({ kind: 'bookmark', mode: 'delete', item }, event)}><Trash2 size={16} /></button>
                      </span>
                    </div>
                  </li>;
                })}
              </ul>}
      </main>
    </div>
    {preview && <BookmarkPreview item={preview} folder={preview.folderId === null ? undefined : folderById.get(preview.folderId)}
      cache={cache.current} onClose={closeDialog} />}
    {editor && <Dialog title={`${action} ${editor.kind}`} onClose={closeDialog}>
      <form onSubmit={submit}>
        {editor.mode === 'delete' ? <>
          <p>Delete <strong>{editorFolder?.name ?? editorBookmark?.title}</strong>?</p>
          {editor.kind === 'folder' && <p>Bookmarks in this folder will move to Unfiled.</p>}
        </> : editor.kind === 'folder' ? <>
          <label htmlFor="bookmark-folder-name">Folder name</label>
          <input ref={editorInput} id="bookmark-folder-name" name="name" required maxLength={120} defaultValue={editorFolder?.name} />
          <label htmlFor="bookmark-folder-color">Folder color</label>
          <div className="bookmark-color-picker">
            <select id="bookmark-folder-color" value={color} onChange={event => setColor(event.target.value as Color)}>
              {colorOptions.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
            </select>
            <FolderIcon color={color} />
          </div>
        </> : <>
          <label htmlFor="bookmark-title">Bookmark title</label>
          <input ref={editorInput} id="bookmark-title" name="title" required maxLength={120} defaultValue={editorBookmark?.title} />
          <label htmlFor="bookmark-url">Web address</label>
          <input id="bookmark-url" name="url" required type="url" placeholder="https://…" maxLength={2048} defaultValue={editorBookmark?.url} />
          <label htmlFor="bookmark-folder">Folder</label>
          <select id="bookmark-folder" value={folderChoice} onChange={event => setFolderChoice(event.target.value)}>
            <option value="">Unfiled</option>
            {folderChoice && !folderById.has(Number(folderChoice)) && <option value={folderChoice}>Folder unavailable</option>}
            {folders.map(folder => <option value={folder.id} key={folder.id}>{folder.name}</option>)}
          </select>
        </>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {conflict?.item && <div className="bookmark-conflict">
          <p>Saved version: {conflict.kind === 'folder' && conflict.item
            ? `${conflict.item.name} · ${bookmarkColors[conflict.item.color]}`
            : conflict.kind === 'bookmark' && conflict.item
              ? `${conflict.item.title} · ${conflict.item.url} · ${conflict.item.folderId === null ? 'Unfiled' : folderById.get(conflict.item.folderId)?.name ?? 'Unfiled'}` : ''}</p>
          <button className="secondary" type="button" onClick={() => {
            setEditor(conflict); setConflict(undefined); setError('');
          }}>Use current version</button>
        </div>}
        <div className="dialog-actions bookmark-dialog-actions">
          {editor.mode === 'edit' && editorFolder && <button type="button" className="secondary bookmark-delete-folder" disabled={busy}
            onClick={() => { setError(''); setConflict(undefined); setEditor({ kind: 'folder', mode: 'delete', item: editorFolder }); }}>
            <Trash2 size={16} aria-hidden="true" /> Delete folder
          </button>}
          <button ref={cancelButton} type="button" className="secondary" disabled={busy} onClick={closeDialog}>Cancel</button>
          <button className={editor.mode === 'delete' ? 'danger' : 'primary'} type="submit" disabled={busy}>
            {editor.mode === 'delete' ? `Delete ${editor.kind}` : `Save ${editor.kind}`}
          </button>
        </div>
      </form>
    </Dialog>}
  </div>;
}
