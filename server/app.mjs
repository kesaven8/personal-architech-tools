import Fastify from 'fastify';
import staticFiles from '@fastify/static';
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { blankDiagram, contentSchema, diagramId, documentSchema, revisionSchema } from '../shared/diagram.mjs';
import { createWriteQueue, readDocument, writeDocument } from './storage.mjs';
import { workspaceRoutes } from './workspace.mjs';
import { bookmarkRoutes } from './bookmarks.mjs';
import { apiClientRoutes } from './api-client.mjs';

export async function createApp({ directory, staticRoot, logger = false, bookmarkOptions, apiClientOptions }) {
  await mkdir(directory, { recursive: true });
  const app = Fastify({ logger, bodyLimit: 5 * 1024 * 1024 });
  const serialized = createWriteQueue();
  const fileOf = id => join(directory, `${id}.json`);
  const load = id => readDocument(fileOf(id), documentSchema);
  const save = document => writeDocument(fileOf(document.id), document, app.log);

  app.addHook('onRequest', async (request, reply) => {
    if (!/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(request.headers.host ?? '')) {
      return reply.code(403).send({ message: 'Open this workspace from localhost.' });
    }
    const origin = request.headers.origin;
    if (['POST', 'PUT', 'DELETE'].includes(request.method) &&
        (request.headers['sec-fetch-site'] === 'cross-site' ||
          (origin && origin !== `http://${request.headers.host}`))) {
      return reply.code(403).send({ message: 'Open System Workbench directly to make changes.' });
    }
    if (request.url.startsWith('/api/')) reply.header('Cache-Control', 'no-store');
  });

  app.setErrorHandler((error, request, reply) => {
    if (error.statusCode && error.statusCode < 500) {
      return reply.code(error.statusCode).send({ message: error.message });
    }
    request.log.error(error);
    return reply.code(500).send({ message: 'Local storage is unavailable. Check the configured folder and try again.' });
  });

  app.get('/api/health', async () => ({ ok: true }));

  app.get('/api/diagrams', async () => {
    const files = await readdir(directory);
    const diagrams = [];
    const unreadable = [];
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const id = diagramId.safeParse(file.slice(0, -5));
      if (!id.success) continue;
      try {
        const document = await load(id.data);
        if (document) {
          const { id, title, revision, updatedAt } = document;
          diagrams.push({ id, title, revision, updatedAt });
        }
      } catch {
        unreadable.push(file);
      }
    }
    diagrams.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.title.localeCompare(b.title));
    return { diagrams, unreadable };
  });

  app.post('/api/diagrams', async (request, reply) => {
    const content = contentSchema.safeParse(request.body ?? blankDiagram);
    if (!content.success) return reply.code(400).send({ message: 'Invalid diagram.', issues: content.error.issues });
    const document = { ...content.data, id: randomUUID(), version: 1, revision: 1, updatedAt: new Date().toISOString() };
    await save(document);
    return reply.code(201).send(document);
  });

  app.get('/api/diagrams/:id', async (request, reply) => {
    const id = diagramId.safeParse(request.params.id);
    const document = id.success ? await load(id.data) : null;
    return document ?? reply.code(404).send({ message: 'Diagram not found.' });
  });

  app.put('/api/diagrams/:id', async (request, reply) => {
    const id = diagramId.safeParse(request.params.id);
    if (!id.success) return reply.code(404).send({ message: 'Diagram not found.' });
    const payload = z.intersection(contentSchema, z.object({ revision: revisionSchema })).safeParse(request.body);
    if (!payload.success) return reply.code(400).send({ message: 'Invalid diagram.', issues: payload.error.issues });
    return serialized(id.data, async () => {
      const existing = await load(id.data);
      if (!existing) return reply.code(404).send({ message: 'Diagram was removed. Duplicate your edits to keep them.' });
      if (existing.revision !== payload.data.revision) {
        return reply.code(409).send({ message: 'A newer version is saved. Open it again or duplicate your edits to keep them.' });
      }
      const document = { ...payload.data, id: id.data, version: 1, revision: existing.revision + 1, updatedAt: new Date().toISOString() };
      await save(document);
      return document;
    });
  });

  app.delete('/api/diagrams/:id', async (request, reply) => {
    const id = diagramId.safeParse(request.params.id);
    if (!id.success) return reply.code(404).send({ message: 'Diagram not found.' });
    const revision = revisionSchema.safeParse(request.body?.revision);
    if (!revision.success) return reply.code(400).send({ message: 'A diagram revision is required.' });
    return serialized(id.data, async () => {
      const existing = await load(id.data);
      if (!existing) return reply.code(404).send({ message: 'Diagram not found.' });
      if (existing.revision !== revision.data) return reply.code(409).send({ message: 'The diagram has changed. Reopen it before deleting.' });
      await unlink(fileOf(id.data));
      return reply.code(204).send();
    });
  });

  await app.register(workspaceRoutes, { directory: join(directory, 'workspace'), loadDiagram: load });
  await app.register(bookmarkRoutes, { file: join(directory, 'bookmarks.sqlite'), ...bookmarkOptions });
  await app.register(apiClientRoutes, { directory: join(directory, 'api-client'), ...apiClientOptions });
  if (staticRoot) {
    await app.register(staticFiles, { root: staticRoot });
    for (const path of ['/diagrams', '/diagrams/:id', '/workspace', '/workspace/:id', '/bookmarks', '/api-client', '/text-editor']) {
      app.get(path, async (request, reply) => reply.sendFile('index.html'));
    }
  }
  return app;
}
