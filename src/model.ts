import { boundaries, codeFlowShapes, type shapes } from '../shared/diagram.mjs';

export type Boundary = 'boundary' | 'region' | 'vpc' | 'az' | 'subnet';
export type Kind = (typeof shapes)[number];
export type TextSize = 'small' | 'medium' | 'large';
export type Point = { x: number; y: number };
export type Side = 'top' | 'right' | 'bottom' | 'left';
export type Component = {
  id: string; kind: Kind; label: string; size: TextSize; position: Point;
  width: number; height: number; parentId?: string; iconId?: string; linkedDiagramId?: string;
  fillColor?: string; textColor?: string; iconTint?: string;
};
export type Connector = {
  id: string; source: string; target: string; sourceHandle?: Side; targetHandle?: Side;
  label: string; size: TextSize; dashed: boolean;
  textColor?: string;
};
export type Content = {
  title: string; style: 'handwritten' | 'clean'; nodes: Component[]; edges: Connector[];
  backgroundColor?: string; textColor?: string;
};
export type DiagramSummary = { id: string; title: string; revision: number; updatedAt: string };
export type Diagram = Content & DiagramSummary & { version: 1 };
export type IconAsset = { id: string; title: string; alias?: string; category: string; src: string; featured: boolean };
export type PaletteItem = { kind: Kind; label: string; icon?: IconAsset };

export const isBoundary = (kind: Kind): kind is Boundary => boundaries.includes(kind);
export const isCodeFlow = (kind: Kind) => codeFlowShapes.some(shape => shape.kind === kind);
export const textSizes = { small: 13, medium: 17, large: 22 };
export const awsBoundaries: PaletteItem[] = [
  { kind: 'region', label: 'AWS Region' }, { kind: 'vpc', label: 'VPC' },
  { kind: 'az', label: 'Availability Zone' }, { kind: 'subnet', label: 'Subnet' },
];
export const grid = 16;
export const snapped = (value: number) => Math.round(value / grid) * grid;

export function absolutePosition(node: Component, byId: Map<string, Component>): Point {
  let { x, y } = node.position;
  let parent = node.parentId ? byId.get(node.parentId) : undefined;
  while (parent) {
    x += parent.position.x;
    y += parent.position.y;
    parent = parent.parentId ? byId.get(parent.parentId) : undefined;
  }
  return { x, y };
}

export function parentFirst(nodes: Component[]) {
  const children = new Map<string | undefined, Component[]>();
  for (const node of nodes) {
    const siblings = children.get(node.parentId) ?? [];
    siblings.push(node);
    children.set(node.parentId, siblings);
  }
  function visit(parent?: string): Component[] {
    return (children.get(parent) ?? []).flatMap(node => [node, ...visit(node.id)]);
  }
  return visit();
}

export function reparent(nodes: Component[], ids: Set<string>) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  function hasMovingAncestor(node: Component) {
    let parentId = node.parentId;
    while (parentId) {
      if (ids.has(parentId)) return true;
      parentId = byId.get(parentId)?.parentId;
    }
    return false;
  }
  const containers = nodes.filter(node => !ids.has(node.id) && !isCodeFlow(node.kind) && !hasMovingAncestor(node))
    .map(node => ({ ...node, ...absolutePosition(node, byId) }))
    .sort((a, b) => a.width * a.height - b.width * b.height);
  return nodes.map(node => {
    if (!ids.has(node.id) || hasMovingAncestor(node)) return node;
    const position = absolutePosition(node, byId);
    const parent = containers.find(box => {
      const left = position.x - box.x;
      const top = position.y - box.y;
      const right = left + node.width;
      const bottom = top + node.height;
      if (left < 0 || top < (isBoundary(box.kind) ? 28 : 44) || right > box.width || bottom > box.height) return false;
      if (box.kind === 'circle') {
        const rx = box.width / 2;
        const ry = box.height / 2;
        return Math.hypot(Math.max(rx - left, right - rx) / rx, Math.max(ry - top, bottom - ry) / ry) <= 1;
      }
      if (box.kind === 'trapezium') {
        const inset = box.width * 0.2 * (1 - top / box.height);
        return left >= inset && right <= box.width - inset;
      }
      return true;
    });
    if (node.parentId === parent?.id) return node;
    return { ...node, parentId: parent?.id, position: parent ? { x: position.x - parent.x, y: position.y - parent.y } : position };
  });
}

export function removeElements(content: Content, nodeIds: Set<string>, edgeIds: Set<string>): Content {
  const byId = new Map(content.nodes.map(node => [node.id, node]));
  const nodes = content.nodes.filter(node => !nodeIds.has(node.id)).map(node => {
    if (!node.parentId || !nodeIds.has(node.parentId)) return node;
    const position = absolutePosition(node, byId);
    let parent = byId.get(node.parentId);
    while (parent && nodeIds.has(parent.id)) parent = parent.parentId ? byId.get(parent.parentId) : undefined;
    if (!parent) return { ...node, parentId: undefined, position };
    const origin = absolutePosition(parent, byId);
    return { ...node, parentId: parent.id, position: { x: position.x - origin.x, y: position.y - origin.y } };
  });
  const edges = content.edges.filter(edge => !edgeIds.has(edge.id) && !nodeIds.has(edge.source) && !nodeIds.has(edge.target));
  return { ...content, nodes, edges };
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function request<T>(url: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    method,
    signal,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => null);
    throw new ApiError(detail?.message ?? `Request failed (${response.status}).`, response.status);
  }
  return response.status === 204 ? undefined as T : response.json();
}

export function api<T>(path = '', method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  return request(`/api/diagrams${path}`, method, body, signal);
}
