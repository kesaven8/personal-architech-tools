import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ChevronDown, ChevronRight, Copy, Download, FolderClosed, FolderOpen, Pencil, Plus, Save, Send, Square, Trash2, Upload } from 'lucide-react';
import { apiLimit, apiMethods, savedRequest } from '../shared/api-client.mjs';
import { AppearanceSelect } from './appearance';
import { downloadBlob } from './download';
import { ApiError, request } from './model';
import { Brand, Dialog, HomeLink } from './navigation';
import { ApiTabs, Authorization, BodyEditor, RowEditor } from './api-client-editor';
import { readEnvironments, writeEnvironments, type EnvironmentState } from './api-client-environment-model';
import { ManageEnvironments } from './api-client-environments';
import { blankDraft, blankRow, collectionsUrl, sendRequest, type ApiDraft, type ApiResponse, type Collection, type CollectionList } from './api-client-model';
import { ResponsePanel } from './api-client-response';
import './api-client.css';

const tabs = ['Params', 'Headers', 'Authorization', 'Body'] as const;
type Modal =
  | { kind: 'new-collection' }
  | { kind: 'rename-collection' | 'delete-collection' | 'delete-request'; collection: Collection }
  | { kind: 'save'; copy: boolean }
  | { kind: 'discard'; proceed: () => void };

function restoreSession(draft: ApiDraft, session?: ApiDraft): ApiDraft {
  if (!session) return draft;
  const values = (rows: ApiDraft['params'], previous: ApiDraft['params']) =>
    rows.map(row => row.sensitive && !row.value ? { ...row, value: previous.find(item => item.id === row.id && item.key === row.key)?.value ?? '' } : row);
  const sameAuth = draft.auth.mode === session.auth.mode && draft.auth.key === session.auth.key && draft.auth.placement === session.auth.placement;
  return {
    ...draft, params: values(draft.params, session.params), headers: values(draft.headers, session.headers),
    auth: sameAuth ? { ...draft.auth, username: draft.auth.username ?? session.auth.username, secret: draft.auth.secret ?? session.auth.secret } : draft.auth,
    body: { ...draft.body, file: draft.body.mode === session.body.mode ? session.body.file : undefined,
      fields: draft.body.fields.map(field => {
        const last = session.body.fields.find(item => item.id === field.id && item.key === field.key && item.kind === field.kind);
        return { ...field, file: last?.file, value: field.sensitive && !field.value ? last?.value ?? '' : field.value };
      }),
    },
  };
}

export function ApiClient() {
  const [draft, setDraft] = useState(blankDraft);
  const [environmentState, setEnvironmentState] = useState(readEnvironments);
  const [manageEnvironments, setManageEnvironments] = useState(false);
  const [baseline, setBaseline] = useState(() => JSON.stringify(savedRequest(draft)));
  const [target, setTarget] = useState('');
  const [stored, setStored] = useState(false);
  const [tab, setTab] = useState<(typeof tabs)[number]>('Params');
  const [collections, setCollections] = useState<Collection[]>();
  const [unreadable, setUnreadable] = useState(0);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [showCollections, setShowCollections] = useState(false);
  const [message, setMessage] = useState('');
  const [libraryError, setLibraryError] = useState('');
  const [modalError, setModalError] = useState('');
  const [modal, setModal] = useState<Modal>();
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [sending, setSending] = useState(false);
  const [response, setResponse] = useState<ApiResponse>();
  const [sendMessage, setSendMessage] = useState('');
  const [sendError, setSendError] = useState(false);
  const [responseIndex, setResponseIndex] = useState(0);
  const controller = useRef<AbortController | null>(null);
  const sessions = useRef(new Map<string, ApiDraft>());
  const importInput = useRef<HTMLInputElement>(null);
  const dirty = JSON.stringify(savedRequest(draft)) !== baseline;
  const selected = collections?.find(collection => collection.id === target);
  const sorted = (collections ?? []).slice().sort((left, right) => left.name.localeCompare(right.name));
  const activeEnvironment = environmentState.environments.find(item => item.id === environmentState.activeId);

  function updateEnvironments(next: EnvironmentState) {
    setEnvironmentState({ ...next, temporary: !writeEnvironments(next) });
  }

  async function refresh(signal?: AbortSignal) {
    const data = await request<CollectionList>(collectionsUrl, 'GET', undefined, signal);
    if (signal?.aborted) return;
    setCollections(data.collections);
    setUnreadable(data.unreadable.length);
  }

  useEffect(() => {
    const loading = new AbortController();
    void refresh(loading.signal).catch(problem => { if (!loading.signal.aborted) setLibraryError(problem.message); });
    return () => { loading.abort(); controller.current?.abort(); controller.current = null; };
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [dirty]);

  function open(next: Modal) {
    setModalError('');
    setModal(next);
  }

  function switchDraft(next: ApiDraft, collectionId = '', isStored = false) {
    if (stored) sessions.current.set(`${target}/${draft.id}`, draft);
    controller.current?.abort();
    controller.current = null;
    setSending(false);
    setResponse(undefined);
    setSendMessage('');
    setSendError(false);
    setDraft(restoreSession(next, sessions.current.get(`${collectionId}/${next.id}`)));
    setBaseline(JSON.stringify(savedRequest(next)));
    setTarget(collectionId);
    setStored(isStored);
    setTab('Params');
    setConflict(false);
    setMessage('');
    setShowCollections(false);
  }

  function guard(proceed: () => void) {
    if (dirty) open({ kind: 'discard', proceed });
    else proceed();
  }

  function replaceCollection(collection: Collection) {
    setCollections(current => [...(current ?? []).filter(item => item.id !== collection.id), collection]);
  }

  function expand(id: string) { setExpanded(current => new Set([...current, id])); }
  function toggle(id: string) {
    setExpanded(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function perform(action: () => Promise<void>, inDialog = false, savingRequest = false) {
    setBusy(true);
    setMessage('');
    setLibraryError('');
    setModalError('');
    try { await action(); }
    catch (problem) {
      if (problem instanceof ApiError && (problem.status === 409 || problem.status === 404)) {
        if (savingRequest) setConflict(true);
        try { await refresh(); }
        catch (refreshError) { setLibraryError((refreshError as Error).message); }
      }
      const detail = (problem as Error).message;
      if (inDialog) setModalError(detail);
      else setLibraryError(detail);
    } finally { setBusy(false); }
  }

  function writeCollection(collection: Collection, changes: Partial<Pick<Collection, 'name' | 'requests'>>) {
    return request<Collection>(`${collectionsUrl}/${collection.id}`, 'PUT', { ...collection, ...changes });
  }

  async function saveDraft(collection: Collection | undefined, name = draft.name, copy = false, collectionName = '') {
    if (stored && copy) sessions.current.set(`${target}/${draft.id}`, draft);
    const next = { ...draft, name: name.trim(), id: copy ? crypto.randomUUID() : draft.id };
    if (!next.name) throw new Error('Enter a request name.');
    const requests = collection?.requests.filter(item => item.id !== next.id) ?? [];
    const index = collection?.requests.findIndex(item => item.id === next.id) ?? -1;
    requests.splice(index === -1 ? requests.length : index, 0, savedRequest(next));
    const saved = collection ? await writeCollection(collection, { requests })
      : await request<Collection>(collectionsUrl, 'POST', { name: collectionName, requests });
    const persisted = saved.requests.find(item => item.id === next.id)!;
    replaceCollection(saved);
    expand(saved.id);
    setTarget(saved.id);
    setDraft(next);
    setBaseline(JSON.stringify(persisted));
    setStored(true);
    setConflict(false);
    setModal(undefined);
    setMessage(copy ? 'Copy saved.' : 'Request saved.');
  }

  async function submitModal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!modal || busy) return;
    const form = new FormData(event.currentTarget);
    const name = String(form.get('name') ?? '').trim();
    if (modal.kind === 'discard') {
      setModal(undefined);
      modal.proceed();
      return;
    }
    await perform(async () => {
      if (modal.kind === 'new-collection') {
        const collection = await request<Collection>(collectionsUrl, 'POST', { name, requests: [] });
        replaceCollection(collection);
        expand(collection.id);
      } else if (modal.kind === 'save') {
        const collection = collections?.find(item => item.id === form.get('collection'));
        const collectionName = String(form.get('collectionName') ?? '').trim();
        if (!collection && !collectionName) throw new Error('Choose or name a collection.');
        await saveDraft(collection, name, modal.copy, collectionName);
      } else if (modal.kind === 'rename-collection') {
        replaceCollection(await writeCollection(modal.collection, { name }));
      } else if (modal.kind === 'delete-collection') {
        const { collection } = modal;
        await request(`${collectionsUrl}/${collection.id}`, 'DELETE', { revision: collection.revision });
        if (target === collection.id) switchDraft(blankDraft());
        setCollections(current => current?.filter(item => item.id !== collection.id));
        for (const key of sessions.current.keys()) {
          if (key.startsWith(`${collection.id}/`)) sessions.current.delete(key);
        }
      } else if (modal.kind === 'delete-request') {
        const { collection } = modal;
        replaceCollection(await writeCollection(collection, { requests: collection.requests.filter(item => item.id !== draft.id) }));
        switchDraft(blankDraft(), collection.id);
        sessions.current.delete(`${collection.id}/${draft.id}`);
      }
      setModal(undefined);
    }, true, modal.kind === 'save');
  }

  function save() {
    if (conflict) open({ kind: 'save', copy: true });
    else if (selected) void perform(() => saveDraft(selected), false, true);
    else open({ kind: 'save', copy: false });
  }

  function importCollection(file: File) {
    void perform(async () => {
      if (file.size > apiLimit) throw new Error('The collection file exceeds 5 MiB.');
      let data: unknown;
      try { data = JSON.parse(await file.text()); }
      catch { throw new Error('Choose a valid System Workbench collection JSON file.'); }
      const collection = await request<Collection>(`${collectionsUrl}/import`, 'POST', data);
      replaceCollection(collection);
      expand(collection.id);
      setMessage('Collection imported.');
    });
  }

  function cancelRequest() {
    const running = controller.current;
    if (!running) return;
    controller.current = null;
    running.abort();
    setSending(false);
    setSendMessage('Request canceled.');
    setSendError(false);
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (controller.current) return;
    const run = new AbortController();
    controller.current = run;
    setSending(true);
    setResponse(undefined);
    setSendError(false);
    setSendMessage('');
    setResponseIndex(index => index + 1);
    try {
      const response = await sendRequest(draft, run.signal, activeEnvironment);
      if (controller.current === run && !run.signal.aborted) setResponse(response);
    } catch (problem) {
      if (controller.current !== run) return;
      setSendMessage(run.signal.aborted ? 'Request canceled.' : (problem as Error).message);
      setSendError(!run.signal.aborted);
    } finally {
      if (controller.current === run) {
        controller.current = null;
        setSending(false);
      }
    }
  }

  const isDelete = modal?.kind === 'delete-collection' || modal?.kind === 'delete-request';
  const dialogTitle = modal?.kind === 'new-collection' ? 'New collection' : modal?.kind === 'rename-collection' ? 'Rename collection'
    : modal?.kind === 'delete-collection' ? 'Delete collection' : modal?.kind === 'delete-request' ? 'Delete request'
      : modal?.kind === 'discard' ? 'Discard unsaved edits?' : modal?.kind === 'save' && modal.copy ? 'Save a copy' : 'Save request';
  return <div className="api-shell">
    <header className="topbar"><HomeLink /><Brand section="API Client" /><AppearanceSelect /></header>
    <main className="api-main">
      <div className="api-page-title">
        <h1>API Client</h1>
        <button className="secondary api-collection-toggle" type="button" aria-expanded={showCollections}
          aria-controls="api-collections" onClick={() => setShowCollections(value => !value)}>
          <FolderClosed size={16} /> Collections
        </button>
        <button className="secondary" type="button" disabled={busy} onClick={() => guard(() => switchDraft(blankDraft()))}><Plus size={17} /> New request</button>
      </div>
      <div className="api-layout">
        <aside className="api-panel api-collections" id="api-collections" data-open={showCollections} aria-labelledby="collections-heading">
          <div className="api-collections-heading"><h2 id="collections-heading">Collections</h2>
            <button className="icon-button" type="button" disabled={busy || !collections} aria-label="Import collection" title="Import collection"
              onClick={() => importInput.current?.click()}><Upload size={17} /></button>
            <button className="icon-button" type="button" disabled={busy || !collections} aria-label="New collection" title="New collection"
              onClick={() => open({ kind: 'new-collection' })}><Plus size={19} /></button>
          </div>
          <input ref={importInput} type="file" accept=".json,application/json" hidden onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) importCollection(file);
          }} />
          {unreadable > 0 && <p className="api-warning" role="status">{unreadable} collection files could not be opened.</p>}
          {!collections && (libraryError
            ? <button className="secondary api-library-retry" type="button" disabled={busy} onClick={() => void perform(() => refresh())}>Retry loading</button>
            : <p className="api-hint api-library-hint" role="status">Loading collections…</p>)}
          {collections?.length === 0 && <p className="api-hint api-library-hint">Create a collection to save your requests.</p>}
          <ul className="api-collection-list">
            {sorted.map(collection => {
              const shown = expanded.has(collection.id);
              return <li key={collection.id} className="api-collection">
                <button className="api-collection-label" type="button" aria-expanded={shown} onClick={() => toggle(collection.id)}>
                  {shown ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                  {shown ? <FolderOpen size={17} /> : <FolderClosed size={17} />}
                  <span title={collection.name}>{collection.name}</span><small>{collection.requests.length}</small>
                </button>
                {shown && <>
                  <ul className="api-saved-list">
                    {collection.requests.map(item => <li key={item.id}>
                      <button type="button" className="api-saved-request" disabled={busy} aria-current={stored && target === collection.id && draft.id === item.id}
                        onClick={() => {
                          if (target !== collection.id || draft.id !== item.id) guard(() => switchDraft(item, collection.id, true));
                          else setShowCollections(false);
                        }}>
                        <code data-method={item.method}>{item.method}</code><span title={item.name}>{item.name}</span>
                      </button>
                    </li>)}
                  </ul>
                  <div className="api-collection-actions">
                    <button className="icon-button" type="button" disabled={busy} title="New request in collection" aria-label={`New request in ${collection.name}`}
                      onClick={() => guard(() => switchDraft(blankDraft(), collection.id))}><Plus size={16} /></button>
                    <button className="icon-button" type="button" disabled={busy} title="Rename collection" aria-label={`Rename ${collection.name} collection`}
                      onClick={() => open({ kind: 'rename-collection', collection })}><Pencil size={15} /></button>
                    <button className="icon-button" type="button" disabled={busy} title="Export collection" aria-label={`Export ${collection.name} collection`}
                      onClick={() => void perform(async () => {
                        const data = await request(`${collectionsUrl}/${collection.id}/export`);
                        downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), collection.name, 'json');
                        setMessage('Collection exported.');
                      })}><Download size={15} /></button>
                    <button className="icon-button" type="button" disabled={busy} title="Delete collection" aria-label={`Delete ${collection.name} collection`}
                      onClick={() => open({ kind: 'delete-collection', collection })}><Trash2 size={15} /></button>
                  </div>
                </>}
              </li>;
            })}
          </ul>
        </aside>
        <div className="api-workspace">
          <section className="api-panel api-request" aria-label="Request editor" aria-busy={busy}>
            <div className="api-request-heading">
              <div className="api-request-identity"><input aria-label="Request name" value={draft.name} maxLength={120} disabled={busy}
                onChange={event => setDraft({ ...draft, name: event.target.value })} />
                <span>{selected?.name ?? 'Unsaved request'}{dirty && selected ? ' · Unsaved edits' : ''}</span>
              </div>
              <div className="api-request-actions">
                {stored && <button className="icon-button" type="button" disabled={busy || !collections} aria-label="Duplicate request"
                  title="Duplicate request" onClick={() => open({ kind: 'save', copy: true })}><Copy size={17} /></button>}
                {stored && selected && <button className="icon-button" type="button" disabled={busy} aria-label="Delete request" title="Delete request"
                  onClick={() => open({ kind: 'delete-request', collection: selected })}><Trash2 size={17} /></button>}
                <button className="secondary" type="button" disabled={busy || !collections}
                  onClick={save}><Save size={16} /> {conflict ? 'Save a copy' : 'Save'}</button>
              </div>
            </div>
            <div className="api-environment-controls">
              <label>Environment<select value={environmentState.activeId} onChange={event =>
                updateEnvironments({ environments: environmentState.environments, activeId: event.target.value })}>
                <option value="">No environment</option>
                {environmentState.environments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select></label>
              <button className="secondary" type="button" onClick={() => setManageEnvironments(true)}>Manage environments</button>
            </div>
            {environmentState.temporary && <p className="api-environment-warning api-warning" role="status">Browser storage is unavailable. Environment changes are temporary.</p>}
            <form className="api-send-line" onSubmit={event => void send(event)}>
              <select aria-label="HTTP method" value={draft.method} data-method={draft.method} disabled={busy}
                onChange={event => setDraft({ ...draft, method: event.target.value as ApiDraft['method'] })}>
                {apiMethods.map(method => <option key={method}>{method}</option>)}
              </select>
              <input type="text" aria-label="Request URL" placeholder="https://api.example.com/v1" autoComplete="off" spellCheck={false}
                value={draft.url} maxLength={16384} disabled={busy} onChange={event => setDraft({ ...draft, url: event.target.value })} />
              {sending ? <button key="cancel" type="button" className="secondary" onClick={event => {
                event.preventDefault();
                cancelRequest();
              }}><Square size={14} /> Cancel</button>
                : <button key="send" className="primary api-send" type="submit" disabled={!draft.url.trim() || busy}><Send size={16} /> Send</button>}
            </form>
            <ApiTabs id="api-request" values={tabs} value={tab} onChange={setTab} />
            <div className="api-request-content" id="api-request-panel" role="tabpanel" aria-labelledby={`api-request-${tab}`} inert={busy}>
              {tab === 'Params' && <RowEditor key={draft.id} rows={draft.params} group={tab} newRow={blankRow}
                onChange={params => setDraft(current => ({ ...current, params }))} />}
              {tab === 'Headers' && <RowEditor key={draft.id} rows={draft.headers} group={tab} newRow={blankRow}
                onChange={headers => setDraft(current => ({ ...current, headers }))} />}
              {tab === 'Authorization' && <Authorization auth={draft.auth} onChange={auth => setDraft({ ...draft, auth })} />}
              {tab === 'Body' && <BodyEditor key={draft.id} method={draft.method} body={draft.body} onChange={body => setDraft(current => ({ ...current, body }))} />}
            </div>
            <p className="api-save-hint">Use <code>{'{{variable}}'}</code> to reuse environment values. Literal URL and body text are saved as entered.</p>
          </section>
          {libraryError && <p className="api-warning" role="alert">{libraryError}{conflict ? ' Your draft is open. Choose Save a copy to keep your edits.' : ''}</p>}
          {message && <p className="api-operation-status" role="status">{message}</p>}
          <ResponsePanel key={responseIndex} response={response} pending={sending} message={sendMessage} error={sendError} />
        </div>
      </div>
    </main>
    {manageEnvironments && <ManageEnvironments state={environmentState} onChange={updateEnvironments}
      onClose={() => setManageEnvironments(false)} />}
    {modal && <Dialog title={dialogTitle} onClose={() => { if (!busy) setModal(undefined); }}>
      <form className="api-dialog-form" onSubmit={event => void submitModal(event)}>
        <fieldset disabled={busy}>
          {modal.kind === 'new-collection' || modal.kind === 'rename-collection' || modal.kind === 'save' ? <>
            <label>{modal.kind === 'save' ? 'Request name' : 'Collection name'}
              <input name="name" required maxLength={120} defaultValue={modal.kind === 'rename-collection' ? modal.collection.name
                : modal.kind === 'save' ? (modal.copy ? `${draft.name.slice(0, 115)} copy` : draft.name) : ''} /></label>
            {modal.kind === 'save' && (sorted.length ? <label>Collection<select name="collection" required defaultValue={selected?.id ?? sorted[0]?.id ?? ''}>
              {sorted.map(collection => <option key={collection.id} value={collection.id}>{collection.name}</option>)}
            </select></label> : <label>New collection name<input name="collectionName" maxLength={120} required /></label>)}
          </> : <p>{modal.kind === 'delete-collection' ? `Delete “${modal.collection.name}” and all its saved requests?`
            : modal.kind === 'delete-request' ? `Delete “${draft.name}” from this collection?` : 'Edits to this request will be discarded.'}</p>}
          {modalError && <p className="api-error" role="alert">{modalError}</p>}
          {modalError && conflict && modal.kind === 'save' && !modal.copy && <button className="secondary" type="button"
            onClick={() => open({ kind: 'save', copy: true })}>Save a copy</button>}
          <div className="api-dialog-actions">
            <button type="button" className="secondary" onClick={() => setModal(undefined)}>Cancel</button>
            <button className={isDelete || modal.kind === 'discard' ? 'danger' : 'primary'} type="submit">
              {isDelete ? 'Delete' : modal.kind === 'discard' ? 'Discard edits' : modal.kind === 'new-collection' ? 'Create collection' : 'Save'}
            </button>
          </div>
        </fieldset>
      </form>
    </Dialog>}
  </div>;
}
