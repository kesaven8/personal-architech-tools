import { z } from 'zod';

export const codeFlowShapes = /** @type {const} */ ([
  { kind: 'flow-start', label: 'Start', aliases: 'entry trigger' },
  { kind: 'flow-step', label: 'Step', aliases: 'process action operation' },
  { kind: 'flow-decision', label: 'Decision', aliases: 'condition branch if switch' },
  { kind: 'flow-subprocess', label: 'Subprocess', aliases: 'function workflow linked diagram' },
  { kind: 'flow-end', label: 'End', aliases: 'exit return stop' },
]);

export const basicShapeGroups = /** @type {const} */ ([
  { label: 'Code Flow', items: codeFlowShapes },
  { label: 'Geometry', items: [
    { kind: 'circle', label: 'Circle' },
    { kind: 'rectangle', label: 'Rectangle' },
    { kind: 'trapezium', label: 'Trapezium', aliases: 'trapezoid' },
  ] },
  { label: 'Components', items: [
    { kind: 'person', label: 'Person' }, { kind: 'application', label: 'Application' },
    { kind: 'service', label: 'Service' }, { kind: 'database', label: 'Database' },
    { kind: 'external', label: 'External system' }, { kind: 'note', label: 'Note' },
  ] },
  { label: 'Traffic & integration', items: [
    { kind: 'api', label: 'API', aliases: 'REST GraphQL endpoint' },
    { kind: 'event-bus', label: 'Event bus', aliases: 'message bus pub sub pubsub' },
    { kind: 'gateway', label: 'Gateway', aliases: 'API gateway ingress' },
    { kind: 'reverse-proxy', label: 'Reverse proxy', aliases: 'proxy ingress' },
    { kind: 'queue', label: 'Queue', aliases: 'queues message broker FIFO' },
    { kind: 'load-balancer', label: 'Load balancer', aliases: 'traffic distribution' },
    { kind: 'webhook', label: 'Webhook', aliases: 'callback' },
  ] },
  { label: 'Identity & security', items: [
    { kind: 'authentication', label: 'Authentication', aliases: 'auth login sign-in' },
    { kind: 'jwt', label: 'JWT', aliases: 'JSON Web Token bearer access token' },
    { kind: 'identity-provider', label: 'Identity provider', aliases: 'IdP SSO OIDC OAuth SAML' },
    { kind: 'secrets-vault', label: 'Secrets vault', aliases: 'secrets manager keystore' },
    { kind: 'firewall', label: 'Firewall', aliases: 'WAF network security' },
  ] },
  { label: 'Data & operations', items: [
    { kind: 'cache', label: 'Cache', aliases: 'in-memory redis' },
    { kind: 'object-storage', label: 'Object storage', aliases: 'blob bucket' },
    { kind: 'worker', label: 'Background worker', aliases: 'job processor consumer' },
    { kind: 'scheduler', label: 'Scheduler', aliases: 'cron timer' },
    { kind: 'monitoring', label: 'Monitoring', aliases: 'observability logs metrics traces' },
  ] },
  { label: 'Containers', items: [{ kind: 'boundary', label: 'Boundary' }] },
]);

export const basicShapes = basicShapeGroups.flatMap(group => [...group.items]);
export const shapes = /** @type {const} */ ([...basicShapes.map(item => item.kind), 'aws', 'region', 'vpc', 'az', 'subnet']);
export const boundaries = ['boundary', 'region', 'vpc', 'az', 'subnet'];
const elementId = z.string().min(1).max(80);
const coordinate = z.number().min(-100000).max(100000);
const label = z.string().max(300);
export const hexColorPattern = /^#[0-9a-fA-F]{6}$/;
const optionalColor = z.string().length(7).regex(hexColorPattern).optional();
export const diagramId = z.uuid();

const node = z.object({
  id: elementId,
  kind: z.enum(shapes),
  label,
  size: z.enum(['small', 'medium', 'large']),
  position: z.object({ x: coordinate, y: coordinate }),
  parentId: elementId.optional(),
  iconId: z.string().regex(/^[a-z0-9-]{1,160}$/).optional(),
  linkedDiagramId: diagramId.optional(),
  fillColor: optionalColor,
  textColor: optionalColor,
  iconTint: optionalColor,
  width: z.number().min(80).max(12000),
  height: z.number().min(48).max(12000),
}).refine(item => item.kind === 'flow-subprocess' || item.linkedDiagramId === undefined, {
  path: ['linkedDiagramId'], message: 'Only subprocesses can link to diagrams.',
});

const edge = z.object({
  id: elementId, source: elementId, target: elementId,
  sourceHandle: z.enum(['top', 'right', 'bottom', 'left']).optional(),
  targetHandle: z.enum(['top', 'right', 'bottom', 'left']).optional(),
  label, size: z.enum(['small', 'medium', 'large']), dashed: z.boolean(),
  textColor: optionalColor,
});

export const contentSchema = z.object({
  title: z.string().trim().min(1).max(120),
  style: z.enum(['handwritten', 'clean']),
  backgroundColor: optionalColor,
  textColor: optionalColor,
  nodes: z.array(node).max(1500),
  edges: z.array(edge).max(3000),
}).superRefine(({ nodes, edges }, context) => {
  const byId = new Map(nodes.map(item => [item.id, item]));
  if (byId.size !== nodes.length || new Set(edges.map(item => item.id)).size !== edges.length) {
    context.addIssue({ code: 'custom', message: 'Element IDs must be unique.' });
  }
  for (const item of nodes) {
    if ((item.kind === 'aws') !== Boolean(item.iconId)) {
      context.addIssue({ code: 'custom', message: 'An AWS node must reference a catalog icon.' });
    }
    const visited = new Set([item.id]);
    let parentId = item.parentId;
    while (parentId) {
      const parent = byId.get(parentId);
      if (!parent || visited.has(parentId)) {
        context.addIssue({ code: 'custom', message: 'Invalid component hierarchy.' });
        break;
      }
      visited.add(parentId);
      parentId = parent.parentId;
    }
  }
  if (edges.some(item => !byId.has(item.source) || !byId.has(item.target))) {
    context.addIssue({ code: 'custom', message: 'A connection refers to a missing component.' });
  }
});

export const revisionSchema = z.number().int().min(1);
export const documentSchema = z.intersection(contentSchema, z.object({
  id: diagramId, revision: revisionSchema, version: z.literal(1), updatedAt: z.iso.datetime(),
}));

export const blankDiagram = { title: 'Untitled diagram', style: 'handwritten', nodes: [], edges: [] };
