import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle, Archive, ArchiveRestore, CalendarDays, Check, ChevronDown, ChevronRight, Ellipsis,
  FileText, Folder, FolderPlus, Library, LoaderCircle, Pencil, Plus, Printer, Search, Trash2,
} from 'lucide-react';
import { ApiError, api, type DiagramSummary } from './model';
import { AppearanceSelect } from './appearance';
import { appName, Brand, Dialog, followLink, HomeLink, type LinkHandler } from './navigation';
import { useDocumentSession } from './session';
import { blockTypes, createBlock, EditorBlock, type BlockChoice } from './workspace-blocks';
import { WorkspaceToday } from './workspace-today';
import { PageSearch, UnreadablePages } from './workspace-discovery';
import {
  pageFolders, pages, pageUrl, taskUrl, todayUrl, type Block, type Page, type PageContent, type PageFolder, type PagePlacement, type PageSummary,
} from './workspace-model';
import { maxPageBlocks } from '../shared/workspace.mjs';

type PageDialog = 'create' | 'rename' | 'delete' | 'reopen' | 'folder' | 'organize';
type DiagramPicker = { replace?: string };

function PickDiagram({ onChoose, onClose }: { onChoose: (id: string) => void; onClose: () => void }) {
  const [items, setItems] = useState<DiagramSummary[]>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const filtered = items?.filter(item => item.title.toLowerCase().includes(query.trim().toLowerCase())) ?? [];

  useEffect(() => {
    const controller = new AbortController();
    api<{ diagrams: DiagramSummary[] }>('', 'GET', undefined, controller.signal).then(result => setItems(result.diagrams))
      .catch((problem: Error) => { if (!controller.signal.aborted) setError(problem.message); });
    return () => controller.abort();
  }, [attempt]);

  return <Dialog title="Choose a saved diagram" onClose={onClose}>
    {error ? <div className="inline-error" role="alert"><span>{error}</span>
      <button className="secondary" onClick={() => { setError(''); setAttempt(value => value + 1); }}>Retry</button></div>
      : !items ? <p role="status">Loading diagrams…</p>
        : !items.length ? <p>Create and save a diagram in Diagrams to add it here.</p> : <>
          <input aria-label="Search diagrams" placeholder="Search diagrams" autoFocus value={query}
            aria-controls="diagram-options" aria-activedescendant={filtered[selected] ? `diagram-option-${selected}` : undefined}
            onChange={event => { setQuery(event.target.value); setSelected(0); }}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing || !filtered.length) return;
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                setSelected((selected + (event.key === 'ArrowDown' ? 1 : -1) + filtered.length) % filtered.length);
              } else if (event.key === 'Enter') {
                event.preventDefault();
                onChoose(filtered[selected].id);
              }
            }} />
          <div className="diagram-picker" id="diagram-options" role="listbox" aria-label="Saved diagrams">
            {filtered.map((item, index) => <button key={item.id} className="menu-option" id={`diagram-option-${index}`}
              role="option" aria-selected={index === selected} onClick={() => onChoose(item.id)}>{item.title}</button>)}
            {!filtered.length && <p className="panel-hint">No matching diagrams.</p>}
          </div>
        </>}
    <div className="dialog-actions"><button className="secondary" onClick={onClose}>Cancel</button></div>
  </Dialog>;
}

const dialogTitles = {
  create: 'New page', rename: 'Rename page', delete: 'Delete page', reopen: 'Reopen saved page',
  folder: 'New folder', organize: 'Organize page',
};

type TemplateSection = string | { heading: string; block: 'code' };
const walkthroughName = 'Code walkthrough';
const walkthroughHeadings = ['What it does', 'How it works', 'Questions to verify'];

const pageTemplates: { name: string; sections: TemplateSection[] }[] = [
  { name: 'Blank', sections: [] },
  { name: 'Architecture Decision Record', sections: ['Context', 'Options considered', 'Decision', 'Consequences'] },
  { name: 'Design review', sections: ['Goals', 'Proposed design', 'Risks', 'Open questions', 'Follow-ups'] },
  { name: 'Runbook', sections: ['Symptoms', 'Diagnosis', 'Recovery', 'Verification', 'Escalation'] },
  { name: walkthroughName, sections: [
    'Source', { heading: 'Code snippet', block: 'code' }, ...walkthroughHeadings,
  ] },
];

function originalWalkthrough(blocks: Block[]): PageContent['walkthrough'] {
  const [sourceHeading, source, snippetHeading, snippet] = blocks;
  if (sourceHeading?.type !== 'heading' || sourceHeading.level !== 2 || sourceHeading.text !== 'Source' ||
    source?.type !== 'paragraph' || snippetHeading?.type !== 'heading' || snippetHeading.level !== 2 ||
    snippetHeading.text !== 'Code snippet' || snippet?.type !== 'code') return;

  let nextHeading = 0;
  for (const block of blocks.slice(4)) {
    if (block.type === 'heading' && block.level === 2 && block.text === walkthroughHeadings[nextHeading]) nextHeading++;
  }
  if (nextHeading === walkthroughHeadings.length) return { sourceId: source.id, snippetId: snippet.id };
}

function focusPageBlock(id: string, align: ScrollLogicalPosition) {
  const block = document.getElementById(`block-${id}`);
  if (!block) return false;
  const input = block.querySelector<HTMLElement>('[data-block-input]') ?? block.querySelector<HTMLElement>('input, textarea, a, .cm-content');
  input?.focus({ preventScroll: true });
  block.scrollIntoView({ block: align });
  return true;
}

export function Workspace({ initialId }: { initialId?: string }) {
  const showToday = !initialId && new URLSearchParams(window.location.search).get('view') === 'today';
  const [list, setList] = useState<PageSummary[]>();
  const [folders, setFolders] = useState<PageFolder[]>([]);
  const [archiveView, setArchiveView] = useState(false);
  const [collapsedFolders, setCollapsedFolders] = useState<string[]>([]);
  const [unreadable, setUnreadable] = useState(0);
  const [listError, setListError] = useState('');
  const [pageError, setPageError] = useState('');
  const [listAttempt, setListAttempt] = useState(0);
  const [pageAttempt, setPageAttempt] = useState(0);
  const [search, setSearch] = useState('');
  const [pagesOpen, setPagesOpen] = useState(false);
  const [dialog, setDialog] = useState<PageDialog>();
  const [target, setTarget] = useState<PageSummary>();
  const [createFolderId, setCreateFolderId] = useState('');
  const [picker, setPicker] = useState<DiagramPicker>();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const actionPending = useRef(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const pagesButton = useRef<HTMLButtonElement>(null);
  const pagesPanel = useRef<HTMLElement>(null);
  const pageEditor = useRef<HTMLFieldSetElement>(null);
  const backToCodeButton = useRef<HTMLButtonElement>(null);
  const [notesScroll, setNotesScroll] = useState<number>();
  const [focusBlock, setFocusBlock] = useState<{ id: string; start?: number }>();
  const [trailingId, setTrailingId] = useState(() => crypto.randomUUID());
  const onSaved = useCallback(({ id, title, updatedAt, revision, folderId, archived }: Page) => {
    setList(previous => previous && [{ id, title, updatedAt, revision, folderId, archived }, ...previous.filter(page => page.id !== id)]);
  }, []);
  const { session, status, load, edit, flush, current } = useDocumentSession<PageContent, Page>(pages.save, onSaved);

  useEffect(() => {
    const controller = new AbortController();
    pages.list(controller.signal).then(result => {
      if (!controller.signal.aborted) {
        setList(result.pages);
        setFolders(result.folders);
        setUnreadable(result.unreadable);
        setListError('');
      }
    })
      .catch((problem: Error) => { if (!controller.signal.aborted) setListError(problem.message); });
    return () => controller.abort();
  }, [listAttempt]);

  useEffect(() => {
    function refreshRestoredList(event: PageTransitionEvent) {
      if (event.persisted) setListAttempt(attempt => attempt + 1);
    }
    window.addEventListener('pageshow', refreshRestoredList);
    return () => window.removeEventListener('pageshow', refreshRestoredList);
  }, []);

  useEffect(() => {
    if (!initialId) return;
    const controller = new AbortController();
    pages.get(initialId, controller.signal).then(page => { if (!controller.signal.aborted) load(page); })
      .catch((problem: Error) => { if (!controller.signal.aborted) setPageError(problem.message); });
    return () => controller.abort();
  }, [initialId, pageAttempt]);

  useEffect(() => {
    document.title = `${session?.document.title ?? (showToday ? 'Today' : 'Workspace')} · ${appName}`;
  }, [session?.document.title, showToday]);

  useEffect(() => {
    if (!focusBlock) return;
    const input = document.getElementById(`block-${focusBlock.id}`)?.querySelector<HTMLElement>('[data-block-input]');
    (input ?? addButton.current)?.focus();
    if (focusBlock.start !== undefined && (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) {
      input.setSelectionRange(focusBlock.start, focusBlock.start);
    }
    setFocusBlock(undefined);
  }, [focusBlock]);

  useEffect(() => {
    if (!session) return;
    function focusLinkedBlock() {
      const hash = window.location.hash;
      return hash.startsWith('#block-') && focusPageBlock(hash.slice('#block-'.length), 'center');
    }
    if (!focusLinkedBlock() && document.activeElement === document.body) {
      const last = Array.from(pageEditor.current?.querySelectorAll<HTMLTextAreaElement>('.paragraph-editor textarea') ?? []).at(-1);
      last?.focus({ preventScroll: true });
      last?.setSelectionRange(last.value.length, last.value.length);
    }
    window.addEventListener('hashchange', focusLinkedBlock);
    return () => window.removeEventListener('hashchange', focusLinkedBlock);
  }, [session?.token]);

  useEffect(() => {
    if (!pagesOpen) return;
    pagesPanel.current?.querySelector('input')?.focus();
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Element && !event.target.closest('dialog') &&
          !pagesPanel.current?.contains(event.target) && !pagesButton.current?.contains(event.target)) {
        setPagesOpen(false);
      }
    }
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [pagesOpen]);

  async function run(operation: () => Promise<void>) {
    if (actionPending.current) return;
    actionPending.current = true;
    setBusy(true);
    setError('');
    try { await operation(); }
    catch (problem) { setError((problem as Error).message); }
    finally {
      actionPending.current = false;
      setBusy(false);
    }
  }

  const navigate: LinkHandler = event => followLink(event, async href => {
    if (href === window.location.href) {
      if (window.location.hash.startsWith('#block-')) {
        setPagesOpen(false);
        window.dispatchEvent(new Event('hashchange'));
      }
      return;
    }
    setPagesOpen(false);
    await run(async () => { if (await flush()) window.location.assign(href); });
  });

  function show(action: PageDialog, page?: PageSummary) {
    setError('');
    setTarget(page);
    setDialog(action);
  }

  function showCreate(folderId = '') {
    setCreateFolderId(folderId);
    show('create');
  }

  const selectedPage = target?.id === session?.document.id ? session?.document : list?.find(page => page.id === target?.id) ?? target;

  async function pageForAction() {
    if (!selectedPage) throw new Error('Page not found.');
    if (selectedPage.id !== current()?.document.id) return selectedPage;
    if (!(await flush())) throw new Error('Resolve the current page’s save error first.');
    return current()!.document;
  }

  async function organizePage(placement: PagePlacement) {
    const page = await pageForAction();
    const updated = await pages.organize(page, placement);
    if (page.id === current()?.document.id) load(updated);
    onSaved(updated);
    if ('folderId' in placement && placement.folderId) {
      setCollapsedFolders(previous => previous.filter(id => id !== placement.folderId));
    }
  }

  function changeFolderArchive(folder: PageFolder) {
    void run(async () => {
      const updated = await pageFolders.archive(folder);
      setFolders(previous => previous.map(item => item.id === updated.id ? updated : item));
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const action = dialog;
    const form = new FormData(event.currentTarget);
    const title = String(form.get('title') ?? '').trim();
    const folderId = String(form.get('folderId') ?? '') || null;
    if ((action === 'create' || action === 'rename' || action === 'folder') && !title) {
      setError(action === 'folder' ? 'Enter a folder name.' : 'Enter a page title.');
      return;
    }
    void run(async () => {
      if (action === 'create') {
        if (!(await flush())) throw new Error('Resolve the current page’s save error first.');
        const template = pageTemplates.find(item => item.name === form.get('template'));
        const blocks = template?.sections.flatMap<Block>(section => {
          const text = typeof section === 'string' ? section : section.heading;
          const bodyType = typeof section === 'string' ? 'paragraph' : section.block;
          return [{ id: crypto.randomUUID(), type: 'heading', level: 2, text }, createBlock(bodyType)];
        }) ?? [];
        const walkthrough = template?.name === walkthroughName ? originalWalkthrough(blocks) : undefined;
        const page = await pages.create({ title, blocks, folderId, walkthrough });
        window.location.assign(walkthrough ? taskUrl(page.id, walkthrough.sourceId) : pageUrl(page.id));
      } else if (action === 'folder') {
        const folder = await pageFolders.create(title);
        setFolders(previous => [...previous, folder]);
        setArchiveView(false);
        setSearch('');
      } else if (action === 'organize') {
        if (folderId !== selectedPage?.folderId) await organizePage({ folderId });
      } else if (action === 'rename') {
        const active = current();
        if (active && title !== active.content.title) edit({ ...active.content, title });
      } else if (action === 'delete') {
        const page = await pageForAction();
        await pages.remove(page);
        setList(previous => previous?.filter(item => item.id !== page.id));
        if (page.id === current()?.document.id) {
          load(null);
          window.location.assign('/workspace');
        }
      } else if (action === 'reopen') {
        const active = current();
        if (!active) return;
        try {
          const page = await pages.get(active.document.id);
          load(page);
          onSaved(page);
        } catch (problem) {
          if (!(problem instanceof ApiError) || problem.status !== 404) throw problem;
          load(null);
          window.location.assign('/workspace');
        }
      }
      setDialog(undefined);
    });
  }

  function keepCopy() {
    void run(async () => {
      const active = current();
      if (!active) return;
      const title = `${active.content.title.slice(0, 113).trimEnd()} copy`;
      const copy = await pages.create({ ...active.content, title });
      load(copy);
      window.location.assign(pageUrl(copy.id));
    });
  }

  function changeBlocks(transform: (blocks: Block[]) => Block[]) {
    const active = current();
    if (!active || actionPending.current) return;
    const blocks = transform(active.content.blocks);
    if (blocks === active.content.blocks || blocks.length > maxPageBlocks) return;
    edit({ ...active.content, blocks });
  }

  function updateBlock(replacement: Block) {
    const isTrailing = replacement.id === trailingId;
    changeBlocks(blocks => isTrailing ? [...blocks, replacement] : blocks.map(block => block.id === replacement.id ? replacement : block));
    if (isTrailing) setTrailingId(crypto.randomUUID());
  }

  function splitBlock(id: string, start: number, end: number) {
    const active = current();
    if (!active || actionPending.current) return;
    const blocks = active.content.blocks;
    const index = blocks.findIndex(block => block.id === id);
    const block = blocks[index];
    if (block?.type !== 'paragraph' && block?.type !== 'heading') return;
    const remainder = block.text.slice(end);
    const next = blocks[index + 1];
    const beginning = { ...block, text: block.text.slice(0, start) };
    if (!remainder && next?.type === 'paragraph' && next.text === '') {
      if (beginning.text !== block.text) updateBlock(beginning);
      setFocusBlock({ id: next.id, start: 0 });
    } else if (blocks.length < maxPageBlocks) {
      const paragraph = { type: 'paragraph', id: crypto.randomUUID(), text: remainder } as const;
      changeBlocks(items => [...items.slice(0, index), beginning, paragraph, ...items.slice(index + 1)]);
      setFocusBlock({ id: paragraph.id, start: 0 });
    }
  }

  function addBlock(choice: BlockChoice, replace?: string, language?: string) {
    setAdding(false);
    if (choice === 'diagram') {
      setPicker({ replace });
      return;
    }
    const block = createBlock(choice, replace);
    if (block.type === 'code' && language) block.language = language;
    if (replace) updateBlock(block);
    else changeBlocks(blocks => [...blocks, block]);
    setFocusBlock({ id: block.id });
  }

  function continueAfter(id: string) {
    const active = current();
    if (!active) return;
    const blocks = active.content.blocks;
    const index = blocks.findIndex(block => block.id === id);
    if (index < 0) return;
    const next = blocks[index + 1];
    if (next?.type === 'paragraph') {
      setFocusBlock({ id: next.id, start: 0 });
    } else if (blocks.length < maxPageBlocks) {
      if (!next) setFocusBlock({ id: trailingId, start: 0 });
      else {
        const paragraph = createBlock('paragraph');
        changeBlocks(items => [...items.slice(0, index + 1), paragraph, ...items.slice(index + 1)]);
        setFocusBlock({ id: paragraph.id, start: 0 });
      }
    }
  }

  function pickDiagram(diagramId: string) {
    const replace = picker?.replace;
    const replacingDiagram = current()?.content.blocks.some(item => item.id === replace && item.type === 'diagram');
    const block: Block = { id: replace ?? crypto.randomUUID(), type: 'diagram', diagramId };
    if (replace) updateBlock(block);
    else changeBlocks(blocks => [...blocks, block]);
    setPicker(undefined);
    if (!replacingDiagram) continueAfter(block.id);
  }

  function moveBlock(id: string, direction: -1 | 1) {
    changeBlocks(blocks => {
      const from = blocks.findIndex(block => block.id === id);
      const to = from + direction;
      if (from < 0 || to < 0 || to >= blocks.length) return blocks;
      const updated = [...blocks];
      [updated[from], updated[to]] = [updated[to], updated[from]];
      return updated;
    });
  }

  const folderById = new Map(folders.map(folder => [folder.id, folder]));
  const activeFolders = folders.filter(folder => !folder.archived).sort((a, b) => a.title.localeCompare(b.title));
  const query = search.trim().toLocaleLowerCase();
  const groupedPages = new Map<string | null, PageSummary[]>();
  for (const page of list ?? []) {
    const folder = page.folderId ? folderById.get(page.folderId) : undefined;
    if ((page.archived || Boolean(folder?.archived)) !== archiveView) continue;
    const key = folder?.id ?? null;
    const group = groupedPages.get(key) ?? [];
    group.push(page);
    groupedPages.set(key, group);
  }
  const visibleFolders = folders.filter(folder =>
    groupedPages.has(folder.id) || folder.archived === archiveView
  ).sort((a, b) => a.title.localeCompare(b.title));
  const selectedFolder = selectedPage?.folderId ? folderById.get(selectedPage.folderId) : undefined;
  const currentFolderId = session?.document.folderId;
  const currentArchived = session?.document.archived || (currentFolderId && folderById.get(currentFolderId)?.archived);
  const conflict = status.code === 409 || status.code === 404;
  const savedBlocks = session?.content.blocks ?? [];
  const lastBlock = savedBlocks.at(-1);
  const hasTrailing = savedBlocks.length < maxPageBlocks && (lastBlock?.type !== 'paragraph' || lastBlock.text !== '');
  const editableBlocks = hasTrailing ? [...savedBlocks, createBlock('paragraph', trailingId)] : savedBlocks;
  const walkthrough = session?.content.walkthrough;
  const sourceIndex = walkthrough ? savedBlocks.findIndex(block => block.id === walkthrough.sourceId && block.type === 'paragraph') : -1;
  const snippetIndex = walkthrough ? savedBlocks.findIndex(block => block.id === walkthrough.snippetId && block.type === 'code') : -1;
  const useWalkthroughLayout = sourceIndex >= 0 && snippetIndex > sourceIndex;
  const upgrade = walkthrough ? undefined : originalWalkthrough(savedBlocks);

  function applyWalkthroughLayout() {
    const active = current();
    if (!active || !upgrade) return;
    edit({ ...active.content, walkthrough: upgrade });
    setFocusBlock({ id: upgrade.sourceId });
  }

  function renderBlock(block: Block, index: number) {
    return <EditorBlock key={block.id} block={block} index={index} count={savedBlocks.length}
      draft={block.id === trailingId} autoFocus={savedBlocks.length === 0} disabled={busy} onEdit={updateBlock}
      onMove={direction => moveBlock(block.id, direction)} onRemove={() => changeBlocks(blocks => blocks.filter(item => item.id !== block.id))}
      onSplit={(start, end) => splitBlock(block.id, start, end)}
      onConvert={(choice, language) => addBlock(choice, block.id, language)} onContinue={() => continueAfter(block.id)}
      onNavigate={navigate} onReplace={() => setPicker({ replace: block.id })}
      onGoToCode={useWalkthroughLayout && walkthrough && index === sourceIndex
        ? () => focusPageBlock(walkthrough.snippetId, 'nearest') : undefined} />;
  }

  const addBlockControl = <div className="add-block" onKeyDown={event => {
    if (event.key === 'Escape' && adding) { setAdding(false); addButton.current?.focus(); }
  }}>
    <button ref={addButton} className="toolbar-button" disabled={savedBlocks.length >= maxPageBlocks}
      aria-expanded={adding} onClick={() => setAdding(value => !value)}><Plus size={17} /> Add block</button>
    {adding && <div className="block-choices" role="group" aria-label="Block types">
      {blockTypes.map(([type, label]) => <button className="menu-option" key={type} onClick={() => addBlock(type)}>{label}</button>)}
    </div>}
  </div>;

  function renderPage(page: PageSummary) {
    return <div className="page-row" key={page.id}>
      <a href={pageUrl(page.id)} onClick={navigate} aria-current={page.id === initialId ? 'page' : undefined}>
        <FileText size={16} aria-hidden="true" /><span>{page.title}</span>
      </a>
      <button className="icon-button" type="button" disabled={busy} title="Organize page"
        aria-label={`Organize ${page.title}`} onClick={() => show('organize', page)}><Ellipsis size={16} /></button>
    </div>;
  }

  return <div className="system-notebook-shell workspace-shell">
    <header className="topbar workspace-topbar">
      <HomeLink onClick={navigate} /><Brand section="Workspace" />
      <a className="toolbar-button workspace-today-link" href={todayUrl} onClick={navigate} aria-label="Today" title="Today"
        aria-current={showToday ? 'page' : undefined}><CalendarDays size={16} aria-hidden="true" /><span>Today</span></a>
      {session && <>
        <button ref={pagesButton} className="toolbar-button pages-toggle" aria-controls="workspace-pages" aria-expanded={pagesOpen}
          onClick={() => setPagesOpen(open => !open)}><Library size={16} /> Pages</button>
        <div className="workspace-actions">
          <div className={`save-status workspace-status ${status.phase}`} role="status">
            {status.phase === 'saved' ? <><Check size={16} /><span>Saved</span></>
              : status.phase === 'saving' ? <><LoaderCircle size={16} className="spinner" /><span>Saving</span></>
                : <><AlertTriangle size={16} /><span>Save failed</span></>}
          </div>
          <button className="icon-button" disabled={busy} title="Rename page" aria-label="Rename page" onClick={() => show('rename')}><Pencil size={16} /></button>
          <button className="icon-button" disabled={busy || !list || Boolean(listError)} title="Organize page" aria-label="Organize page"
            onClick={() => show('organize', session.document)}><Ellipsis size={16} /></button>
          <button className="icon-button" disabled={busy} title="Delete page" aria-label="Delete page"
            onClick={() => show('delete', session.document)}><Trash2 size={16} /></button>
        </div>
      </>}
      <AppearanceSelect />
    </header>
    <div className={`notebook-layout${session ? ' is-document' : ''}`}>
      {(!session || pagesOpen) && <aside ref={pagesPanel} id="workspace-pages" className="page-sidebar" aria-labelledby="pages-heading"
        onKeyDown={event => {
          if (event.key === 'Escape' && pagesOpen && !dialog) {
            event.preventDefault();
            setPagesOpen(false);
            pagesButton.current?.focus();
          }
        }}>
        <div className="section-header"><h2 id="pages-heading">Pages</h2>
          <button className="toolbar-button" aria-pressed={archiveView} onClick={() => setArchiveView(view => !view)}>
            <Archive size={16} /> Archive
          </button>
        </div>
        {!archiveView && <div className="page-sidebar-actions">
          <button className="secondary" disabled={busy} onClick={() => showCreate()}><Plus size={16} /> New page</button>
          <button className="secondary" disabled={busy || !list || Boolean(listError)}
            onClick={() => show('folder')}><FolderPlus size={16} /> New folder</button>
        </div>}
        <label className="search"><Search size={16} aria-hidden="true" />
          <input maxLength={200} aria-label="Search pages" placeholder="Search pages" value={search} onChange={event => setSearch(event.target.value)} />
        </label>
        {!query && <UnreadablePages count={unreadable} />}
        {query ? <PageSearch key={`${archiveView}:${query}`} query={query} archived={archiveView} onNavigate={navigate} onFolder={id => {
          setCollapsedFolders(previous => previous.filter(item => item !== id));
          setSearch('');
          requestAnimationFrame(() => document.getElementById(`folder-toggle-${id}`)?.focus());
        }} />
          : listError ? <div className="sidebar-error" role="alert"><p>{listError}</p>
          <button className="toolbar-button" onClick={() => { setListError(''); setListAttempt(value => value + 1); }}>Retry pages</button>
        </div> : !list ? <p className="panel-hint" role="status">Loading pages…</p>
          : visibleFolders.length || groupedPages.size ? <nav aria-label={archiveView ? 'Archived pages' : 'Workspace pages'} className="page-list">
            {visibleFolders.map(folder => {
              const expanded = !collapsedFolders.includes(folder.id);
              const ArchiveIcon = folder.archived ? ArchiveRestore : Archive;
              const action = folder.archived ? 'Restore' : 'Archive';
              const children = groupedPages.get(folder.id) ?? [];
              return <div className="page-folder" key={folder.id}>
                <div className="page-row">
                  <button className="toolbar-button folder-toggle" id={`folder-toggle-${folder.id}`} aria-expanded={expanded} aria-controls={`folder-${folder.id}`}
                    onClick={() => setCollapsedFolders(previous =>
                      expanded ? [...previous, folder.id] : previous.filter(id => id !== folder.id)
                    )}>
                    {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    <Folder size={16} /><span>{folder.title}</span>
                  </button>
                  {!archiveView && !folder.archived && <button className="icon-button" type="button" disabled={busy}
                    title="Add page" aria-label={`Add page to ${folder.title}`}
                    onClick={() => showCreate(folder.id)}><Plus size={16} aria-hidden="true" /></button>}
                  {folder.archived === archiveView && <button className="icon-button" disabled={busy}
                    title={`${action} folder`} aria-label={`${action} folder ${folder.title}`}
                    onClick={() => changeFolderArchive(folder)}><ArchiveIcon size={16} /></button>}
                </div>
                <div id={`folder-${folder.id}`} className="folder-pages" hidden={!expanded}>
                  {children.length ? children.map(renderPage) : <p className="panel-hint">No pages</p>}
                </div>
              </div>;
            })}
            {groupedPages.get(null)?.map(renderPage)}
          </nav> : <p className="panel-hint">{archiveView ? 'Archive is empty.' : 'No saved pages yet.'}</p>}
      </aside>}
      {session && <div className="page-masthead" aria-hidden="true" />}
      <main className={`notebook-main${useWalkthroughLayout ? ' walkthrough-main' : ''}`}>
        {!dialog && error && <p className="form-error" role="alert">{error}</p>}
        {status.phase === 'failed' && <div className="save-error">
          <p role="alert">{status.message}</p>
          <div className="block-tools">
            {conflict ? <>
              <button className="secondary" disabled={busy} onClick={() => show('reopen')}>Reopen saved page</button>
              <button className="secondary" disabled={busy} onClick={keepCopy}>Keep edits as a new page</button>
            </> : <button className="secondary" disabled={busy} onClick={() => void flush()}>Retry</button>}
          </div>
        </div>}
        {session ? <article>
          <div className="page-heading">
            <h1>{session.content.title}</h1>
            {currentArchived && <span className="page-archived"><Archive size={16} /> Archived</span>}
          </div>
          {upgrade && <button type="button" className="secondary walkthrough-upgrade" disabled={busy}
            onClick={applyWalkthroughLayout}>Use walkthrough layout</button>}
          <fieldset ref={pageEditor} className="page-editor" disabled={busy} key={session.token}>
            <legend className="visually-hidden">Page blocks</legend>
            {useWalkthroughLayout && walkthrough ? <div className="walkthrough-layout">
              <div className="walkthrough-reference">
                {editableBlocks.slice(0, snippetIndex).map(renderBlock)}
                <div className="walkthrough-snippet" key={walkthrough.snippetId}>
                  {renderBlock(editableBlocks[snippetIndex], snippetIndex)}
                  {notesScroll !== undefined && <button type="button" className="toolbar-button walkthrough-mobile-jump"
                    onClick={() => {
                      const previousScroll = notesScroll;
                      setNotesScroll(undefined);
                      requestAnimationFrame(() => {
                        window.scrollTo({ top: previousScroll, behavior: 'instant' });
                        backToCodeButton.current?.focus({ preventScroll: true });
                      });
                    }}>Return to notes</button>}
                </div>
              </div>
              <div className="walkthrough-notes">
                <div className="walkthrough-notes-nav walkthrough-mobile-jump">
                  <button type="button" ref={backToCodeButton} className="toolbar-button" onClick={() => {
                    setNotesScroll(window.scrollY);
                    focusPageBlock(walkthrough.snippetId, 'nearest');
                  }}>Back to code</button>
                </div>
                {editableBlocks.slice(snippetIndex + 1).map((block, index) => renderBlock(block, snippetIndex + 1 + index))}
                {addBlockControl}
              </div>
            </div> : <>{editableBlocks.map(renderBlock)}{addBlockControl}</>}
          </fieldset>
        </article> : showToday ? <WorkspaceToday onNavigate={navigate} /> : <div className="notebook-empty">
          <FileText size={30} strokeWidth={1.5} aria-hidden="true" />
          <h1>{pageError ? 'Could not open page' : 'Workspace'}</h1>
          {pageError ? <><p role="alert">{pageError}</p><button className="secondary"
            onClick={() => { setPageError(''); setPageAttempt(value => value + 1); }}>Retry page</button></>
            : <p role={initialId ? 'status' : undefined}>{initialId ? 'Loading page…' : 'Open a page or create one to start writing.'}</p>}
        </div>}
      </main>
    </div>
    {dialog && <Dialog title={dialogTitles[dialog]} onClose={() => { if (!busy) setDialog(undefined); }}>
      <form key={dialog} onSubmit={submit}>
        {dialog === 'delete' ? <p>Permanently delete <strong>{selectedPage?.title}</strong> and its blocks?</p>
          : dialog === 'reopen' ? <p>Discard the edits in this tab and reopen the most recently saved version?</p>
            : dialog === 'organize' ? <p><strong>{selectedPage?.title}</strong></p>
              : <><label htmlFor="page-name">{dialog === 'folder' ? 'Folder name' : 'Page title'}</label>
                <input id="page-name" name="title" autoFocus required maxLength={120}
                  defaultValue={dialog === 'rename' ? session?.content.title : ''} disabled={busy} /></>}
        {dialog === 'create' && <>
          <label htmlFor="page-template">Template</label>
          <select id="page-template" name="template" disabled={busy} defaultValue="Blank">
            {pageTemplates.map(template => <option key={template.name}>{template.name}</option>)}
          </select>
        </>}
        {(dialog === 'organize' || (dialog === 'create' && activeFolders.length > 0)) && <>
          <label htmlFor="page-folder">Folder</label>
          <select id="page-folder" name="folderId" autoFocus={dialog === 'organize'} disabled={busy}
            defaultValue={dialog === 'organize' ? selectedFolder?.id ?? '' : createFolderId}>
            <option value="">Workspace root</option>
            {selectedFolder?.archived && <option value={selectedFolder.id}>{selectedFolder.title} (archived)</option>}
            {activeFolders.map(folder => <option value={folder.id} key={folder.id}>{folder.title}</option>)}
          </select>
        </>}
        {dialog === 'organize' && selectedPage && selectedFolder?.archived && <p className="panel-hint">
          This folder is archived. Restore the folder or move the page to an active location.
        </p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="secondary" disabled={busy} onClick={() => setDialog(undefined)}>Cancel</button>
          <button type="submit" className={dialog === 'delete' ? 'danger' : 'primary'} disabled={busy}>
            {{ create: 'Create page', rename: 'Save title', delete: 'Delete page', reopen: 'Discard edits',
              folder: 'Create folder', organize: 'Move page' }[dialog]}
          </button>
        </div>
        {dialog === 'organize' && selectedPage && <div className="page-management-actions">
          <button type="button" className="secondary" disabled={busy} onClick={() => {
            void run(async () => {
              if (!(await flush())) throw new Error('Resolve the current page’s save error before printing.');
              window.location.assign(`${pageUrl(selectedPage.id)}?view=print`);
            });
          }}><Printer size={16} /> Print review</button>
          {!selectedFolder?.archived && <button type="button" className="secondary" disabled={busy}
            onClick={() => void run(async () => {
              await organizePage({ archived: !selectedPage.archived });
              setDialog(undefined);
            })}>
            {selectedPage.archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}
            {selectedPage.archived ? 'Restore page' : 'Archive page'}
          </button>}
          <button type="button" className="secondary" disabled={busy}
            onClick={() => show('delete', selectedPage)}><Trash2 size={16} /> Delete page</button>
        </div>}
      </form>
    </Dialog>}
    {picker && <PickDiagram onChoose={pickDiagram} onClose={() => {
      setPicker(undefined);
      if (picker.replace) setFocusBlock({ id: picker.replace });
    }} />}
  </div>;
}
