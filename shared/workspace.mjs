import { z } from 'zod';
import { diagramId, revisionSchema } from './diagram.mjs';

const id = z.uuid();
const title = z.string().trim().min(1).max(120);
const text = z.string().max(200000);
export const maxTaskText = 500;
export const maxMermaidText = 50000;
const task = z.object({
  id, type: z.literal('task'), text: z.string().max(maxTaskText),
  dueDate: z.iso.date().refine(date => !date.startsWith('0000-')).nullable(), completed: z.boolean(),
});
const cell = z.string().max(4000);
const row = z.array(cell).min(1).max(20);
const table = z.object({
  id, type: z.literal('table'), headers: row, rows: z.array(row).max(100),
}).refine(block => block.rows.every(row => row.length === block.headers.length), {
  message: 'All rows must have the same number of columns as the header.',
});

export const blockSchema = z.discriminatedUnion('type', [
  z.object({ id, type: z.literal('paragraph'), text }),
  z.object({ id, type: z.literal('heading'), level: z.union([z.literal(2), z.literal(3)]), text: z.string().max(500) }),
  table,
  z.object({ id, type: z.literal('code'), language: z.string().max(40), text }),
  z.object({ id, type: z.literal('mermaid'), text: z.string().max(maxMermaidText) }),
  z.object({ id, type: z.literal('diagram'), diagramId }),
  task,
]);

export const pageId = id;
export const maxPageBlocks = 200;
export const pageContent = z.object({
  title,
  walkthrough: z.object({ sourceId: id, snippetId: id }).optional(),
  blocks: z.array(blockSchema).max(maxPageBlocks).refine(blocks => new Set(blocks.map(block => block.id)).size === blocks.length, {
    message: 'Block IDs must be unique.',
  }),
});
const metadata = z.object({ id, version: z.literal(1), revision: revisionSchema, updatedAt: z.iso.datetime() });
export const pagePlacement = z.object({ folderId: id.nullable().default(null), archived: z.boolean().default(false) });
export const pageDocument = pageContent.extend({ ...metadata.shape, ...pagePlacement.shape });
export const pageCreate = pageContent.extend({ folderId: pagePlacement.shape.folderId });
export const pagePlacementUpdate = z.union([
  z.object({ folderId: id.nullable(), revision: revisionSchema }),
  z.object({ archived: z.boolean(), revision: revisionSchema }),
]);
export const folderTitle = z.object({ title });
export const folderArchive = z.object({ archived: z.boolean() });
export const pageFolder = folderTitle.extend({ id, ...folderArchive.shape });
export const folderDocument = z.object({ version: z.literal(1), folders: z.array(pageFolder) });

const webUrl = z.url({ protocol: /^https?$/ }).max(2048).transform(url => new URL(url).href).pipe(z.string().max(2048));
const shortcuts = z.array(z.object({ id, name: title, url: webUrl })).max(100)
  .refine(items => new Set(items.map(item => item.id)).size === items.length, { message: 'Shortcut IDs must be unique.' });
export const shortcutUpdate = z.object({ revision: revisionSchema, shortcuts });
export const shortcutDocument = shortcutUpdate.extend({ version: z.literal(1) });
