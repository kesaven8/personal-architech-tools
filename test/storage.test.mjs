import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../server/app.mjs';
import { blankDiagram } from '../shared/diagram.mjs';

const shape = (id, kind, parentId) => ({ id, kind, parentId, label: id, size: 'medium', width: 160, height: 80, position: { x: 0, y: 0 } });

test('stores, lists, duplicates, reopens, and deletes diagrams', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'system-notebook-storage-'));
  let app = await createApp({ directory });
  t.after(async () => { await app.close(); await rm(directory, { recursive: true }); });

  const created = await app.inject({ method: 'POST', url: '/api/diagrams', payload: {
    ...blankDiagram, title: 'Payments', nodes: [shape('vpc', 'vpc'), shape('subnet', 'subnet', 'vpc'),
      { ...shape('api', 'aws', 'subnet'), iconId: 'service-aws-lambda' }],
  } });
  assert.equal(created.statusCode, 201);
  const original = created.json();
  assert.equal(original.backgroundColor, undefined);
  const url = `/api/diagrams/${original.id}`;
  const colors = {
    backgroundColor: '#F4F8FF', textColor: '#26426A',
    nodes: original.nodes.map(node => node.kind === 'aws' ? { ...node, fillColor: '#E3F4CE', iconTint: '#B136AF' } : node),
    edges: [{ id: 'link', source: 'api', target: 'subnet', label: 'Traffic', size: 'medium', dashed: false, textColor: '#362732' }],
  };
  for (const invalid of [
    { backgroundColor: '#fff' },
    { textColor: 'blue' },
    { nodes: colors.nodes.map(node => ({ ...node, fillColor: '#12345678' })) },
    { nodes: colors.nodes.map(node => ({ ...node, iconTint: '#badhex' })) },
    { edges: colors.edges.map(edge => ({ ...edge, textColor: null })) },
  ]) {
    assert.equal((await app.inject({ method: 'PUT', url, payload: { ...original, ...colors, ...invalid } })).statusCode, 400);
  }
  const saved = await app.inject({ method: 'PUT', url, payload: {
    ...original, ...colors, title: 'Payments architecture', style: 'clean',
  } });
  assert.equal(saved.statusCode, 200);
  const updated = saved.json();
  assert.equal(updated.revision, 2);
  for (const [key, value] of Object.entries(colors)) assert.deepEqual(updated[key], value);
  assert.deepEqual(JSON.parse(await readFile(join(directory, `${original.id}.json`), 'utf8')), updated);
  assert.equal((await app.inject({ method: 'PUT', url, payload: original })).statusCode, 409);
  const copy = (await app.inject({ method: 'POST', url: '/api/diagrams', payload: { ...updated, title: 'Payments copy' } })).json();
  assert.notEqual(copy.id, updated.id);
  for (const [key, value] of Object.entries(colors)) assert.deepEqual(copy[key], value);
  assert.equal(copy.revision, 1);

  await app.close();
  app = await createApp({ directory });
  assert.deepEqual((await app.inject(url)).json(), updated);
  assert.equal((await app.inject('/api/diagrams')).json().diagrams.length, 2);
  assert.equal((await app.inject({ method: 'DELETE', url, payload: { revision: 1 } })).statusCode, 409);
  assert.equal((await app.inject({ method: 'DELETE', url, payload: { revision: 2 } })).statusCode, 204);
  assert.deepEqual(await readdir(directory), [`${copy.id}.json`]);
});

test('rejects bad graph data and concurrent stale writes without replacing the saved diagram', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'system-notebook-concurrency-'));
  const app = await createApp({ directory });
  t.after(async () => { await app.close(); await rm(directory, { recursive: true }); });

  const original = (await app.inject({ method: 'POST', url: '/api/diagrams', payload: blankDiagram })).json();
  const url = `/api/diagrams/${original.id}`;
  const attempt = payload => app.inject({ method: 'PUT', url, payload });
  assert.equal((await attempt({ ...original, nodes: [shape('a', 'vpc', 'b'), shape('b', 'subnet', 'a')] })).statusCode, 400);
  const outcomes = await Promise.all([attempt({ ...original, title: 'First' }), attempt({ ...original, title: 'Second' })]);
  assert.deepEqual(outcomes.map(item => item.statusCode).sort(), [200, 409]);
  assert.equal((await app.inject(url)).json().revision, 2);
  assert.deepEqual(await readdir(directory), [`${original.id}.json`]);
  const corrupt = '00000000-0000-4000-8000-000000000013.json';
  await writeFile(join(directory, corrupt), '{');
  const listing = (await app.inject('/api/diagrams')).json();
  assert.equal(listing.diagrams.length, 1);
  assert.deepEqual(listing.unreadable, [corrupt]);
});
