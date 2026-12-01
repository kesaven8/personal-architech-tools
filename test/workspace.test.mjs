import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../server/app.mjs';

test('searches saved blocks and tracks backlinks through archive, edits, and deletion', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'system-notebook-discovery-'));
  const app = await createApp({ directory });
  t.after(async () => { await app.close(); await rm(directory, { recursive: true }); });
  async function send(method, url, payload, status) {
    const response = await app.inject({ method, url, payload });
    assert.equal(response.statusCode, status, response.body);
    return response.body ? response.json() : null;
  }
  const diagram = await send('POST', '/api/diagrams', { title: 'Shipping', style: 'handwritten', nodes: [], edges: [] }, 201);
  const folder = await send('POST', '/api/page-folders', { title: 'Operations team' }, 201);
  const note = { id: randomUUID(), type: 'mermaid', text: 'sequenceDiagram\n    Customer->>Team: Canary deployment' };
  const reference = { id: randomUUID(), type: 'diagram', diagramId: diagram.id };
  const title = await send('POST', '/api/pages', { title: 'Canary checklist', blocks: [] }, 201);
  const existing = { id: randomUUID(), version: 1, revision: 1, title: 'Legacy canary', blocks: [], updatedAt: '2020-01-01T00:00:00Z' };
  const body = await send('POST', '/api/pages', { title: 'Shipping review', blocks: [note, reference, { ...reference, id: randomUUID() }] }, 201);
  const workspace = join(directory, 'workspace');
  await writeFile(join(workspace, `${existing.id}.json`), JSON.stringify(existing));
  await writeFile(join(workspace, `${randomUUID()}.json`), '{broken');
  const search = async (query, archived = false) => (await app.inject(`/api/pages/search?q=${query}&archived=${archived}`)).json();
  const backlinks = async () => (await app.inject(`/api/diagrams/${diagram.id}/backlinks`)).json();

  let result = await search('canary');
  assert.deepEqual(result.results.map(match => match.pageId), [title.id, existing.id, body.id]);
  assert.equal(result.results[2].blockId, note.id);
  assert.match(result.results[2].excerpt, /Canary deployment/);
  assert.equal(result.unreadable, 1);
  assert.equal((await search('operations')).folders[0].id, folder.id);
  assert.equal((await backlinks()).references.length, 2);

  const url = `/api/pages/${body.id}`;
  const moved = await send('PUT', `${url}/placement`, { revision: body.revision, folderId: folder.id }, 200);
  await send('PUT', `/api/page-folders/${folder.id}`, { archived: true }, 200);
  assert.deepEqual((await search('canary', true)).results.map(match => match.pageId), [body.id]);
  assert.equal((await backlinks()).references[0].archived, true);
  assert.equal((await backlinks()).unreadable, 1);
  const updated = await send('PUT', url, { revision: moved.revision, title: body.title, blocks: [reference] }, 200);
  assert.equal((await backlinks()).references.length, 1);
  await send('DELETE', url, { revision: updated.revision }, 204);
  assert.deepEqual((await backlinks()).references, []);
});

test('keeps workspace data on disk alongside diagrams and guards page revisions', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'system-notebook-workspace-'));
  let app = await createApp({ directory });
  t.after(async () => { await app.close(); await rm(directory, { recursive: true }); });
  assert.deepEqual((await app.inject('/api/pages')).json(), { pages: [], unreadable: 0, folders: [] });
  const blocks = [
    { id: randomUUID(), type: 'heading', level: 2, text: 'Payments' },
    { id: randomUUID(), type: 'paragraph', text: 'Design notes' },
    { id: randomUUID(), type: 'table', headers: ['Service', 'Status'], rows: [['API', 'Online']] },
    { id: randomUUID(), type: 'code', language: 'js', text: '  run();\n' },
    { id: randomUUID(), type: 'diagram', diagramId: randomUUID() },
  ];
  const create = payload => app.inject({ method: 'POST', url: '/api/pages', payload });
  const created = await create({ title: 'System design', blocks });
  assert.equal(created.statusCode, 201);
  const original = created.json();
  const url = `/api/pages/${original.id}`;
  assert.equal((await create({ title: 'Bad table', blocks: [{ ...blocks[2], rows: [['one cell']] }] })).statusCode, 400);
  assert.equal((await create({ title: 'Duplicate blocks', blocks: [blocks[0], blocks[0]] })).statusCode, 400);
  const update = title => app.inject({ method: 'PUT', url, payload: { title, blocks, revision: 1 } });
  const concurrent = await Promise.all([update('First'), update('Second')]);
  assert.deepEqual(concurrent.map(result => result.statusCode).sort(), [200, 409]);
  const saved = concurrent.find(result => result.statusCode === 200).json();
  assert.deepEqual(saved.blocks, blocks);
  assert.deepEqual(JSON.parse(await readFile(join(directory, 'workspace', `${original.id}.json`), 'utf8')), saved);
  assert.deepEqual((await app.inject('/api/diagrams')).json(), { diagrams: [], unreadable: [] });

  const shortcut = { id: randomUUID(), name: 'Portal', url: 'https://example.com/' };
  const writeShortcuts = (shortcut, revision = 1) => app.inject({
    method: 'PUT', url: '/api/shortcuts', payload: { revision, shortcuts: [shortcut] },
  });
  assert.equal((await writeShortcuts({ ...shortcut, url: 'javascript:alert(1)' })).statusCode, 400);
  assert.equal((await writeShortcuts(shortcut)).statusCode, 200);
  assert.equal((await writeShortcuts({ ...shortcut, name: 'Outdated' })).statusCode, 409);

  await app.close();
  app = await createApp({ directory });
  assert.deepEqual((await app.inject(url)).json(), saved);
  assert.deepEqual((await app.inject('/api/shortcuts')).json().shortcuts, [shortcut]);
  assert.equal((await app.inject('/api/pages')).json().pages[0].title, saved.title);
  assert.equal((await app.inject({ method: 'DELETE', url, payload: { revision: 1 } })).statusCode, 409);
  assert.equal((await app.inject({ method: 'DELETE', url, payload: { revision: 2 } })).statusCode, 204);
  assert.equal((await app.inject(url)).statusCode, 404);
});

test('groups legacy pages into folders and preserves page archive status when a folder is restored', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'system-notebook-organization-'));
  let app = await createApp({ directory });
  t.after(async () => { await app.close(); await rm(directory, { recursive: true }); });
  const id = randomUUID();
  const blocks = [{ id: randomUUID(), type: 'paragraph', text: 'Deployment notes' }];
  const workspace = join(directory, 'workspace');
  await mkdir(workspace);
  await writeFile(join(workspace, `${id}.json`), JSON.stringify({
    id, title: 'Runbook', version: 1, revision: 1, updatedAt: new Date().toISOString(), blocks,
  }));

  const url = `/api/pages/${id}`;
  const placement = payload => app.inject({ method: 'PUT', url: `${url}/placement`, payload });
  const original = (await app.inject(url)).json();
  assert.equal(original.folderId, null);
  assert.equal(original.archived, false);

  const created = await app.inject({ method: 'POST', url: '/api/page-folders', payload: { title: 'Operations' } });
  assert.equal(created.statusCode, 201);
  const folderId = created.json().id;
  const folderArchive = archived => app.inject({ method: 'PUT', url: `/api/page-folders/${folderId}`, payload: { archived } });
  assert.equal((await placement({ revision: 1, folderId: randomUUID() })).statusCode, 409);
  assert.equal((await placement({ revision: 1, folderId })).statusCode, 200);
  assert.equal((await placement({ revision: 1, archived: true })).statusCode, 409);
  assert.equal((await placement({ revision: 2, archived: true })).statusCode, 200);
  assert.equal((await folderArchive(true)).statusCode, 200);
  assert.equal((await placement({ revision: 3, archived: false })).statusCode, 409);

  await app.close();
  app = await createApp({ directory });
  const archived = (await app.inject('/api/pages')).json();
  assert.equal(archived.folders[0].archived, true);
  assert.equal(archived.pages[0].folderId, folderId);
  assert.equal((await folderArchive(false)).statusCode, 200);
  assert.equal((await app.inject(url)).json().archived, true);
  assert.equal((await placement({ revision: 3, archived: false })).statusCode, 200);
  const restored = (await app.inject(url)).json();
  assert.equal(restored.archived, false);
  assert.deepEqual(restored.blocks, blocks);
});
