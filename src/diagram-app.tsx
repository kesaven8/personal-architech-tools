import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { AlertTriangle, Check, ChevronDown, Copy, Download, FilePlus2, FolderOpen, HardDrive, Layers3, Link2, LoaderCircle, Pencil, Plus, Trash2, X } from 'lucide-react';
import { AppearanceSelect } from './appearance';
import { exportDrawio } from './drawio-export';
import { Editor } from './editor';
import { PngExport } from './export';
import { api, type Content, type Diagram, type DiagramSummary, type IconAsset } from './model';
import { appName, Brand, Dialog, followLink, HomeLink } from './navigation';
import { useDiagramSession } from './session';
import { DiagramBacklinks } from './workspace-discovery';

type DialogState = { action: 'create' | 'rename' | 'delete' };
type ExportJob = { format: 'png'; content: Content; backgroundColor?: string } | { format: 'drawio' };

export function DiagramApp({ initialId }: { initialId?: string }) {
  const [list, setList] = useState<DiagramSummary[]>([]);
  const [catalog, setCatalog] = useState<IconAsset[]>([]);
  const [catalogError, setCatalogError] = useState(false);
  const [unreadable, setUnreadable] = useState<string[]>([]);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [menu, setMenu] = useState<'library' | 'export' | 'backlinks' | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState<ExportJob | null>(null);
  const menuRoot = useRef<HTMLElement>(null);
  const onSaved = useCallback((document: DiagramSummary) => {
    const { id, title, updatedAt, revision } = document;
    setList(previous => [{ id, title, updatedAt, revision }, ...previous.filter(item => item.id !== id)]);
  }, []);
  const { session, status, load, edit, flush, current } = useDiagramSession(onSaved);

  useEffect(() => {
    document.title = session ? `${session.document.title} · ${appName}` : `Diagrams · ${appName}`;
  }, [session?.document.title]);

  function select(diagram: Diagram | null) {
    load(diagram);
    window.history.replaceState(null, '', diagram ? `/diagrams/${diagram.id}` : '/diagrams');
  }

  const refresh = useCallback(async () => {
    try {
      const result = await api<{ diagrams: DiagramSummary[]; unreadable: string[] }>();
      setList(result.diagrams);
      setUnreadable(result.unreadable);
      return result.diagrams;
    } catch (problem) {
      setError((problem as Error).message);
      return [];
    }
  }, []);

  const refreshDiagrams = useCallback(() => { void refresh(); }, [refresh]);

  useEffect(() => {
    window.addEventListener('focus', refreshDiagrams);
    return () => window.removeEventListener('focus', refreshDiagrams);
  }, [refreshDiagrams]);

  useEffect(() => {
    let alive = true;
    void refresh().then(async diagrams => {
      const id = initialId ?? diagrams[0]?.id;
      if (!alive || !id || current()) return;
      try {
        const document = await api<Diagram>(`/${encodeURIComponent(id)}`);
        if (alive && !current()) select(document);
      } catch (problem) { if (alive) setError((problem as Error).message); }
    });
    void fetch('/generated/aws-catalog.json').then(response => {
      if (!response.ok) throw new Error('Could not load the catalog.');
      return response.json() as Promise<IconAsset[]>;
    }).then(icons => { if (alive) setCatalog(icons); }).catch(() => { if (alive) setCatalogError(true); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    function closeMenu(event: PointerEvent) {
      if (event.target instanceof Node && !menuRoot.current?.contains(event.target)) setMenu(null);
    }
    function escape(event: KeyboardEvent) { if (event.key === 'Escape') setMenu(null); }
    window.addEventListener('pointerdown', closeMenu);
    window.addEventListener('keydown', escape);
    return () => { window.removeEventListener('pointerdown', closeMenu); window.removeEventListener('keydown', escape); };
  }, []);

  async function run(operation: () => Promise<void>) {
    if (busy) return;
    setError('');
    setBusy(true);
    setMenu(null);
    try { await operation(); }
    catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  }

  async function open(id: string) {
    await run(async () => {
      if (!(await flush()) && !window.confirm('Your changes could not be saved. Leave this diagram and discard those edits?')) return;
      select(await api<Diagram>(`/${id}`));
    });
  }

  function duplicate() {
    const active = current();
    if (!active) return;
    void run(async () => {
      const copy = await api<Diagram>('', 'POST', { ...active.content, title: `${active.content.title.slice(0, 113).trimEnd()} copy` });
      await flush();
      onSaved(copy);
      select(copy);
    });
  }

  function submitDialog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = String(new FormData(event.currentTarget).get('title') ?? '').trim();
    const action = dialog?.action;
    if (action !== 'delete' && !title) return;
    void run(async () => {
      if (action === 'create') {
        if (!(await flush()) && !window.confirm('Your changes could not be saved. Create a new diagram and discard those edits?')) return;
        const diagram = await api<Diagram>('', 'POST', { title, style: 'handwritten', nodes: [], edges: [] });
        onSaved(diagram);
        select(diagram);
      } else if (action === 'rename') {
        const active = current();
        if (active && active.content.title !== title) edit({ ...active.content, title });
      } else if (action === 'delete') {
        if (!(await flush())) throw new Error('Resolve the save error before deleting this diagram.');
        const active = current();
        if (!active) return;
        await api(`/${active.document.id}`, 'DELETE', { revision: active.document.revision });
        select(null);
        setList(previous => previous.filter(item => item.id !== active.document.id));
        const next = list.find(item => item.id !== active.document.id);
        if (next) select(await api<Diagram>(`/${next.id}`));
      }
      setDialog(null);
    });
  }

  const exportDone = useCallback((problem?: Error) => {
    setJob(null);
    if (problem) setError(problem.message);
  }, []);

  function startExport(option: 'diagram' | 'white' | 'transparent' | 'drawio') {
    const active = current();
    if (job || !active?.content.nodes.length) return;
    setMenu(null);
    setError('');
    if (option === 'drawio') {
      setJob({ format: 'drawio' });
      void exportDrawio(active.content).then(() => exportDone(), (problem: unknown) => {
        exportDone(problem instanceof Error ? problem : new Error('The draw.io file could not be created.'));
      });
      return;
    }
    const backgroundColor = option === 'white' ? '#ffffff' : option === 'diagram' ? active.content.backgroundColor : undefined;
    setJob({ format: 'png', content: active.content, backgroundColor });
  }

  return <div className="app">
    <header className="topbar" ref={menuRoot}>
      <HomeLink onClick={event => followLink(event, async href => {
        if (await flush()) window.location.assign(href);
      })} />
      <Brand section="Diagrams" />
      <span className="top-divider" />
      <div className="menu-anchor library-anchor">
        <button className="toolbar-button library-button" aria-label="Diagrams" onClick={() => setMenu(menu === 'library' ? null : 'library')} aria-expanded={menu === 'library'}>
          <FolderOpen size={17} /><span>Diagrams</span><ChevronDown size={14} />
        </button>
        {menu === 'library' && <div className="menu library-menu">
          <div className="menu-label">Local diagrams</div>
          <button className="menu-option" onClick={() => { setMenu(null); setDialog({ action: 'create' }); }}><Plus size={16} /> New diagram</button>
          <div className="library-list">
            {list.length === 0 && <p className="panel-hint">No saved diagrams yet.</p>}
            {list.map(item => <button className="menu-option" key={item.id} onClick={() => void open(item.id)} disabled={busy}>
              <span>{item.title}</span>{item.id === session?.document.id && <Check size={15} />}
            </button>)}
          </div>
          {session && <div className="menu-bottom">
            <button className="menu-option" onClick={() => { setMenu(null); setDialog({ action: 'rename' }); }}><Pencil size={15} /> Rename diagram</button>
            <button className="menu-option" onClick={duplicate}><Copy size={15} /> Duplicate diagram</button>
            <button className="menu-option danger-text" onClick={() => { setMenu(null); setDialog({ action: 'delete' }); }}><Trash2 size={15} /> Delete diagram</button>
          </div>}
        </div>}
      </div>
      {session && <button className="diagram-title" title="Rename diagram" onClick={() => setDialog({ action: 'rename' })}><span>{session.content.title}</span><Pencil size={14} /></button>}
      <div className="top-actions">
        {session && <div className={`save-status ${status.phase}`} role="status" title={status.message}>
          {status.phase === 'saved' ? <Check size={16} /> : status.phase === 'saving' ? <LoaderCircle size={16} className="spinner" /> : <AlertTriangle size={16} />}
          <span>{status.phase === 'saved' ? 'Saved' : status.phase === 'saving' ? 'Saving' : 'Save failed'}</span>
          {status.phase === 'failed' && <button onClick={() => { void flush(); }}>Retry</button>}
        </div>}
        {session && <div className="menu-anchor">
          <button className="toolbar-button" title="Used in Workspace" aria-label="Used in Workspace"
            aria-expanded={menu === 'backlinks'} onClick={() => setMenu(menu === 'backlinks' ? null : 'backlinks')}>
            <Link2 size={17} />
          </button>
          {menu === 'backlinks' && <section className="menu export-menu backlinks-menu" aria-label="Workspace references">
            <h2 className="menu-label">Used in Workspace</h2>
            <DiagramBacklinks key={session.document.id} id={session.document.id} onNavigate={event => followLink(event, async href => {
              if (await flush()) window.location.assign(href);
            })} />
          </section>}
        </div>}
        <div className="menu-anchor">
          <button className="primary diagram-export-button" aria-label={job ? 'Exporting' : 'Export'}
            disabled={!session?.content.nodes.length || Boolean(job)} onClick={() => setMenu(menu === 'export' ? null : 'export')} aria-expanded={menu === 'export'}>
            {job ? <LoaderCircle size={17} className="spinner" /> : <Download size={17} />} <span>{job ? 'Exporting' : 'Export'}</span><ChevronDown size={14} />
          </button>
          {menu === 'export' && <div className="menu export-menu"><div className="menu-label">PNG background</div>
            {session?.content.backgroundColor && <button className="menu-option" onClick={() => startExport('diagram')}>
              <span className="color-swatch" style={{ backgroundColor: session.content.backgroundColor }} /> Diagram background
            </button>}
            <button className="menu-option" onClick={() => startExport('white')}><span className="color-swatch white" /> White</button>
            <button className="menu-option" onClick={() => startExport('transparent')}><span className="color-swatch transparent" /> Transparent</button>
            <div className="menu-bottom">
              <button className="menu-option" onClick={() => startExport('drawio')}><Download size={16} /> Draw.io (.drawio)</button>
            </div>
          </div>}
        </div>
        <AppearanceSelect />
      </div>
    </header>
    {status.phase === 'failed' && <div className="notice" role="alert"><AlertTriangle size={16} /><span>{status.message}</span></div>}
    {unreadable.length > 0 && <div className="notice" role="status"><AlertTriangle size={16} /><span>{unreadable.length} unreadable {unreadable.length === 1 ? 'file' : 'files'} in the diagrams folder.</span></div>}
    {error && !dialog && <div className="notice" role="alert"><AlertTriangle size={16} /><span>{error}</span><button className="icon-button" aria-label="Dismiss message" onClick={() => setError('')}><X size={16} /></button></div>}
    {session ? <Editor key={session.token} content={session.content} onEdit={edit} catalog={catalog} catalogError={catalogError}
      diagramId={session.document.id} diagrams={list} onRefreshDiagrams={refreshDiagrams} /> : <main className="workspace-home">
      <div className="welcome">
        <div className="welcome-art" aria-hidden="true"><span><Layers3 size={37} strokeWidth={1.5} /></span><i /><span><FolderOpen size={29} strokeWidth={1.6} /></span></div>
        <h1>Your diagram workspace</h1>
        <p>Map a system with simple shapes and AWS icons. Save your work locally and export it as PNG or draw.io.</p>
        <button className="primary" disabled={busy} onClick={() => { setError(''); setDialog({ action: 'create' }); }}><Plus size={18} /> New diagram</button>
        <span className="local-note"><HardDrive size={15} /> Saved on this computer</span>
      </div>
    </main>}
    {dialog && <Dialog title={dialog.action === 'create' ? 'New diagram' : dialog.action === 'rename' ? 'Rename diagram' : 'Delete diagram'} onClose={() => { if (!busy) { setDialog(null); setError(''); } }}>
      <form onSubmit={submitDialog}>
        {dialog.action === 'delete' ? <p>Delete <strong>{session?.content.title}</strong> from your local diagrams folder?</p> : <>
          <label htmlFor="diagram-name">Name</label><input id="diagram-name" name="title" required maxLength={120} autoFocus defaultValue={dialog.action === 'rename' ? session?.content.title : ''} placeholder="e.g. Payments architecture" />
        </>}
        {error && <p className="danger-text" role="alert">{error}</p>}
        <div className="dialog-actions"><button className="secondary" type="button" disabled={busy} onClick={() => { setDialog(null); setError(''); }}>Cancel</button>
          <button className={dialog.action === 'delete' ? 'danger' : 'primary'} type="submit" disabled={busy}>
            {dialog.action === 'create' && <FilePlus2 size={16} />}{dialog.action === 'create' ? 'Create diagram' : dialog.action === 'rename' ? 'Save name' : 'Delete diagram'}
          </button>
        </div>
      </form>
    </Dialog>}
    {job?.format === 'png' && <PngExport content={job.content} backgroundColor={job.backgroundColor} onDone={exportDone} />}
  </div>;
}

