import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ConnectionMode, ReactFlow, ReactFlowProvider } from '@xyflow/react';
import { ArrowDown, ArrowUp, ExternalLink, Plus, Trash2, X } from 'lucide-react';
import { DiagramTextColorContext, edgeTypes, makeEdges, makeNodes, nodeTypes, PreviewContext } from './diagram';
import { ApiError, api, type Diagram } from './model';
import { diagramUrl, type Block } from './workspace-model';
import type { LinkHandler } from './navigation';
import { CodeEditor } from './workspace-code';
import { maxTaskText } from '../shared/workspace.mjs';
import { MermaidEditor } from './mermaid-block';

export const blockTypes = [
  ['paragraph', 'Text', 'paragraph'],
  ['heading-2', 'Heading', 'h1 h2 title'],
  ['heading-3', 'Subheading', 'h3'],
  ['table', 'Table', 'grid'],
  ['code', 'Code snippet', 'snippet'],
  ['diagram', 'Diagram', 'canvas'],
  ['task', 'Task', 'todo deadline checklist'],
  ['mermaid', 'Mermaid', 'sequence er'],
] as const;
export type BlockChoice = (typeof blockTypes)[number][0];

export function createBlock(type: Exclude<BlockChoice, 'diagram'>, id: string = crypto.randomUUID()): Block {
  switch (type) {
    case 'paragraph': return { id, type, text: '' };
    case 'heading-2': return { id, type: 'heading', level: 2, text: '' };
    case 'heading-3': return { id, type: 'heading', level: 3, text: '' };
    case 'table': return { id, type, headers: ['', ''], rows: [['', '']] };
    case 'code': return { id, type, language: '', text: '' };
    case 'mermaid': return { id, type, text: '' };
    case 'task': return { id, type, text: '', dueDate: null, completed: false };
  }
}

type Table = Extract<Block, { type: 'table' }>;
function TableEditor({ block, onEdit }: { block: Table; onEdit: (block: Table) => void }) {
  const table = useRef<HTMLTableElement>(null);
  const [focusCell, setFocusCell] = useState<{ row: number; column: number }>();

  useLayoutEffect(() => {
    if (!focusCell) return;
    table.current?.querySelector<HTMLInputElement>(`[data-cell="${focusCell.row}:${focusCell.column}"]`)?.focus();
    setFocusCell(undefined);
  }, [focusCell]);

  function addRow(column = 0) {
    if (block.rows.length >= 100) return;
    setFocusCell({ row: block.rows.length, column });
    onEdit({ ...block, rows: [...block.rows, block.headers.map(() => '')] });
  }

  function addColumn(row = -1) {
    if (block.headers.length >= 20) return;
    setFocusCell({ row, column: block.headers.length });
    onEdit({ ...block, headers: [...block.headers, ''], rows: block.rows.map(cells => [...cells, '']) });
  }

  function handleCell(event: KeyboardEvent<HTMLInputElement>, row: number, column: number) {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    if (event.altKey) addColumn(row);
    else {
      const next = row + (event.shiftKey ? -1 : 1);
      if (next === block.rows.length) addRow(column);
      else if (next >= -1) setFocusCell({ row: next, column });
    }
  }

  function removeColumn(column: number) {
    onEdit({
      ...block, headers: block.headers.filter((_, index) => index !== column),
      rows: block.rows.map(row => row.filter((_, index) => index !== column)),
    });
  }

  function editCell(row: number, column: number, value: string) {
    onEdit({ ...block, rows: block.rows.map((cells, rowIndex) => row === rowIndex
      ? cells.map((cell, columnIndex) => column === columnIndex ? value : cell) : cells) });
  }

  return <div className="table-editor">
    <div className="table-scroll">
      <table ref={table}>
        <thead><tr>{block.headers.map((heading, column) => <th scope="col" key={column}>
          <div className="table-cell">
            <input aria-label={`Column ${column + 1} header`} data-block-input={column === 0 ? '' : undefined} data-cell={`-1:${column}`} value={heading}
              maxLength={4000} placeholder={`Column ${column + 1}`}
              onKeyDown={event => handleCell(event, -1, column)}
              onChange={event => onEdit({ ...block, headers: block.headers.map((cell, index) => index === column ? event.target.value : cell) })} />
            <button className="icon-button" title={`Remove column ${column + 1}`} aria-label={`Remove column ${column + 1}`}
              disabled={block.headers.length === 1} onClick={() => removeColumn(column)}><X size={14} /></button>
          </div>
        </th>)}<th scope="col" className="table-row-actions" aria-label="Row actions" /></tr></thead>
        <tbody>{block.rows.map((row, rowIndex) => <tr key={rowIndex}>
          {row.map((cell, column) => <td key={column}>
            <input aria-label={`Row ${rowIndex + 1}, column ${column + 1}`} data-cell={`${rowIndex}:${column}`} value={cell} maxLength={4000}
              onKeyDown={event => handleCell(event, rowIndex, column)}
              onChange={event => editCell(rowIndex, column, event.target.value)} />
          </td>)}
          <td className="table-row-actions"><button className="icon-button" title={`Remove row ${rowIndex + 1}`} aria-label={`Remove row ${rowIndex + 1}`}
            onClick={() => onEdit({ ...block, rows: block.rows.filter((_, index) => index !== rowIndex) })}><X size={14} /></button></td>
        </tr>)}</tbody>
      </table>
    </div>
    <div className="block-tools">
      <button className="toolbar-button" title="Add row (Enter on the last row)" disabled={block.rows.length >= 100}
        onClick={() => addRow()}><Plus size={15} /> Add row</button>
      <button className="toolbar-button" title="Add column (Alt+Enter)" disabled={block.headers.length >= 20}
        onClick={() => addColumn()}><Plus size={15} /> Add column</button>
    </div>
  </div>;
}

function DiagramCanvas({ diagram, flowId }: { diagram: Diagram; flowId: string }) {
  const nodes = useMemo(() => makeNodes(diagram.nodes), [diagram.nodes]);
  const edges = useMemo(() => makeEdges(diagram.edges), [diagram.edges]);
  return <div className="embedded-canvas" data-text-style={diagram.style} aria-hidden="true" style={{ backgroundColor: diagram.backgroundColor }}>
    <DiagramTextColorContext.Provider value={diagram.textColor}><PreviewContext.Provider value><ReactFlowProvider>
      <ReactFlow id={flowId} nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
        fitView fitViewOptions={{ padding: 0.18, minZoom: 0.01, maxZoom: 1.2 }} minZoom={0.01}
        connectionMode={ConnectionMode.Loose} panOnDrag={false} panOnScroll={false} zoomOnScroll={false}
        zoomOnPinch={false} zoomOnDoubleClick={false} nodesDraggable={false} nodesConnectable={false}
        elementsSelectable={false} nodesFocusable={false} edgesFocusable={false} disableKeyboardA11y
        proOptions={{ hideAttribution: true }} />
    </ReactFlowProvider></PreviewContext.Provider></DiagramTextColorContext.Provider>
  </div>;
}

type PreviewResult = { type: 'ready'; diagram: Diagram } | { type: 'missing' } | { type: 'error'; message: string };
function DiagramPreview({ id, flowId, onReplace, onNavigate }: { id: string; flowId: string; onReplace: () => void; onNavigate: LinkHandler }) {
  const [result, setResult] = useState<PreviewResult>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let controller: AbortController | undefined;
    function refresh() {
      controller?.abort();
      const request = new AbortController();
      controller = request;
      api<Diagram>(`/${id}`, 'GET', undefined, request.signal).then(diagram => {
        if (!request.signal.aborted) setResult(previous =>
          previous?.type === 'ready' && previous.diagram.revision === diagram.revision ? previous : { type: 'ready', diagram });
      }).catch((problem: Error) => {
        if (request.signal.aborted) return;
        if (problem instanceof ApiError && problem.status === 404) setResult({ type: 'missing' });
        else setResult({ type: 'error', message: problem.message });
      });
    }
    refresh();
    function refreshOnShow() { if (document.visibilityState === 'visible') refresh(); }
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', refreshOnShow);
    return () => {
      controller?.abort();
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      document.removeEventListener('visibilitychange', refreshOnShow);
    };
  }, [id, attempt]);

  const diagram = result?.type === 'ready' ? result.diagram : undefined;
  return <figure className="diagram-preview">
    {diagram ? diagram.nodes.length > 0
      ? <DiagramCanvas key={diagram.revision} diagram={diagram} flowId={flowId} />
      : <p className="section-empty">This diagram is empty.</p>
      : <p className="section-empty" role={result?.type === 'error' ? 'alert' : 'status'}>
        {result?.type === 'missing' ? 'Diagram unavailable. It may have been deleted.'
          : result?.type === 'error' ? result.message : 'Loading diagram…'}
      </p>}
    <figcaption className="diagram-caption">
      {diagram && <a className="toolbar-button" href={diagramUrl(id)} onClick={onNavigate}>
        <span>{diagram.title}</span><ExternalLink size={15} aria-label="Open diagram" />
      </a>}
      {result?.type === 'error' && <button className="toolbar-button" onClick={() => setAttempt(value => value + 1)}>Retry preview</button>}
      <button className="toolbar-button" onClick={onReplace}>Replace diagram</button>
    </figcaption>
  </figure>;
}

type BlockProps = {
  block: Block; index: number; count: number; draft?: boolean; autoFocus?: boolean; disabled?: boolean; onEdit: (block: Block) => void;
  onMove: (direction: -1 | 1) => void; onRemove: () => void; onReplace: () => void; onNavigate: LinkHandler;
  onSplit: (start: number, end: number) => void;
  onConvert: (choice: BlockChoice, language?: string) => void;
  onContinue: () => void;
  onGoToCode?: () => void;
};

type Paragraph = Extract<Block, { type: 'paragraph' }>;

function ParagraphEditor({ block, draft, autoFocus, onEdit, onSplit, onConvert, onGoToCode }: {
  block: Paragraph; draft?: boolean; autoFocus?: boolean; onEdit: (block: Block) => void;
  onSplit: BlockProps['onSplit']; onConvert: BlockProps['onConvert'];
  onGoToCode?: BlockProps['onGoToCode'];
}) {
  const [commands, setCommands] = useState(false);
  const [selected, setSelected] = useState(0);
  const query = block.text.slice(1).trim().toLowerCase();
  const choices = commands ? blockTypes.filter(([, label, aliases]) => `${label.toLowerCase()} ${aliases}`.includes(query)) : [];
  const menuId = `commands-${block.id}`;

  function choose(type: BlockChoice) {
    setCommands(false);
    onConvert(type);
  }

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return;
    if (commands && event.key === 'Escape') {
      event.preventDefault();
      setCommands(false);
      return;
    }
    if (commands && choices.length && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setSelected((selected + step + choices.length) % choices.length);
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      const fence = /^```([\w+#.-]{0,40})$/.exec(block.text);
      if (fence) onConvert('code', fence[1]);
      else if (choices[selected]) choose(choices[selected][0]);
      else if (!draft) {
        setCommands(false);
        onSplit(event.currentTarget.selectionStart, event.currentTarget.selectionEnd);
      }
    }
  }

  return <div className={`paragraph-editor${onGoToCode ? ' walkthrough-source' : ''}`} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setCommands(false);
  }}>
    <textarea data-block-input className="text-block" aria-label={onGoToCode ? 'Source' : draft ? 'Write a paragraph' : 'Text block'} rows={1}
      value={block.text} autoFocus={autoFocus} maxLength={200000}
      placeholder={onGoToCode ? 'server/workspace.mjs:118–145 or a repository link' : 'Type / for blocks'}
      aria-controls={commands ? menuId : undefined} aria-activedescendant={choices[selected] ? `${menuId}-${selected}` : undefined}
      onKeyDown={keyDown} onChange={event => {
        const text = event.currentTarget.value;
        if (!(event.nativeEvent as InputEvent).isComposing && /^#{1,3} $/.test(text)) {
          onConvert(text.length === 4 ? 'heading-3' : 'heading-2');
          return;
        }
        setCommands(/^\/[a-z\d -]*$/i.test(text) && (block.text === '' || commands));
        setSelected(0);
        onEdit({ ...block, text });
      }} />
    {onGoToCode && <button type="button" className="toolbar-button walkthrough-jump" onClick={onGoToCode}>Go to code</button>}
    {commands && <div className="block-choices" id={menuId} role="listbox" aria-label="Block commands">
      {choices.length ? choices.map(([type, label], index) => <button key={type}
        type="button" className="menu-option" id={`${menuId}-${index}`} role="option" tabIndex={-1}
        aria-selected={index === selected} onMouseDown={event => event.preventDefault()} onClick={() => choose(type)}>{label}</button>)
        : <p className="panel-hint">No matching blocks</p>}
    </div>}
  </div>;
}

function TaskEditor({ block, onEdit }: { block: Extract<Block, { type: 'task' }>; onEdit: BlockProps['onEdit'] }) {
  return <div className="task-editor" data-completed={block.completed}>
    <input type="checkbox" aria-label={block.text.trim() ? `Complete ${block.text.trim()}` : 'Complete task'}
      checked={block.completed} onChange={event => onEdit({ ...block, completed: event.currentTarget.checked })} />
    <textarea data-block-input className="text-block" aria-label="Task" placeholder="What needs doing?" rows={1}
      maxLength={maxTaskText} value={block.text} onChange={event => onEdit({ ...block, text: event.currentTarget.value })} />
    <label className="task-deadline">Due <input type="date" aria-label="Deadline" min="0001-01-01" max="9999-12-31"
      value={block.dueDate ?? ''} onChange={event => {
        if (event.currentTarget.validity.valid) onEdit({ ...block, dueDate: event.currentTarget.value || null });
      }} /></label>
  </div>;
}

export function EditorBlock({ block, index, count, draft, autoFocus, disabled, onEdit, onMove, onRemove, onReplace, onNavigate, onSplit, onConvert, onContinue, onGoToCode }: BlockProps) {
  const number = index + 1;
  return <div className={`editor-block block-${block.type}`} id={`block-${block.id}`} onKeyDownCapture={event => {
    if (!draft && event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      onContinue();
    }
  }}>
    <div className="block-content">
      {block.type === 'heading' && <input data-block-input className={`heading-input level-${block.level}`}
        aria-label={block.level === 2 ? 'Heading' : 'Subheading'} value={block.text} maxLength={500}
        placeholder={block.level === 2 ? 'Heading' : 'Subheading'} onChange={event => onEdit({ ...block, text: event.target.value })}
        onKeyDown={event => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
          event.preventDefault();
          onSplit(event.currentTarget.selectionStart ?? block.text.length, event.currentTarget.selectionEnd ?? block.text.length);
        }} />}
      {block.type === 'paragraph' && <ParagraphEditor block={block} draft={draft} autoFocus={autoFocus}
        onEdit={onEdit} onSplit={onSplit} onConvert={onConvert} onGoToCode={onGoToCode} />}
      {block.type === 'table' && <TableEditor block={block} onEdit={onEdit} />}
      {block.type === 'code' && <CodeEditor block={block} disabled={disabled} onEdit={onEdit} />}
      {block.type === 'mermaid' && <MermaidEditor block={block} onEdit={onEdit} />}
      {block.type === 'task' && <TaskEditor block={block} onEdit={onEdit} />}
      {block.type === 'diagram' && <DiagramPreview key={block.diagramId} id={block.diagramId} flowId={`preview-${block.id}`}
        onReplace={onReplace} onNavigate={onNavigate} />}
    </div>
    {!draft && <div className="block-actions" role="group" aria-label={`Block ${number} actions`}>
      <button className="icon-button" aria-label={`Move block ${number} up`} title="Move block up" disabled={index === 0} onClick={() => onMove(-1)}><ArrowUp size={15} /></button>
      <button className="icon-button" aria-label={`Move block ${number} down`} title="Move block down" disabled={number === count} onClick={() => onMove(1)}><ArrowDown size={15} /></button>
      <button className="icon-button" aria-label={`Remove block ${number}`} title="Remove block" onClick={onRemove}><Trash2 size={15} /></button>
    </div>}
  </div>;
}
