import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import {
  AppWindow, ArrowLeftRight, Boxes, Braces, Cable, Circle, Cloud, Columns3, Database, Diamond, ExternalLink, Fingerprint, Gauge,
  Globe2, HardDrive, KeyRound, Layers, ListOrdered, MemoryStick, Network, Route, Router,
  Plus, RectangleHorizontal, Server, ShieldCheck, ShieldEllipsis, Square, StickyNote, Timer, UserRound, Waypoints, Webhook,
  type LucideIcon,
} from 'lucide-react';
import { BaseEdge, EdgeLabelRenderer, getSmoothStepPath, Handle, MarkerType, NodeResizer, Position, type Edge, type EdgeProps, type Node, type NodeProps } from '@xyflow/react';
import { codeFlowShapes } from '../shared/diagram.mjs';
import { isBoundary, isCodeFlow, parentFirst, textSizes, type Component, type Connector, type Kind, type PaletteItem } from './model';
import { tintedIcon } from './icon-tint';
import { parseNoteLabel } from './note-label';

export const shapeIcons = {
  circle: Circle, rectangle: RectangleHorizontal, trapezium: null,
  'flow-start': RectangleHorizontal, 'flow-end': RectangleHorizontal, 'flow-step': Square,
  'flow-decision': Diamond, 'flow-subprocess': Columns3,
  person: UserRound, application: AppWindow, service: Server, database: Database,
  external: Globe2, note: StickyNote, boundary: Square, aws: Cloud,
  region: Globe2, vpc: Network, az: Layers, subnet: Boxes,
  api: Cable, 'event-bus': Waypoints, gateway: Router, 'reverse-proxy': ArrowLeftRight,
  queue: ListOrdered, 'load-balancer': Route, webhook: Webhook,
  authentication: Fingerprint, jwt: Braces, 'identity-provider': ShieldCheck,
  'secrets-vault': KeyRound, firewall: ShieldEllipsis,
  cache: MemoryStick, 'object-storage': HardDrive, worker: Boxes, scheduler: Timer, monitoring: Gauge,
} satisfies Record<Kind, LucideIcon | null>;
export const PreviewContext = createContext(false);
export const DiagramTextColorContext = createContext<string | undefined>(undefined);
export type LabelTarget = { kind: 'node' | 'edge'; id: string; justAdded?: boolean };
export const LabelEditContext = createContext<{
  target: LabelTarget;
  finish: (value?: string, restoreFocus?: boolean) => void;
} | null>(null);
export const CodeFlowEditorContext = createContext<{
  quickAdd?: (source: Component, item: PaletteItem) => void;
  targets: ReadonlyMap<string, string>;
} | null>(null);
const sides = { top: Position.Top, right: Position.Right, bottom: Position.Bottom, left: Position.Left };
const awsBoundaryIcons: Partial<Record<Kind, string>> = { region: 'region', vpc: 'vpc', subnet: 'subnet' };

export function awsIconSource(item: Component) {
  const icon = item.kind === 'aws' ? item.iconId : awsBoundaryIcons[item.kind];
  if (icon) return `/generated/aws/${item.kind === 'aws' ? '' : 'group-'}${icon}.svg`;
}

function AwsIcon({ source, tint, className }: { source: string; tint?: string; className?: string }) {
  const [resolved, setResolved] = useState<{ source: string; tint: string; url: string }>();
  useEffect(() => {
    if (!tint) return;
    let active = true;
    void tintedIcon(source, tint).then(url => {
      if (active) setResolved({ source, tint, url });
    }).catch(() => { /* Keep the original artwork visible if tinting fails. */ });
    return () => { active = false; };
  }, [source, tint]);

  const url = resolved && resolved.source === source && resolved.tint === tint ? resolved.url : source;
  return <img className={className} src={url} alt="" data-icon-source={tint ? source : undefined} data-icon-tint={tint} />;
}

type FlowNode = Node<{ item: Component; hasChildren: boolean; noteParts?: ReturnType<typeof parseNoteLabel> }, 'component'>;
type FlowEdge = Edge<{ item: Connector }, 'connector'>;

export function makeNodes(nodes: Component[], selection = new Set<string>()): FlowNode[] {
  const parentIds = new Set(nodes.map(item => item.parentId));
  return parentFirst(nodes).map(item => {
    const boundary = isBoundary(item.kind);
    const noteParts = item.kind === 'note' ? parseNoteLabel(item.label) : undefined;
    const label = noteParts?.map(({ kind, text }) => kind === 'block' ? `\n${text}\n` : text).join('') ?? item.label;
    return {
      id: item.id, type: 'component', position: item.position, parentId: item.parentId,
      width: item.width, height: item.height, selected: selection.has(item.id),
      ariaLabel: label || item.kind, data: { item, hasChildren: parentIds.has(item.id), noteParts },
      dragHandle: boundary ? '.boundary-heading, .boundary-frame' : undefined,
      style: boundary ? { pointerEvents: 'none' } : undefined,
      zIndex: boundary ? -1 : isCodeFlow(item.kind) && selection.has(item.id) ? 2 : 0,
    };
  });
}

export function makeEdges(edges: Connector[], selection = new Set<string>()): FlowEdge[] {
  return edges.map(item => ({
    id: item.id, type: 'connector', source: item.source, target: item.target,
    sourceHandle: item.sourceHandle, targetHandle: item.targetHandle,
    markerEnd: { type: MarkerType.ArrowClosed, color: '#53697c', width: 19, height: 19 },
    selected: selection.has(item.id), ariaLabel: item.label || 'Connector', zIndex: 1, data: { item },
  }));
}

function InlineLabel({ label, name, className, fontSize, color, codeHint, finish }: {
  label: string; name: string; className?: string; fontSize?: number; color?: string; codeHint?: boolean;
  finish: (value?: string, restoreFocus?: boolean) => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const finished = useRef(false);
  const hintId = useId();

  useLayoutEffect(() => {
    const input = field.current!;
    input.focus({ preventScroll: true });
    input.select();
    // Canvas gestures can prevent native focus changes on pointer down.
    function blurOnClickAway(event: PointerEvent) {
      if (event.target !== input) input.blur();
    }
    document.addEventListener('pointerdown', blurOnClickAway, true);
    return () => document.removeEventListener('pointerdown', blurOnClickAway, true);
  }, []);

  function close(value?: string, restoreFocus = false) {
    if (finished.current) return;
    finished.current = true;
    finish(value, restoreFocus);
  }

  const input = <textarea ref={field} className={`inline-label-editor nodrag nopan nowheel ${className ?? ''}`}
    aria-label={name} aria-describedby={codeHint ? hintId : undefined} defaultValue={label} maxLength={300} rows={1}
    style={{ fontSize, color, backgroundColor: color ? 'transparent' : undefined }}
    onClick={event => event.stopPropagation()}
    onBlur={event => close(event.currentTarget.value)}
    onKeyDown={event => {
      event.stopPropagation();
      if (event.nativeEvent.isComposing) return;
      if (event.key === 'Escape' || (event.key === 'Enter' && !event.shiftKey)) {
        event.preventDefault();
        close(event.key === 'Escape' ? undefined : event.currentTarget.value, true);
      }
    }} />;

  return codeHint ? <div className="note-label-editor">
    {input}
    <span id={hintId}>Use <code>`code`</code> inline or put <code>```</code> on lines above and below a snippet.</span>
  </div> : input;
}

function ConnectionHandles() {
  return Object.entries(sides).map(([side, position]) => <Handle key={side} id={side} type="source" position={position} />);
}

function AddNextStep({ onAdd }: { onAdd: (item: PaletteItem) => void }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const choices = useRef<HTMLDivElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    if (open) choices.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [open]);

  return <div className="flow-quick-add nodrag nopan" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }} onKeyDown={event => {
    if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
    if (event.key !== 'Escape' || !open) return;
    event.stopPropagation();
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  }}>
    <button type="button" className="flow-node-action" ref={button} aria-label="Add next step" title="Add next step"
      aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}><Plus size={15} /></button>
    {open && <div id={id} className="menu flow-add-choices" ref={choices} role="group" aria-label="Next step shape">
      {codeFlowShapes.slice(1).map(item => {
        const Icon = shapeIcons[item.kind];
        return <button type="button" key={item.kind} className="menu-option" onClick={() => {
          button.current?.focus({ preventScroll: true });
          setOpen(false);
          onAdd(item);
        }}><Icon size={15} />{item.label}</button>;
      })}
    </div>}
  </div>;
}

export function LinkedDiagram({ id, title, onCanvas = false }: { id: string; title?: string; onCanvas?: boolean }) {
  const label = title ? `Open linked diagram: ${title} (new tab)` : 'Linked diagram unavailable';
  const className = onCanvas ? 'flow-node-action flow-linked-action nodrag nopan' : undefined;
  if (!title) return onCanvas ? <span className={className} title={label} aria-label={label} role="img"><ExternalLink size={13} /></span> : null;
  return <a className={className} href={`/diagrams/${encodeURIComponent(id)}`} target="_blank" rel="noopener noreferrer"
    aria-label={onCanvas ? label : undefined} title={label} onClick={onCanvas ? event => event.stopPropagation() : undefined}>
    {onCanvas ? <ExternalLink size={13} /> : 'Open linked diagram (new tab)'}
  </a>;
}

function ComponentNode({ data: { item, hasChildren, noteParts }, selected }: NodeProps<FlowNode>) {
  const preview = useContext(PreviewContext);
  const edit = useContext(LabelEditContext);
  const flowEditor = useContext(CodeFlowEditorContext);
  const defaultTextColor = useContext(DiagramTextColorContext);
  const color = item.textColor ?? defaultTextColor;
  const editing = !preview && edit?.target.kind === 'node' && edit.target.id === item.id;
  const Icon = shapeIcons[item.kind];
  const awsIcon = awsIconSource(item);
  const fontSize = textSizes[item.size];
  const boundary = isBoundary(item.kind);
  const circle = item.kind === 'circle';
  const resizer = !preview && <NodeResizer isVisible={selected} minWidth={boundary ? 120 : 80}
    minHeight={boundary ? 88 : circle ? 80 : 48} maxWidth={12000} maxHeight={12000} keepAspectRatio={circle} />;
  if (boundary) {
    return <div className={`boundary boundary-${item.kind} ${selected ? 'is-selected' : ''}`} data-export-part
      style={{ backgroundColor: item.fillColor && `color-mix(in srgb, ${item.fillColor} 25%, transparent)` }}>
      {!preview && <div className="boundary-frame" aria-hidden="true" />}
      {resizer}
      <div className="boundary-heading diagram-type" style={{ fontSize }} data-export-part>
        {awsIcon ? <AwsIcon source={awsIcon} tint={item.iconTint} /> : Icon && <Icon size={16} />}
        {editing ? <InlineLabel name="Boundary title" label={item.label} color={color} finish={edit.finish} /> : <span style={{ color }}>{item.label}</span>}
      </div>
      <ConnectionHandles />
    </div>;
  }
  const codeFlow = isCodeFlow(item.kind);
  const geometric = circle || item.kind === 'rectangle' || item.kind === 'trapezium' || codeFlow;
  const fill = item.kind === 'flow-decision' ? { '--decision-fill': item.fillColor } as CSSProperties
    : item.kind === 'trapezium'
    ? { '--trapezium-fill': item.fillColor } as CSSProperties
    : { backgroundColor: item.fillColor };
  return <div className={`component component-${item.kind} ${geometric ? 'component-geometry' : ''} ${hasChildren ? 'has-children' : ''} ${selected ? 'is-selected' : ''}`} data-export-part style={fill}>
    {awsIcon ? <AwsIcon className="node-aws-icon" source={awsIcon} tint={item.iconTint} /> :
      !geometric && Icon && <span className="node-symbol"><Icon size={20} strokeWidth={1.7} /></span>}
    {item.kind === 'trapezium' && <span className="trapezium-outline" aria-hidden="true" />}
    {item.kind === 'flow-decision' && <span className="decision-outline" aria-hidden="true" />}
    {editing
      ? <InlineLabel name="Label" label={item.label} className="node-label diagram-type" fontSize={fontSize} color={color}
        codeHint={item.kind === 'note'} finish={edit.finish} />
      : <span className="node-label diagram-type" style={{ fontSize, color }} data-export-part>
        {noteParts?.map(({ kind, text }, index) => kind === 'text' ? text :
          <code key={index} className={kind === 'block' ? 'note-code-block' : undefined}>{text}</code>) ?? item.label}
      </span>}
    {resizer}
    <ConnectionHandles />
    {!preview && flowEditor && item.linkedDiagramId && <LinkedDiagram id={item.linkedDiagramId}
      title={flowEditor.targets.get(item.linkedDiagramId)} onCanvas />}
    {!preview && codeFlow && selected && !editing && flowEditor?.quickAdd &&
      <AddNextStep onAdd={next => flowEditor.quickAdd?.(item, next)} />}
  </div>;
}

function ConnectorEdge(props: EdgeProps<FlowEdge>) {
  const preview = useContext(PreviewContext);
  const edit = useContext(LabelEditContext);
  const defaultTextColor = useContext(DiagramTextColorContext);
  const item = props.data?.item;
  const editing = !preview && edit?.target.kind === 'edge' && edit.target.id === props.id;
  const [path, x, y] = getSmoothStepPath(props);
  return <>
    <BaseEdge id={props.id} path={path} markerEnd={props.markerEnd} style={{ stroke: props.selected ? '#087e70' : '#53697c', strokeWidth: 1.7, strokeDasharray: item?.dashed ? '6 5' : undefined }} />
    {item && (item.label || editing) && <EdgeLabelRenderer>
      <div className={`edge-label diagram-type nopan ${props.selected ? 'is-selected' : ''}`} data-export-part data-edge-id={item.id}
        style={{ fontSize: textSizes[item.size], color: item.textColor ?? defaultTextColor, transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}>
        {editing ? <InlineLabel name="Connection label" label={item.label} finish={edit.finish} /> : item.label}
      </div>
    </EdgeLabelRenderer>}
  </>;
}

export const nodeTypes = { component: ComponentNode };
export const edgeTypes = { connector: ConnectorEdge };
