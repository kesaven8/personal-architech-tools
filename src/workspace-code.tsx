import { useEffect, useRef, useState } from 'react';
import { defaultKeymap, history, historyKeymap, isolateHistory } from '@codemirror/commands';
import { bracketMatching, HighlightStyle, indentOnInput, indentUnit, LanguageDescription, syntaxHighlighting } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { Compartment, EditorState, Transaction } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, placeholder } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { Copy, WandSparkles } from 'lucide-react';
import { canFormatCode, codeLanguageKey, formatCode } from './code-format';
import { detectCodeLanguage } from './code-language.mjs';
import type { Block } from './workspace-model';

type Code = Extract<Block, { type: 'code' }>;
type CodeEditorProps = { block: Code; disabled?: boolean; onEdit: (block: Code) => void };

const languageNames: Record<string, string> = {
  tsql: 'MS SQL', mariadb: 'MariaDB SQL',
};
const maxLength = 200000;
export const codeColors = HighlightStyle.define([
  { tag: [tags.keyword, tags.operator], color: 'var(--syntax-keyword, #754293)' },
  { tag: [tags.string, tags.regexp, tags.escape], color: 'var(--syntax-string, #2f6a39)' },
  { tag: [tags.number, tags.bool, tags.null, tags.literal], color: 'var(--syntax-number, #945020)' },
  { tag: [tags.typeName, tags.namespace, tags.className, tags.labelName], color: 'var(--syntax-type, #80641d)' },
  { tag: [tags.propertyName, tags.definition(tags.variableName), tags.function(tags.variableName)], color: 'var(--syntax-definition, #166589)' },
  { tag: [tags.comment, tags.meta], color: 'var(--syntax-comment, #53696f)' },
  { tag: tags.link, textDecoration: 'underline' },
  { tag: tags.strong, fontWeight: 'bold' },
]);

export function CodeEditor({ block, disabled, onEdit }: CodeEditorProps) {
  const parent = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const languageSlot = useRef(new Compartment()).current;
  const editableSlot = useRef(new Compartment()).current;
  const latest = useRef({ block, disabled, onEdit });
  latest.current = { block, disabled, onEdit };
  const [notice, setNotice] = useState('');
  const [formatting, setFormatting] = useState(false);
  const pending = useRef(0);
  const detected = block.language.trim() ? undefined : detectCodeLanguage(block.text);
  const language = codeLanguageKey(block.language.trim() || detected);
  const formatAvailable = canFormatCode(language);

  async function formatSnippet(editor: EditorView, automatic = false) {
    const document = editor.state.doc;
    const text = document.toString();
    const manual = latest.current.block.language;
    const language = codeLanguageKey(manual.trim() || detectCodeLanguage(text));
    if (!text.trim() || !canFormatCode(language) || latest.current.disabled) return;
    const operation = ++pending.current;
    const isCurrent = () => view.current === editor && pending.current === operation
      && editor.state.doc === document && latest.current.block.language === manual && !latest.current.disabled;
    setFormatting(true);
    setNotice('');
    try {
      const formatted = await formatCode(text, language);
      if (!isCurrent()) return;
      if (formatted.length > maxLength) {
        if (!automatic) setNotice('The formatted snippet exceeds the size limit.');
        return;
      }
      if (formatted === text) {
        if (!automatic) setNotice('Code is already formatted.');
        return;
      }
      editor.dispatch({
        changes: { from: 0, to: document.length, insert: formatted },
        annotations: isolateHistory.of('full'),
        userEvent: 'input.format',
      });
      setNotice('Code formatted.');
    } catch {
      if (!automatic && isCurrent()) setNotice('Could not format this snippet. Check its syntax and language.');
    } finally {
      if (view.current === editor && pending.current === operation) setFormatting(false);
    }
  }

  useEffect(() => {
    if (!parent.current) return;
    const editor = new EditorView({
      parent: parent.current,
      doc: latest.current.block.text,
      extensions: [
        lineNumbers(), history(), indentOnInput(), bracketMatching(), syntaxHighlighting(codeColors),
        placeholder('Paste or type code'),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        languageSlot.of([]),
        editableSlot.of([]),
        EditorView.contentAttributes.of({ 'aria-label': 'Code snippet', 'data-block-input': '', spellcheck: 'false' }),
        EditorState.transactionFilter.of(transaction => transaction.docChanged && transaction.newDoc.length > maxLength ? [] : transaction),
        EditorView.updateListener.of(update => {
          if (!update.docChanged || update.state.readOnly) return;
          const text = update.state.doc.toString();
          if (text === latest.current.block.text.replace(/\r\n?/g, '\n')) return;
          setNotice('');
          latest.current.onEdit({ ...latest.current.block, text });
        }),
        EditorView.domEventHandlers({
          paste(event, editor) {
            if (editor.state.readOnly || editor.state.doc.length !== 0) return false;
            const text = event.clipboardData?.getData('text/plain');
            const manual = latest.current.block.language.trim();
            if (!text || text.length > maxLength || !canFormatCode(codeLanguageKey(manual || detectCodeLanguage(text)))) return false;
            event.preventDefault();
            const insert = editor.state.toText(text);
            editor.dispatch({ changes: { from: 0, insert }, selection: { anchor: insert.length }, userEvent: 'input.paste' });
            void formatSnippet(editor, true);
            return true;
          },
        }),
      ],
    });
    view.current = editor;
    return () => { view.current = null; editor.destroy(); };
  }, [editableSlot, languageSlot]);

  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const text = block.text.replace(/\r\n?/g, '\n');
    if (text !== editor.state.doc.toString()) {
      editor.dispatch({
        changes: { from: 0, to: editor.state.doc.length, insert: text },
        annotations: Transaction.addToHistory.of(false),
      });
    }
  }, [block.text]);

  useEffect(() => {
    view.current?.dispatch({ effects: editableSlot.reconfigure([
      EditorState.readOnly.of(Boolean(disabled)), EditorView.editable.of(!disabled),
    ]) });
  }, [disabled, editableSlot]);

  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    editor.dispatch({ effects: languageSlot.reconfigure([]) });
    const name = Object.hasOwn(languageNames, language) ? languageNames[language] : language;
    const support = language === 'terraform'
      ? import('codemirror-lang-hcl').then(module => module.hcl())
      : LanguageDescription.matchLanguageName(languages, name, false)?.load();
    let active = true;
    void support?.then(extension => {
      if (active) editor.dispatch({ effects: languageSlot.reconfigure([
        extension, indentUnit.of(language === 'python' ? '    ' : '  '),
      ]) });
    }).catch(() => { /* The snippet stays editable as plain text. */ });
    return () => { active = false; };
  }, [language, languageSlot]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(view.current?.state.doc.toString() ?? block.text);
      setNotice('Copied.');
    } catch {
      setNotice('Clipboard unavailable.');
    }
  }

  return <div className="code-editor">
    <div className="code-toolbar">
      <input aria-label="Code language" value={block.language} maxLength={40} placeholder={detected ?? 'Plain text'}
        title="Type a language to override detection"
        onChange={event => { setNotice(''); onEdit({ ...block, language: event.target.value }); }} />
      {block.language.trim()
        ? <button className="toolbar-button" onClick={() => { setNotice(''); onEdit({ ...block, language: '' }); }}>Use auto</button>
        : <span className="language-mode" title={detected ? `Detected ${detected}` : 'Waiting for recognizable code'}>Auto</span>}
      <button className="toolbar-button" disabled={!block.text.trim() || !formatAvailable || formatting}
        title={formatAvailable ? 'Format code' : 'Formatting is unavailable for this language'}
        onClick={() => { if (view.current) void formatSnippet(view.current); }}>
        <WandSparkles size={15} /> {formatting ? 'Formatting…' : 'Format code'}
      </button>
      <button className="toolbar-button" onClick={() => void copy()} disabled={!block.text}><Copy size={15} /> Copy code</button>
      {notice && <span className="copy-status" role="status">{notice}</span>}
    </div>
    <div className="code-surface" ref={parent} />
  </div>;
}
