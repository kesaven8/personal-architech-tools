import { useEffect, useRef, useState, type RefObject } from 'react';
import { defaultKeymap, history, historyKeymap, isolateHistory } from '@codemirror/commands';
import { LanguageDescription, syntaxHighlighting } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { Compartment } from '@codemirror/state';
import { EditorView, highlightActiveLine, keymap, lineNumbers, placeholder } from '@codemirror/view';
import { Braces, FileCode2, GitCompareArrows, Quote, WandSparkles } from 'lucide-react';
import { AppearanceSelect } from './appearance';
import { formatApiBody, formatCode } from './code-format';
import { appName, Brand } from './navigation';
import { compareText, removeTrailingCommas } from './text-editor-tools';
import { codeColors } from './workspace-code';
import './text-editor.css';

const formats = {
  json: 'JSON', javascript: 'JavaScript', jsx: 'JSX', typescript: 'TypeScript', tsx: 'TSX',
  html: 'HTML', xml: 'XML', css: 'CSS', scss: 'SCSS', less: 'Less', python: 'Python', yaml: 'YAML',
  sql: 'SQL', postgresql: 'PostgreSQL', mysql: 'MySQL', mariadb: 'MariaDB', sqlite: 'SQLite',
  tsql: 'T-SQL', terraform: 'Terraform', markdown: 'Markdown',
};
type Format = keyof typeof formats;
const syntaxNames: Partial<Record<Format, string>> = { tsql: 'MS SQL', mariadb: 'MariaDB SQL' };

function TextPane({ editor, label, language, onChange }: {
  editor: RefObject<EditorView | null>; label: string; language?: Format; onChange: (text: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const languageSlot = useRef(new Compartment()).current;
  const change = useRef(onChange);
  change.current = onChange;

  useEffect(() => {
    if (!host.current) return;
    const view = new EditorView({ parent: host.current, extensions: [
      lineNumbers(), highlightActiveLine(), EditorView.lineWrapping, history(),
      keymap.of([...defaultKeymap, ...historyKeymap]), syntaxHighlighting(codeColors), languageSlot.of([]),
      placeholder('Paste or type here…'),
      EditorView.contentAttributes.of({ 'aria-label': label, spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off' }),
      EditorView.updateListener.of(update => {
        if (update.docChanged) change.current(update.state.doc.toString());
      }),
    ] });
    editor.current = view;
    return () => { editor.current = null; view.destroy(); };
  }, [editor, label, languageSlot]);

  useEffect(() => {
    const view = editor.current;
    if (!view) return;
    let active = true;
    view.dispatch({ effects: languageSlot.reconfigure([]) });
    const support = language === 'terraform' ? import('codemirror-lang-hcl').then(module => module.hcl())
      : language && LanguageDescription.matchLanguageName(languages, syntaxNames[language] ?? language, false)?.load();
    void support?.then(extension => {
      if (active) view.dispatch({ effects: languageSlot.reconfigure(extension) });
    }).catch(() => { /* The editor still supports plain text when highlighting cannot load. */ });
    return () => { active = false; };
  }, [editor, language, languageSlot]);

  return <section className="text-pane" aria-label={`${label} editor`}>
    <h2>{label}</h2>
    <div className="text-pane-code" ref={host} />
  </section>;
}

function TextDiff({ result }: { result: ReturnType<typeof compareText> }) {
  const { rows, added, removed, coarse } = result;
  return <section className="text-diff" aria-label="Comparison results">
    <div className="text-diff-summary" role="status">
      <strong>{added || removed ? 'Differences' : 'The texts match'}</strong>
      {!!(added || removed) && <><span className="text-added">+{added} added</span><span className="text-removed">−{removed} removed</span></>}
      {coarse && <span>Large changes are grouped together.</span>}
    </div>
    {!!(added || removed) && <div className="text-diff-scroll" tabIndex={0} aria-label="Line-by-line differences">
      <table aria-label="Line-by-line differences">
        <thead><tr><th scope="col">Source text</th><th scope="col">Revised text</th></tr></thead>
        <tbody>{rows.map(({ original, revised, equal }, index) => <tr key={index}>
          {[original, revised].map((line, side) => <td key={side}
            className={!line ? 'text-gap' : equal ? undefined : side === 0 ? 'text-removed' : 'text-added'}>
            {line && <div className="text-diff-line">
              <span className="text-line-number">{line.number}</span>
              <span className="text-line-sign">{equal ? '' : side === 0 ? '−' : '+'}</span>
              <code>{line.text}</code>
            </div>}
          </td>)}
        </tr>)}</tbody>
      </table>
    </div>}
  </section>;
}

export function TextEditor() {
  const sourceEditor = useRef<EditorView>(null);
  const revisedEditor = useRef<EditorView>(null);
  const formatRevision = useRef(0);
  const [mode, setMode] = useState<'edit' | 'compare'>('edit');
  const [language, setLanguage] = useState<Format>('json');
  const [source, setSource] = useState('');
  const [revised, setRevised] = useState('');
  const [formatting, setFormatting] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const [comparison, setComparison] = useState<ReturnType<typeof compareText>>();
  const comparing = mode === 'compare';

  useEffect(() => {
    const title = document.title;
    document.title = `Text Editor · ${appName}`;
    return () => { document.title = title; formatRevision.current++; };
  }, []);

  function resetNotice() {
    formatRevision.current++;
    setNotice(undefined);
  }

  function replaceSource(text: string, message: string) {
    const editor = sourceEditor.current;
    if (editor && text !== editor.state.doc.toString()) {
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: text }, annotations: isolateHistory.of('full') });
    }
    setNotice({ text: message });
  }

  async function format() {
    const revision = ++formatRevision.current;
    setFormatting(true);
    setNotice(undefined);
    try {
      const formatted = language === 'xml' || language === 'json'
        ? await formatApiBody(source, language) : await formatCode(source, language);
      if (revision === formatRevision.current) replaceSource(formatted, formatted === source ? 'Already formatted.' : 'Code formatted.');
    } catch {
      if (revision === formatRevision.current) {
        setNotice({ text: `Could not format this ${formats[language]}. Check its syntax.`, error: true });
      }
    } finally {
      setFormatting(false);
    }
  }

  function cleanJson() {
    try {
      const { cleaned, count } = removeTrailingCommas(source);
      replaceSource(cleaned, count ? `Removed ${count} trailing ${count === 1 ? 'comma' : 'commas'}.` : 'No trailing commas found.');
    } catch {
      setNotice({ text: 'Check the JSON syntax. This action only removes trailing commas from objects and arrays.', error: true });
    }
  }

  function changeMode(next: typeof mode) {
    if (mode === next) return;
    resetNotice();
    setMode(next);
  }

  return <div className="system-notebook-shell text-editor-shell">
    <header className="topbar"><Brand /><AppearanceSelect /></header>
    <main className="text-editor-main">
      <div className="text-editor-heading">
        <div className="text-editor-title"><span className="tool-icon"><FileCode2 size={23} aria-hidden="true" /></span><h1>Text Editor</h1></div>
        <div className="text-mode" role="group" aria-label="Editor mode">
          <button type="button" aria-pressed={!comparing} onClick={() => changeMode('edit')}><FileCode2 size={16} /> Edit</button>
          <button type="button" aria-pressed={comparing} onClick={() => changeMode('compare')}><GitCompareArrows size={16} /> Compare</button>
        </div>
      </div>
      <div className="text-workbench">
        <div className="text-toolbar">
          {comparing ? <button className="primary" type="button" onClick={() => setComparison(compareText(source, revised))}>
            <GitCompareArrows size={16} /> Compare texts
          </button> : <>
            <label className="text-format-label">Language<select value={language} onChange={event => {
              resetNotice();
              setLanguage(event.target.value as Format);
            }}>
              {Object.entries(formats).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
            </select></label>
            <button className="primary" type="button" disabled={formatting || !source.trim()} onClick={() => void format()}>
              <WandSparkles size={16} /> {formatting ? 'Formatting…' : 'Format code'}
            </button>
            <button className="secondary" type="button" disabled={formatting || !source.trim()} onClick={cleanJson} title="Remove trailing commas from JSON objects and arrays">
              <Braces size={16} /> Remove trailing commas
            </button>
            <button className="secondary" type="button" disabled={formatting} onClick={() => replaceSource(JSON.stringify(source), 'Escaped as a JSON string.')} title="Escape the entire source as a quoted JSON string">
              <Quote size={16} /> Escape string
            </button>
          </>}
        </div>
        <div className={`text-panes${comparing ? ' text-panes-compare' : ''}`}>
          <TextPane editor={sourceEditor} label="Source text" language={comparing ? undefined : language} onChange={text => {
            setSource(text);
            setComparison(undefined);
            resetNotice();
          }} />
          <div className="text-revised" hidden={!comparing}>
            <TextPane editor={revisedEditor} label="Revised text" onChange={text => { setRevised(text); setComparison(undefined); }} />
          </div>
        </div>
        {notice && <p className="text-editor-notice" role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
      </div>
      {comparing && comparison && <TextDiff result={comparison} />}
    </main>
  </div>;
}
