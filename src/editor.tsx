import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, type DragEvent } from 'react';
import { AlignCenterHorizontal, AlignCenterVertical, Check, ChevronsUpDown, Cloud, Focus, Grip, Hand, Minus, MousePointer2, Plus, Redo2, Search, Shapes, Trash2, Undo2 } from 'lucide-react';
import { Background, ConnectionMode, ReactFlow, ReactFlowProvider, useReactFlow, useViewport, type Connection, type EdgeChange, type NodeChange } from '@xyflow/react';
import { awsIconSource, CodeFlowEditorContext, DiagramTextColorContext, edgeTypes, LabelEditContext, LinkedDiagram, makeEdges, makeNodes, nodeTypes, shapeIcons, type LabelTarget } from './diagram';
import { basicShapeGroups, basicShapes, hexColorPattern } from '../shared/diagram.mjs';
import { absolutePosition, awsBoundaries, grid, isBoundary, removeElements, reparent, snapped, type Component, type Connector, type Content, type DiagramSummary, type IconAsset, type PaletteItem, type Point, type Side, type TextSize } from './model';

const paletteTransfer = 'application/x-system-notebook-shape';
const emptySelection = { nodes: new Set<string>(), edges: new Set<string>() };
const flowElementSelector = '.react-flow__node[data-id], .react-flow__edge[data-id]';

function ColorControl({ label, value, fallback, onChange }: {
  label: string; value?: string; fallback: string; onChange: (color?: string) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string>();
  const hex = draft ?? value ?? '';
  const valid = hexColorPattern.test(hex);
  const changed = valid && hex.toLowerCase() !== value?.toLowerCase();
  const invalid = Boolean(hex) && !valid;

  function apply() {
    if (!changed) return;
    onChange(hex.toLowerCase());
    setDraft(undefined);
  }

  return <div className="color-control" role="group" aria-label={label}>
    <label htmlFor={id}>{label}</label>
    <div className="color-fields">
      <input type="color" aria-label={`Pick ${label.toLowerCase()}`} value={valid ? hex.toLowerCase() : value ?? fallback}
        onChange={event => setDraft(event.currentTarget.value)} />
      <input id={id} type="text" placeholder="Default" value={hex} spellCheck={false} autoComplete="off"
        aria-invalid={invalid} aria-describedby={invalid ? `${id}-hint` : undefined}
        onChange={event => setDraft(event.currentTarget.value)}
        onKeyDown={event => { if (event.key === 'Enter') apply(); }} />
    </div>
    {invalid && <p id={`${id}-hint`} className="color-hint">Use a hex color like #287758.</p>}
    <div className="color-actions">
      <button className="secondary" disabled={!changed} onClick={apply}>Apply</button>
      <button className="secondary" disabled={!value && draft === undefined} onClick={() => {
        setDraft(undefined);
        if (value) onChange();
      }}>Reset</button>
    </div>
  </div>;
}

function Palette({ catalog, catalogError, onAdd }: { catalog: IconAsset[]; catalogError: boolean; onAdd: (item: PaletteItem) => void }) {
  const [tab, setTab] = useState<'basic' | 'aws'>('basic');
  const [queries, setQueries] = useState({ basic: '', aws: '' });
  const term = queries[tab].trim().toLowerCase().replace(/[-_\s]+/g, ' ');
  const basicGroups = basicShapeGroups.map(group => ({
    label: group.label,
    items: group.items.filter(item => `${item.label} ${'aliases' in item ? item.aliases : ''}`.toLowerCase().includes(term)),
  })).filter(group => group.items.length > 0);
  const visible = useMemo(() => {
    const matches = term ? catalog.filter(icon => `${icon.title} ${icon.alias ?? ''} ${icon.category}`.toLowerCase().includes(term)) : catalog.filter(icon => icon.featured);
    return matches.sort((a, b) => Number(b.featured) - Number(a.featured) || (a.alias ?? a.title).localeCompare(b.alias ?? b.title));
  }, [catalog, term]);

  function itemButton(item: PaletteItem) {
    const Icon = shapeIcons[item.kind];
    return <button key={item.icon?.id ?? item.kind} className="palette-item" draggable onClick={() => onAdd(item)}
      onDragStart={event => { event.dataTransfer.setData(paletteTransfer, JSON.stringify(item)); event.dataTransfer.effectAllowed = 'copy'; }} title={item.icon?.title ?? item.label}>
      <span className={`palette-symbol symbol-${item.kind}`}>{item.icon ? <img src={item.icon.src} alt="" loading="lazy" /> :
        Icon ? <Icon size={17} strokeWidth={1.8} /> : <span className="trapezium-outline" aria-hidden="true" />}</span>
      <span>{item.label}</span><Grip size={13} className="grip" aria-hidden="true" />
    </button>;
  }

  return <aside className="palette" aria-label="Shape palette">
    <div className="panel-heading"><h2>Shapes</h2><Shapes size={17} /></div>
    <div className="tabs" aria-label="Shape collections">
      <button aria-pressed={tab === 'basic'} onClick={() => setTab('basic')}>Basic</button>
      <button aria-pressed={tab === 'aws'} onClick={() => setTab('aws')}><Cloud size={15} /> AWS</button>
    </div>
    <label className="search"><Search size={15} /><input type="search" value={queries[tab]}
      onChange={event => setQueries({ ...queries, [tab]: event.target.value })}
      placeholder={tab === 'aws' ? 'Find an AWS icon' : 'Find a shape'} aria-label={tab === 'aws' ? 'Find an AWS icon' : 'Find a shape'} /></label>
    <div className="palette-scroll">
      {tab === 'basic' ? <>
        {basicGroups.map(group => <Fragment key={group.label}><h3>{group.label}</h3>{group.items.map(itemButton)}</Fragment>)}
        {!basicGroups.length && <p className="panel-hint">No matching shapes.</p>}
      </> : <>
        {!term && <><h3>Boundaries</h3>{awsBoundaries.map(itemButton)}</>}
        <h3>{term ? 'Search results' : 'Common services'}</h3>
        {catalogError && <p className="panel-hint" role="alert">The icon catalog could not load.</p>}
        {term && !catalogError && visible.length === 0 && <p className="panel-hint">No matching icons.</p>}
        {visible.map(icon => itemButton({ kind: 'aws', label: icon.alias ?? icon.title, icon }))}
      </>}
    </div>
    <p className="palette-hint">Click a shape to add it, or drag it onto the canvas.</p>
  </aside>;
}

function ZoomControls() {
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  const { zoom } = useViewport();
  return <div className="floating zoom-controls" aria-label="Canvas zoom">
    <button className="icon-button" aria-label="Zoom out" title="Zoom out" onClick={() => void zoomOut({ duration: 150 })}><Minus size={16} /></button>
    <span>{Math.round(zoom * 100)}%</span>
    <button className="icon-button" aria-label="Zoom in" title="Zoom in" onClick={() => void zoomIn({ duration: 150 })}><Plus size={16} /></button>
    <i /><button className="icon-button" aria-label="Fit diagram" title="Fit diagram" onClick={() => void fitView({ duration: 180, padding: 0.22, maxZoom: 1 })}><Focus size={17} /></button>
  </div>;
}

function newComponent(item: PaletteItem, position: Point): Component {
  const container = isBoundary(item.kind);
  return {
    id: crypto.randomUUID(), kind: item.kind, label: item.label, size: 'medium', position,
    width: container ? 320 : item.kind === 'aws' ? 144 : item.kind === 'circle' ? 112 : 160,
    height: container ? 224 : item.kind === 'aws' || item.kind === 'flow-decision' ? 104 : item.kind === 'circle' ? 112 : 64,
    iconId: item.icon?.id,
  };
}

function newConnector(connection: Connection): Connector {
  return { id: crypto.randomUUID(), source: connection.source, target: connection.target,
    sourceHandle: (connection.sourceHandle ?? undefined) as Side | undefined,
    targetHandle: (connection.targetHandle ?? undefined) as Side | undefined,
    label: '', size: 'medium', dashed: false };
}

type EditorProps = {
  content: Content; onEdit: (content: Content) => void; catalog: IconAsset[]; catalogError: boolean;
  diagramId: string; diagrams: DiagramSummary[]; onRefreshDiagrams: () => void;
};

function Surface({ content, onEdit, catalog, catalogError, diagramId, diagrams, onRefreshDiagrams }: EditorProps) {
  const [selection, setSelection] = useState(emptySelection);
  const [pan, setPan] = useState(false);
  const [snap, setSnap] = useState(true);
  const [draft, setDraft] = useState<Component[] | null>(null);
  const draftRef = useRef<Component[] | null>(null);
  const past = useRef<Content[]>([]);
  const future = useRef<Content[]>([]);
  const dropOffset = useRef(0);
  const [labelTarget, setLabelTarget] = useState<LabelTarget | null>(null);
  const renderArea = useRef<HTMLDivElement>(null);
  const { screenToFlowPosition } = useReactFlow();
  const nodes = useMemo(() => makeNodes(draft ?? content.nodes, selection.nodes), [content.nodes, draft, selection.nodes]);
  const edges = useMemo(() => makeEdges(content.edges, selection.edges), [content.edges, selection.edges]);
  const singleNode = selection.nodes.size === 1 && selection.edges.size === 0 ? content.nodes.find(node => selection.nodes.has(node.id)) : undefined;
  const singleEdge = selection.edges.size === 1 && selection.nodes.size === 0 ? content.edges.find(edge => selection.edges.has(edge.id)) : undefined;
  const selectionCount = selection.nodes.size + selection.edges.size;
  const targets = useMemo(() => new Map(diagrams.filter(diagram => diagram.id !== diagramId)
    .sort((a, b) => a.title.localeCompare(b.title)).map(diagram => [diagram.id, diagram.title])), [diagramId, diagrams]);

  const commit = useCallback((next: Content) => {
    past.current = [...past.current.slice(-79), content];
    future.current = [];
    onEdit(next);
  }, [content, onEdit]);

  function startLabelEdit(element: Element) {
    if (pan) return false;
    const edgeLabel = element.getAttribute('data-edge-id');
    const id = edgeLabel ?? element.getAttribute('data-id');
    if (id === null) return false;
    const kind = edgeLabel !== null || element.classList.contains('react-flow__edge') ? 'edge' : 'node';
    setSelection({ nodes: new Set(kind === 'node' ? [id] : []), edges: new Set(kind === 'edge' ? [id] : []) });
    setLabelTarget({ kind, id });
    return true;
  }

  const finishLabelEdit = useCallback((value?: string, restoreFocus = false) => {
    if (!labelTarget) return;
    const { kind, id, justAdded } = labelTarget;
    setLabelTarget(null);
    if (value !== undefined) {
      if (kind === 'node' && content.nodes.some(node => node.id === id && node.label !== value)) {
        const next = { ...content, nodes: content.nodes.map(node => node.id === id ? { ...node, label: value } : node) };
        if (justAdded) onEdit(next);
        else commit(next);
      }
      if (kind === 'edge' && content.edges.some(edge => edge.id === id && edge.label !== value)) {
        commit({ ...content, edges: content.edges.map(edge => edge.id === id ? { ...edge, label: value } : edge) });
      }
    }
    if (restoreFocus) {
      renderArea.current?.querySelector<HTMLElement | SVGElement>(
        `.react-flow__${kind}[data-id="${CSS.escape(id)}"]`,
      )?.focus({ preventScroll: true });
    }
  }, [commit, content, labelTarget, onEdit]);
  const labelEdit = useMemo(() => labelTarget ? { target: labelTarget, finish: finishLabelEdit } : null,
    [labelTarget, finishLabelEdit]);

  const undo = useCallback(() => {
    const previous = past.current.pop();
    if (!previous) return;
    future.current.push(content);
    setSelection(emptySelection);
    onEdit(previous);
  }, [content, onEdit]);

  const redo = useCallback(() => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(content);
    setSelection(emptySelection);
    onEdit(next);
  }, [content, onEdit]);

  const remove = useCallback(() => {
    if (!selection.nodes.size && !selection.edges.size) return;
    commit(removeElements(content, selection.nodes, selection.edges));
    setSelection(emptySelection);
  }, [commit, content, selection]);

  useEffect(() => {
    function shortcuts(event: KeyboardEvent) {
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable], [role="dialog"]')) return;
      if ((event.ctrlKey || event.metaKey) && (event.key.toLowerCase() === 'z' || event.key.toLowerCase() === 'y')) {
        event.preventDefault();
        if (event.shiftKey || event.key.toLowerCase() === 'y') redo();
        else undo();
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        remove();
      }
    }
    window.addEventListener('keydown', shortcuts);
    return () => window.removeEventListener('keydown', shortcuts);
  }, [undo, redo, remove]);

  function add(item: PaletteItem, screen?: { x: number; y: number }) {
    const rect = renderArea.current?.getBoundingClientRect();
    if (!rect) return;
    const offset = (dropOffset.current++ % 7) * 23;
    const position = screenToFlowPosition(screen ?? { x: rect.left + rect.width * 0.46 + offset, y: rect.top + rect.height * 0.38 + offset }, { snapToGrid: snap });
    const node = newComponent(item, position);
    const ids = new Set([node.id]);
    commit({ ...content, nodes: reparent([...content.nodes, node], ids) });
    setSelection({ nodes: ids, edges: new Set() });
  }

  function quickAdd(source: Component, item: PaletteItem) {
    const byId = new Map(content.nodes.map(node => [node.id, node]));
    const origin = absolutePosition(source, byId);
    const next = newComponent(item, { x: origin.x, y: origin.y + source.height + 2 * grid });
    next.position.x += (source.width - next.width) / 2;
    if (snap) {
      next.position.x = snapped(next.position.x);
      next.position.y = Math.ceil(next.position.y / grid) * grid;
    }
    const ids = new Set([next.id]);
    while (next.position.y <= 100000) {
      const updated = reparent([...content.nodes, next], ids);
      const parentId = updated[updated.length - 1].parentId;
      const { x, y } = next.position;
      const lowestOverlap = content.nodes.reduce((bottom, sibling) => {
        if (sibling.id === source.id ||
          (sibling.parentId !== source.parentId && sibling.parentId !== parentId)) return bottom;
        const position = absolutePosition(sibling, byId);
        return position.x < x + next.width && position.x + sibling.width > x &&
          position.y < y + next.height && position.y + sibling.height > y ? Math.max(bottom, position.y + sibling.height) : bottom;
      }, y);
      if (lowestOverlap === y) {
        const edge = newConnector({ source: source.id, target: next.id, sourceHandle: 'bottom', targetHandle: 'top' });
        commit({ ...content, nodes: updated, edges: [...content.edges, edge] });
        setSelection({ nodes: ids, edges: new Set() });
        setLabelTarget({ kind: 'node', id: next.id, justAdded: true });
        return;
      }
      next.position.y = snap ? Math.ceil(lowestOverlap / grid) * grid : lowestOverlap;
    }
  }

  function drop(event: DragEvent) {
    const data = event.dataTransfer.getData(paletteTransfer);
    if (!data) return;
    event.preventDefault();
    try {
      const info: PaletteItem = JSON.parse(data);
      const item = info.kind === 'aws'
        ? catalog.find(icon => icon.id === info.icon?.id)
        : [...basicShapes, ...awsBoundaries].find(shape => shape.kind === info.kind);
      if (item && 'kind' in item) add(item, { x: event.clientX, y: event.clientY });
      if (item && 'id' in item) add({ kind: 'aws', label: item.alias ?? item.title, icon: item }, { x: event.clientX, y: event.clientY });
    } catch { /* Ignore drops from outside the palette. */ }
  }

  function updateNodes(changes: NodeChange[]) {
    const selected = changes.filter(change => change.type === 'select');
    if (selected.length) setSelection(previous => {
      const ids = new Set(previous.nodes);
      for (const change of selected) {
        if (change.selected) ids.add(change.id);
        else ids.delete(change.id);
      }
      return { ...previous, nodes: ids };
    });
    const movement = changes.filter((change): change is Extract<NodeChange, { type: 'position' | 'dimensions' }> =>
      (change.type === 'position' && Boolean(change.position)) || (change.type === 'dimensions' && change.resizing !== undefined));
    if (!movement.length) return;
    const next = (draftRef.current ?? content.nodes).map(item => {
      let updated = item;
      for (const change of movement) {
        if (change.id !== item.id) continue;
        if (change.type === 'position' && change.position) updated = { ...updated, position: change.position };
        if (change.type === 'dimensions' && change.dimensions) updated = { ...updated, ...change.dimensions };
      }
      return updated;
    });
    if (movement.some(change => change.type === 'dimensions' && change.resizing === false)) {
      draftRef.current = null;
      setDraft(null);
      commit({ ...content, nodes: next });
    } else if (draftRef.current || movement.some(change => change.type === 'dimensions' || (change.type === 'position' && change.dragging))) {
      draftRef.current = next;
      setDraft(next);
    } else {
      commit({ ...content, nodes: reparent(next, new Set(movement.map(change => change.id))) });
    }
  }

  function updateEdges(changes: EdgeChange[]) {
    const selected = changes.filter(change => change.type === 'select');
    if (!selected.length) return;
    setSelection(previous => {
      const ids = new Set(previous.edges);
      for (const change of selected) {
        if (change.selected) ids.add(change.id);
        else ids.delete(change.id);
      }
      return { ...previous, edges: ids };
    });
  }

  function connect(connection: Connection) {
    if (connection.source === connection.target) return;
    const duplicate = content.edges.some(edge => edge.source === connection.source && edge.target === connection.target &&
      edge.sourceHandle === connection.sourceHandle && edge.targetHandle === connection.targetHandle);
    if (duplicate) return;
    const edge = newConnector(connection);
    commit({ ...content, edges: [...content.edges, edge] });
    setSelection({ nodes: new Set(), edges: new Set([edge.id]) });
  }

  function align(axis: 'x' | 'y') {
    const byId = new Map(content.nodes.map(node => [node.id, node]));
    const selected = content.nodes.filter(node => selection.nodes.has(node.id));
    const dimension = axis === 'x' ? 'width' : 'height';
    const center = selected.reduce((total, node) => total + absolutePosition(node, byId)[axis] + node[dimension] / 2, 0) / selected.length;
    const nodes = content.nodes.map(node => {
      if (!selection.nodes.has(node.id)) return node;
      let ancestor = node.parentId;
      while (ancestor) {
        if (selection.nodes.has(ancestor)) return node;
        ancestor = byId.get(ancestor)?.parentId;
      }
      const parent = node.parentId ? byId.get(node.parentId) : undefined;
      const origin = parent ? absolutePosition(parent, byId)[axis] : 0;
      return { ...node, position: { ...node.position, [axis]: center - origin - node[dimension] / 2 } };
    });
    commit({ ...content, nodes: reparent(nodes, selection.nodes) });
  }

  function editSelection(update: { size?: TextSize; dashed?: boolean } | { textColor: string | undefined }) {
    if (singleNode) commit({ ...content, nodes: content.nodes.map(node => node.id === singleNode.id ? { ...node, ...update } : node) });
    if (singleEdge) commit({ ...content, edges: content.edges.map(edge => edge.id === singleEdge.id ? { ...edge, ...update } : edge) });
  }

  function editNodeColor(key: 'fillColor' | 'iconTint', color?: string) {
    if (singleNode) commit({ ...content, nodes: content.nodes.map(node => node.id === singleNode.id ? { ...node, [key]: color } : node) });
  }

  function linkSubprocess(linkedDiagramId?: string) {
    if (singleNode?.kind !== 'flow-subprocess' || singleNode.linkedDiagramId === linkedDiagramId) return;
    commit({ ...content, nodes: content.nodes.map(node => node.id === singleNode.id ? { ...node, linkedDiagramId } : node) });
  }

  return <div className="editor-layout">
    <Palette catalog={catalog} catalogError={catalogError} onAdd={add} />
    <main className="canvas" ref={renderArea} data-text-style={content.style} data-tool={pan ? 'pan' : 'select'}
      aria-label="Diagram canvas" style={{ backgroundColor: content.backgroundColor }} onDrop={drop}
      onDoubleClickCapture={event => {
        if (!(event.target instanceof Element) || event.target.closest('textarea, button, a, .react-flow__handle, .react-flow__resize-control')) return;
        const element = event.target.closest(`${flowElementSelector}, .edge-label[data-edge-id]`);
        if (element && startLabelEdit(element)) {
          // Handle the gesture before the flow pane receives it as a zoom command.
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      onKeyDown={event => {
        if (event.key === 'F2' && !event.repeat && event.target instanceof Element &&
          event.target.matches(flowElementSelector) && startLabelEdit(event.target)) event.preventDefault();
      }}
      onDragOver={event => { if (event.dataTransfer.types.includes(paletteTransfer)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; } }}>
      <DiagramTextColorContext.Provider value={content.textColor}><LabelEditContext.Provider value={labelEdit}>
      <CodeFlowEditorContext.Provider value={{ targets, quickAdd: !pan && selectionCount === 1 ? quickAdd : undefined }}>
        <ReactFlow id="editor" nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} onNodesChange={updateNodes}
          onEdgesChange={updateEdges} onConnect={connect} onNodeDragStop={(_event, node, moved) => {
            const current = draftRef.current;
            setDraft(null);
            draftRef.current = null;
            if (current) commit({ ...content, nodes: reparent(current, new Set([node.id, ...moved.map(item => item.id)])) });
          }} onPaneClick={() => setSelection(emptySelection)}
          fitView={content.nodes.length > 0} fitViewOptions={{ padding: 0.22, maxZoom: 1 }}
          connectionMode={ConnectionMode.Loose} onlyRenderVisibleElements={false} snapToGrid={snap} snapGrid={[grid, grid]}
          minZoom={0.1} maxZoom={2.5} panOnDrag={pan ? true : [1, 2]} selectionOnDrag={!pan} elementsSelectable={!pan}
          nodesDraggable={!pan} multiSelectionKeyCode={['Control', 'Meta', 'Shift']} deleteKeyCode={null}
          elevateNodesOnSelect={false} proOptions={{ hideAttribution: true }}>
          <Background color="#aabcc3" gap={grid} size={1.1} />
        </ReactFlow>
      </CodeFlowEditorContext.Provider>
      </LabelEditContext.Provider></DiagramTextColorContext.Provider>
      <div className="floating canvas-tools" aria-label="Canvas tools">
        <button className={`icon-button ${!pan ? 'active' : ''}`} aria-label="Select tool" aria-pressed={!pan} title="Select tool" onClick={() => setPan(false)}><MousePointer2 size={17} /></button>
        <button className={`icon-button ${pan ? 'active' : ''}`} aria-label="Pan tool" aria-pressed={pan} title="Pan tool" onClick={() => setPan(true)}><Hand size={17} /></button>
        <i />
        <button className="icon-button" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!past.current.length} onClick={undo}><Undo2 size={17} /></button>
        <button className="icon-button" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!future.current.length} onClick={redo}><Redo2 size={17} /></button>
        <i />
        <button className={`icon-button ${snap ? 'active' : ''}`} aria-label="Snap to grid" aria-pressed={snap} title="Snap to grid" onClick={() => setSnap(!snap)}><Grip size={17} /></button>
      </div>
      {content.nodes.length === 0 && <div className="blank-canvas">
        <div className="blank-art" aria-hidden="true"><span><Shapes size={24} /></span><i /><span><Cloud size={25} /></span></div>
        <h2>Start with a shape</h2><p>Add a component from the palette, then drag between its connection points.</p>
      </div>}
      <span className="canvas-count">{content.nodes.length} {content.nodes.length === 1 ? 'shape' : 'shapes'} · {content.edges.length} {content.edges.length === 1 ? 'connection' : 'connections'}</span>
      <ZoomControls />
    </main>
    <aside className="inspector" aria-label="Properties">
      <div className="panel-heading"><h2>{selectionCount ? 'Properties' : 'Diagram style'}</h2><ChevronsUpDown size={16} /></div>
      <div className="inspector-body">
        {(singleNode || singleEdge) && <>
          {singleNode?.kind === 'flow-subprocess' && <>
            <label htmlFor="subprocess-target">Linked diagram</label>
            <select id="subprocess-target" value={singleNode.linkedDiagramId ?? ''} onFocus={onRefreshDiagrams}
              onChange={event => linkSubprocess(event.target.value || undefined)}>
              <option value="">No linked diagram</option>
              {singleNode.linkedDiagramId && !targets.has(singleNode.linkedDiagramId) &&
                <option value={singleNode.linkedDiagramId} disabled>Linked diagram unavailable</option>}
              {[...targets].map(([id, title]) => <option key={id} value={id}>{title}</option>)}
            </select>
            {singleNode.linkedDiagramId && <div className="subprocess-link-actions">
              <LinkedDiagram id={singleNode.linkedDiagramId} title={targets.get(singleNode.linkedDiagramId)} />
              <button type="button" className="secondary" onClick={() => linkSubprocess()}>Clear link</button>
            </div>}
          </>}
          <label htmlFor="element-size">Text size</label>
          <select id="element-size" value={singleNode?.size ?? singleEdge?.size} onChange={event => editSelection({ size: event.target.value as TextSize })}>
            <option value="small">Small</option><option value="medium">Medium</option><option value="large">Large</option>
          </select>
          {singleEdge && <><label htmlFor="line-style">Line style</label><select id="line-style" value={singleEdge.dashed ? 'dashed' : 'solid'} onChange={event => editSelection({ dashed: event.target.value === 'dashed' })}><option value="solid">Solid</option><option value="dashed">Dashed</option></select></>}
          <Fragment key={singleNode ? `node:${singleNode.id}` : `edge:${singleEdge?.id}`}>
            {singleNode && <ColorControl label="Fill color" value={singleNode.fillColor}
              fallback={isBoundary(singleNode.kind) ? '#e3f2f0' : singleNode.kind === 'note' ? '#ffffe8' : '#ffffff'}
              onChange={color => editNodeColor('fillColor', color)} />}
            <ColorControl label="Text color" value={singleNode?.textColor ?? singleEdge?.textColor}
              fallback={content.textColor ?? (singleEdge ? '#344d58' : '#203b45')} onChange={textColor => editSelection({ textColor })} />
            {singleNode && awsIconSource(singleNode) && <ColorControl label="Icon tint" value={singleNode.iconTint}
              fallback="#287758" onChange={color => editNodeColor('iconTint', color)} />}
          </Fragment>
        </>}
        {selection.nodes.size > 1 && <div className="align-actions"><button className="secondary" onClick={() => align('x')}><AlignCenterHorizontal size={16} /> Align centers</button><button className="secondary" onClick={() => align('y')}><AlignCenterVertical size={16} /> Align middles</button></div>}
        {selectionCount > 0 && <button className="danger-text remove" onClick={remove}><Trash2 size={16} /> Remove {selectionCount === 1 ? 'selection' : `${selectionCount} items`}</button>}
        {selectionCount === 0 && <>
          <ColorControl label="Canvas background" value={content.backgroundColor} fallback="#f5f9f9"
            onChange={backgroundColor => commit({ ...content, backgroundColor })} />
          <ColorControl label="Default text color" value={content.textColor} fallback="#203b45"
            onChange={textColor => commit({ ...content, textColor })} />
          <h3>Canvas text</h3>
          <button className={`style-choice ${content.style === 'handwritten' ? 'chosen' : ''}`} aria-pressed={content.style === 'handwritten'} onClick={() => { if (content.style !== 'handwritten') commit({ ...content, style: 'handwritten' }); }}>
            <span className="style-preview handwritten-preview">Aa</span><span>Handwritten</span>{content.style === 'handwritten' && <Check size={15} />}
          </button>
          <button className={`style-choice ${content.style === 'clean' ? 'chosen' : ''}`} aria-pressed={content.style === 'clean'} onClick={() => { if (content.style !== 'clean') commit({ ...content, style: 'clean' }); }}>
            <span className="style-preview">Aa</span><span>Clean</span>{content.style === 'clean' && <Check size={15} />}
          </button>
        </>}
      </div>
    </aside>
  </div>;
}

export function Editor(props: EditorProps) {
  return <ReactFlowProvider><Surface {...props} /></ReactFlowProvider>;
}
