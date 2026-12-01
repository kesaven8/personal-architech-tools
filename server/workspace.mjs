import { randomUUID } from 'node:crypto';
import { mkdir, readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { diagramId, revisionSchema } from '../shared/diagram.mjs';
import {
  folderArchive, folderDocument, folderTitle, pageContent, pageCreate, pageDocument, pageId,
  pagePlacementUpdate, shortcutDocument, shortcutUpdate,
} from '../shared/workspace.mjs';
import { createWriteQueue, readDocument, writeDocument } from './storage.mjs';
import { dateInMauritius, dueTasks } from './tasks.mjs';
import { searchPage } from './workspace-discovery.mjs';

export async function workspaceRoutes(app, { directory, loadDiagram }) {
  const serialized = createWriteQueue();
  const fileOf = id => join(directory, `${id}.json`);
  const shortcutsFile = join(directory, 'shortcuts.json');
  const foldersFile = join(directory, 'folders.json');
  const loadFolders = async () => await readDocument(foldersFile, folderDocument) ?? { version: 1, folders: [] };
  const load = id => readDocument(fileOf(id), pageDocument);
  const pageUpdate = pageContent.extend({ revision: revisionSchema });
  const emptyShortcuts = { version: 1, revision: 1, shortcuts: [] };
  const loadShortcuts = async () => await readDocument(shortcutsFile, shortcutDocument) ?? emptyShortcuts;
  const missingPage = reply => reply.code(404).send({ message: 'Page not found.' });
  const unavailableFolder = reply => reply.code(409).send({ message: 'Choose an active folder or the workspace root.' });

  async function isActiveFolder(id) {
    return id === null || (await loadFolders()).folders.some(folder => folder.id === id && !folder.archived);
  }

  async function save(file, document) {
    await mkdir(directory, { recursive: true });
    await writeDocument(file, document, app.log);
  }

  async function* savedPages() {
    const files = await readdir(directory).catch(error => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const id = pageId.safeParse(file.slice(0, -5));
      if (!id.success) continue;
      try { yield await load(id.data) ?? undefined; }
      catch { yield null; }
    }
  }

  app.get('/api/pages', async () => {
    const pages = [];
    let unreadable = 0;
    for await (const page of savedPages()) {
      if (page === null) unreadable++;
      if (!page) continue;
      const { id, title, revision, updatedAt, folderId, archived } = page;
      pages.push({ id, title, revision, updatedAt, folderId, archived });
    }
    pages.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.title.localeCompare(b.title));
    const { folders } = await loadFolders();
    return { pages, unreadable, folders };
  });

  app.get('/api/pages/search', async (request, reply) => {
    const { q, archived = 'false' } = request.query;
    if (typeof q !== 'string' || !q.trim() || !['true', 'false'].includes(archived)) {
      return reply.code(400).send({ message: 'Enter a search query and a valid archive scope.' });
    }
    const query = q.trim().toLowerCase();
    const { folders } = await loadFolders();
    const byId = new Map(folders.map(folder => [folder.id, folder]));
    const matches = [];
    let unreadable = 0;
    for await (const page of savedPages()) {
      if (page === null) unreadable++;
      if (!page) continue;
      const folder = byId.get(page.folderId);
      if ((page.archived || Boolean(folder?.archived)) !== (archived === 'true')) continue;
      const match = searchPage(page, folder, query);
      if (match) matches.push(match);
    }
    matches.sort((a, b) => Number(b.titleMatch) - Number(a.titleMatch) ||
      b.updatedAt.localeCompare(a.updatedAt) || a.title.localeCompare(b.title) || a.pageId.localeCompare(b.pageId));
    const results = matches.slice(0, 50).map(({ titleMatch, updatedAt, ...match }) => match);
    const matchingFolders = folders.filter(folder => folder.archived === (archived === 'true') &&
      folder.title.toLowerCase().includes(query)).sort((a, b) => a.title.localeCompare(b.title));
    return { results, folders: matchingFolders, hasMore: matches.length > results.length, unreadable };
  });

  app.get('/api/diagrams/:id/backlinks', async (request, reply) => {
    const id = diagramId.safeParse(request.params.id);
    if (!id.success || !await loadDiagram(id.data)) return reply.code(404).send({ message: 'Diagram not found.' });
    const { folders } = await loadFolders();
    const archivedFolders = new Set(folders.filter(folder => folder.archived).map(folder => folder.id));
    const references = [];
    let unreadable = 0;
    for await (const page of savedPages()) {
      if (page === null) unreadable++;
      if (!page) continue;
      for (const block of page.blocks) {
        if (block.type === 'diagram' && block.diagramId === id.data) references.push({
          pageId: page.id, title: page.title, blockId: block.id,
          archived: page.archived || archivedFolders.has(page.folderId),
        });
      }
    }
    references.sort((a, b) => a.title.localeCompare(b.title) || a.pageId.localeCompare(b.pageId));
    return { references, unreadable };
  });

  app.get('/api/tasks/today', async () => {
    const date = dateInMauritius();
    const tasks = [];
    let unreadable = 0;
    for await (const page of savedPages()) {
      if (page === null) unreadable++;
      if (page) tasks.push(...dueTasks(page, date));
    }
    tasks.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.pageTitle.localeCompare(b.pageTitle) || a.blockId.localeCompare(b.blockId));
    return { date, tasks, unreadable };
  });

  app.post('/api/pages', async (request, reply) => {
    const content = pageCreate.safeParse(request.body);
    if (!content.success) return reply.code(400).send({ message: 'Invalid page content.' });
    return serialized(foldersFile, async () => {
      if (!await isActiveFolder(content.data.folderId)) return unavailableFolder(reply);
      const page = { ...content.data, archived: false, id: randomUUID(), version: 1, revision: 1, updatedAt: new Date().toISOString() };
      await save(fileOf(page.id), page);
      return reply.code(201).send(page);
    });
  });

  app.get('/api/pages/:id', async (request, reply) => {
    const id = pageId.safeParse(request.params.id);
    return (id.success ? await load(id.data) : null) ?? missingPage(reply);
  });

  app.put('/api/pages/:id', async (request, reply) => {
    const id = pageId.safeParse(request.params.id);
    if (!id.success) return missingPage(reply);
    const update = pageUpdate.safeParse(request.body);
    if (!update.success) return reply.code(400).send({ message: 'Invalid page content.' });
    const file = fileOf(id.data);
    return serialized(file, async () => {
      const existing = await load(id.data);
      if (!existing) return missingPage(reply);
      if (existing.revision !== update.data.revision) {
        return reply.code(409).send({ message: 'A newer version of this page is saved.' });
      }
      const page = { ...existing, ...update.data, revision: existing.revision + 1, updatedAt: new Date().toISOString() };
      await save(file, page);
      return page;
    });
  });

  app.delete('/api/pages/:id', async (request, reply) => {
    const id = pageId.safeParse(request.params.id);
    if (!id.success) return missingPage(reply);
    const revision = revisionSchema.safeParse(request.body?.revision);
    if (!revision.success) return reply.code(400).send({ message: 'A page revision is required.' });
    const file = fileOf(id.data);
    return serialized(file, async () => {
      const existing = await load(id.data);
      if (!existing) return missingPage(reply);
      if (existing.revision !== revision.data) return reply.code(409).send({ message: 'This page changed. Reopen it before deleting.' });
      await unlink(file);
      return reply.code(204).send();
    });
  });

  app.put('/api/pages/:id/placement', async (request, reply) => {
    const id = pageId.safeParse(request.params.id);
    if (!id.success) return missingPage(reply);
    const update = pagePlacementUpdate.safeParse(request.body);
    if (!update.success) return reply.code(400).send({ message: 'Invalid page organization.' });
    const file = fileOf(id.data);
    return serialized(foldersFile, () => serialized(file, async () => {
      const existing = await load(id.data);
      if (!existing) return missingPage(reply);
      if (existing.revision !== update.data.revision) {
        return reply.code(409).send({ message: 'This page changed. Reopen it before organizing it.' });
      }
      const { revision, ...placement } = update.data;
      if ('folderId' in placement && !await isActiveFolder(placement.folderId)) return unavailableFolder(reply);
      if ('archived' in placement && !placement.archived && !await isActiveFolder(existing.folderId)) {
        return reply.code(409).send({ message: 'Restore the folder or move this page to an active folder first.' });
      }
      const page = { ...existing, ...placement, revision: revision + 1 };
      await save(file, page);
      return page;
    }));
  });

  app.post('/api/page-folders', async (request, reply) => {
    const title = folderTitle.safeParse(request.body);
    if (!title.success) return reply.code(400).send({ message: 'Enter a folder name.' });
    return serialized(foldersFile, async () => {
      const document = await loadFolders();
      const folder = { id: randomUUID(), ...title.data, archived: false };
      await save(foldersFile, { ...document, folders: [...document.folders, folder] });
      return reply.code(201).send(folder);
    });
  });

  app.put('/api/page-folders/:id', async (request, reply) => {
    const update = folderArchive.safeParse(request.body);
    if (!update.success) return reply.code(400).send({ message: 'Invalid folder archive status.' });
    return serialized(foldersFile, async () => {
      const document = await loadFolders();
      const existing = document.folders.find(folder => folder.id === request.params.id);
      if (!existing) return reply.code(404).send({ message: 'Folder not found.' });
      const folder = { ...existing, ...update.data };
      await save(foldersFile, { ...document, folders: document.folders.map(item => item.id === folder.id ? folder : item) });
      return folder;
    });
  });

  app.get('/api/shortcuts', loadShortcuts);
  app.put('/api/shortcuts', async (request, reply) => {
    const update = shortcutUpdate.safeParse(request.body);
    if (!update.success) return reply.code(400).send({ message: 'Enter a name and a valid HTTP or HTTPS URL.' });
    return serialized(shortcutsFile, async () => {
      const existing = await loadShortcuts();
      if (existing.revision !== update.data.revision) {
        return reply.code(409).send({ message: 'Shortcuts changed in another tab. Review the updated list and try again.' });
      }
      const document = { version: 1, revision: existing.revision + 1, shortcuts: update.data.shortcuts };
      await save(shortcutsFile, document);
      return document;
    });
  });
}
