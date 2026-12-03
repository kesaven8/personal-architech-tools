import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { defaultKeymap, history, historyKeymap, isolateHistory } from '@codemirror/commands';
import { HighlightStyle, LanguageDescription, syntaxHighlighting } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { Compartment, EditorState, Transaction } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, placeholder } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { Paperclip, Plus, Trash2, WandSparkles, X } from 'lucide-react';
import { apiLimit, permitsBody, privateHeader } from '../shared/api-client.mjs';
import { formatApiBody } from './code-format';
import { blankRow, loadAttachment, type ApiDraft, type Attachment, type Field, type Row } from './api-client-model';
import { codeColors } from './workspace-code';

const markupColors = HighlightStyle.define([
  { tag: tags.tagName, color: 'var(--syntax-keyword, #754293)' },
  { tag: tags.attributeName, color: 'var(--syntax-definition, #166589)' },
]);

export function ApiTabs<T extends string>({ id, values, value, onChange }: {
  id: string; values: readonly T[]; value: T; onChange: (next: T) => void;
}) {
  function navigate(event: KeyboardEvent, index: number) {
    const next = event.key === 'ArrowRight' ? (index + 1) % values.length
      : event.key === 'ArrowLeft' ? (index + values.length - 1) % values.length
        : event.key === 'Home' ? 0 : event.key === 'End' ? values.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    onChange(values[next]);
    document.getElementById(`${id}-${values[next]}`)?.focus();
  }
  return <div className="api-tabs" role="tablist" aria-label={id === 'api-request' ? 'Request options' : 'Response views'}>
    {values.map((tab, index) => <button type="button" key={tab} role="tab" id={`${id}-${tab}`}
      aria-selected={tab === value} aria-controls={`${id}-panel`} tabIndex={tab === value ? 0 : -1}
      onClick={() => onChange(tab)} onKeyDown={event => navigate(event, index)}>{tab}</button>)}
  </div>;
}

export function PayloadCode({ text, language, onChange, label }: {
  text: string; language: string; onChange?: (text: string) => void; label: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef({ text, onChange });
  latest.current = { text, onChange };
  const languageSlot = useRef(new Compartment()).current;
  const editable = Boolean(onChange);
  useEffect(() => {
    if (!host.current) return;
    const editor = new EditorView({ parent: host.current, doc: latest.current.text, extensions: [
      lineNumbers(), syntaxHighlighting(codeColors), syntaxHighlighting(markupColors), languageSlot.of([]),
      EditorView.contentAttributes.of({ 'aria-label': label, spellcheck: 'false' }),
      ...(editable ? [
        history(), keymap.of([...defaultKeymap, ...historyKeymap]), placeholder('Enter the request body'),
        EditorState.transactionFilter.of(transaction => transaction.docChanged && transaction.newDoc.length > apiLimit ? [] : transaction),
        EditorView.updateListener.of(update => {
          if (update.docChanged && update.transactions.some(item => item.annotation(Transaction.addToHistory) !== false)) {
            latest.current.onChange?.(update.state.doc.toString());
          }
        }),
      ] : [EditorState.readOnly.of(true)]),
    ] });
    view.current = editor;
    return () => { view.current = null; editor.destroy(); };
  }, [editable, label, languageSlot]);

  useEffect(() => {
    const editor = view.current;
    const normalized = text.replace(/\r\n?/g, '\n');
    if (editor && editor.state.doc.toString() !== normalized) {
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: normalized },
        annotations: editable ? [Transaction.addToHistory.of(false), isolateHistory.of('full')] : Transaction.addToHistory.of(false) });
    }
  }, [editable, text]);

  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    editor.dispatch({ effects: languageSlot.reconfigure([]) });
    let active = true;
    void LanguageDescription.matchLanguageName(languages, language, false)?.load().then(extension => {
      if (active) editor.dispatch({ effects: languageSlot.reconfigure(extension) });
    }).catch(() => {});
    return () => { active = false; };
  }, [language, languageSlot]);
  return <div className="api-code" ref={host} />;
}

function FilePicker({ file, onChange, label }: {
  file?: Attachment; onChange: (file?: Attachment) => void; label: string;
}) {
  const [error, setError] = useState('');
  const pending = useRef(0);
  useEffect(() => () => { pending.current++; }, []);
  return <div className="api-file">
    <label className="secondary api-file-pick"><Paperclip size={15} />{file ? 'Replace file' : 'Choose file'}
      <input type="file" aria-label={label} onChange={async event => {
        const selected = event.target.files?.[0];
        event.target.value = '';
        if (!selected) return;
        const operation = ++pending.current;
        setError('');
        try {
          const next = await loadAttachment(selected);
          if (operation === pending.current) onChange(next);
        } catch (problem) {
          if (operation === pending.current) setError((problem as Error).message || 'Could not read the file.');
        }
      }} />
    </label>
    {file && <><span title={file.name}>{file.name}</span><button className="icon-button" type="button" aria-label={`Remove ${label.toLowerCase()}`}
      onClick={() => { pending.current++; onChange(undefined); setError(''); }}><X size={16} /></button></>}
    {error && <span className="api-error" role="alert">{error}</span>}
  </div>;
}

export function RowEditor<T extends Row>({ rows, onChange, newRow, group, multipart }: {
  rows: T[]; onChange: (rows: T[]) => void; newRow: () => T; group: string; multipart?: boolean;
}) {
  const latest = useRef(rows);
  latest.current = rows;
  const singular = group === 'Headers' ? 'header' : group === 'Params' ? 'parameter' : 'field';
  function edit(id: string, change: Partial<Field>) {
    onChange(latest.current.map(row => row.id === id ? { ...row, ...change } : row));
  }
  return <div className="api-row-editor">
    <div className={`api-row api-row-head ${multipart ? 'multipart' : ''}`} aria-hidden="true">
      <span /><span>Name</span>{multipart && <span>Type</span>}<span>Value</span><span>Private</span><span />
    </div>
    {rows.map((row, index) => {
      const autoSensitive = group === 'Headers' && privateHeader(row.key);
      const field = row as Row | Field;
      const isFile = multipart && 'kind' in field && field.kind === 'file';
      const title = `${singular} ${index + 1}`;
      return <div className={`api-row ${multipart ? 'multipart' : ''}`} key={row.id} data-disabled={!row.enabled}>
        <input type="checkbox" checked={row.enabled} aria-label={`Enable ${title}`} onChange={event => edit(row.id, { enabled: event.target.checked })} />
        <input value={row.key} aria-label={`Name of ${title}`} maxLength={1024} placeholder="Name"
          onChange={event => {
            const key = event.target.value;
            edit(row.id, { key, sensitive: row.sensitive || (group === 'Headers' && privateHeader(key)) });
          }} />
        {multipart && 'kind' in field && <select value={field.kind} aria-label={`Type of ${title}`}
          onChange={event => edit(row.id, { kind: event.target.value as Field['kind'], file: undefined, value: '' })}>
          <option value="text">Text</option><option value="file">File</option>
        </select>}
        {isFile && 'kind' in field
          ? <FilePicker label={`File for ${title}`} file={field.file} onChange={file => edit(row.id, { file })} />
          : <input type={autoSensitive || row.sensitive ? 'password' : 'text'} autoComplete="off" value={row.value}
            aria-label={`Value of ${title}`} maxLength={65536} placeholder={autoSensitive || row.sensitive ? 'Session value' : 'Value'}
            onChange={event => edit(row.id, { value: event.target.value })} />}
        <label className="api-private" title="Keep this value for this session only">
          <input type="checkbox" checked={autoSensitive || row.sensitive || Boolean(isFile)} disabled={autoSensitive || isFile}
            aria-label={`Keep ${title} private`} onChange={event => edit(row.id, { sensitive: event.target.checked })} />
          <span>Private</span>
        </label>
        <button type="button" className="icon-button" aria-label={`Remove ${title}`}
          onClick={() => onChange(latest.current.filter(item => item.id !== row.id))}><Trash2 size={16} /></button>
      </div>;
    })}
    <button className="secondary" type="button" disabled={rows.length >= 100} onClick={() => onChange([...rows, newRow()])}>
      <Plus size={15} /> Add {singular}
    </button>
  </div>;
}

export function Authorization({ auth, onChange }: { auth: ApiDraft['auth']; onChange: (value: ApiDraft['auth']) => void }) {
  return <div className="api-fields">
    <label>Type<select value={auth.mode} onChange={event => onChange({ ...auth,
      mode: event.target.value as ApiDraft['auth']['mode'], username: undefined, secret: undefined })}>
      <option value="none">No Auth</option><option value="bearer">Bearer Token</option>
      <option value="basic">Basic Auth</option><option value="api-key">API Key</option>
    </select></label>
    {auth.mode === 'api-key' && <>
      <label>Key name<input value={auth.key} maxLength={1024} onChange={event => onChange({ ...auth, key: event.target.value })} /></label>
      <label>Add to<select value={auth.placement} onChange={event => onChange({ ...auth, placement: event.target.value as 'header' | 'query' })}>
        <option value="header">Header</option><option value="query">Query parameter</option>
      </select></label>
    </>}
    {auth.mode === 'basic' && <label>Username<input value={auth.username ?? ''} autoComplete="off" maxLength={65536}
      onChange={event => onChange({ ...auth, username: event.target.value })} /></label>}
    {auth.mode !== 'none' && <label>{auth.mode === 'basic' ? 'Password' : auth.mode === 'bearer' ? 'Token' : 'Key value'}
      <input type="password" value={auth.secret ?? ''} autoComplete="off" maxLength={65536}
        onChange={event => onChange({ ...auth, secret: event.target.value })} /></label>}
    <p className="api-hint">Literal credentials are kept for this page session. Use <code>{'{{variable}}'}</code> to save a reference.</p>
  </div>;
}

const modes = { none: 'No body', json: 'JSON', xml: 'XML', text: 'Plain text',
  urlencoded: 'URL-encoded form', multipart: 'Multipart form', binary: 'Binary file' };

export function BodyEditor({ method, body, onChange }: {
  method: string; body: ApiDraft['body']; onChange: (body: ApiDraft['body']) => void;
}) {
  const [notice, setNotice] = useState('');
  const [formatting, setFormatting] = useState(false);
  const mounted = useRef(false);
  const latest = useRef({ body, method, onChange });
  latest.current = { body, method, onChange };
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const mode = body.mode;
  const form = mode === 'urlencoded' || mode === 'multipart';
  const code = mode === 'json' || mode === 'xml' || mode === 'text';
  async function formatBody() {
    if (mode !== 'json' && mode !== 'xml') return;
    setFormatting(true);
    const current = () => mounted.current && latest.current.body === body && latest.current.method === method;
    try {
      const text = await formatApiBody(body.text, mode);
      if (!current()) return;
      if (text.length > apiLimit) setNotice('The formatted body exceeds the size limit.');
      else {
        latest.current.onChange({ ...body, text });
        setNotice('');
      }
    } catch {
      if (current()) setNotice(`Could not format this ${mode.toUpperCase()}. Check its syntax.`);
    } finally {
      if (mounted.current) setFormatting(false);
    }
  }
  let editor: ReactNode = null;
  if (code) editor = <PayloadCode text={body.text} language={mode === 'text' ? '' : mode} label="Request body"
    onChange={text => { setNotice(''); onChange({ ...body, text }); }} />;
  if (form) editor = <RowEditor<Field> rows={body.fields} group="Fields" multipart={mode === 'multipart'}
    newRow={() => ({ ...blankRow(), kind: 'text' })} onChange={fields => onChange({ ...latest.current.body, fields })} />;
  if (mode === 'binary') editor = <FilePicker label="Request file" file={body.file}
    onChange={file => latest.current.onChange({ ...latest.current.body, file })} />;
  if (!permitsBody(method)) return <p className="api-hint">{method} requests have no body.</p>;
  return <div className="api-body-editor">
    <div className="api-body-tools"><label>Body type<select value={mode} onChange={event => {
      const next = event.target.value as ApiDraft['body']['mode'];
      setNotice('');
      onChange({ ...body, mode: next, fields: next === 'urlencoded' ? body.fields.filter(row => row.kind === 'text') : body.fields });
    }}>{Object.entries(modes).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>
      {(mode === 'json' || mode === 'xml') && <button type="button" className="secondary" disabled={!body.text.trim() || formatting}
        onClick={() => void formatBody()}><WandSparkles size={16} /> {formatting ? 'Formatting…' : 'Format body'}</button>}
    </div>
    {editor}
    {notice && <p className="api-error" role="alert">{notice}</p>}
  </div>;
}
