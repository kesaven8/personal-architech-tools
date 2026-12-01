import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../server/app.mjs';
import { dateInMauritius, dueTasks } from '../server/tasks.mjs';
import fixture from './fixtures/task-deadlines.json' with { type: 'json' };

test('filters task deadlines across the Mauritius date boundary', () => {
  for (const check of fixture.checks) {
    const date = dateInMauritius(new Date(check.instant));
    assert.equal(date, check.date);
    const tasks = dueTasks({ id: 'page', title: 'Notes', blocks: fixture.blocks }, date);
    assert.equal(tasks.filter(task => task.dueDate === date).length, check.due);
    assert.equal(tasks.filter(task => task.dueDate < date).length, check.overdue);
  }
});

test('serves saved due tasks and respects page revisions and legacy pages', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'system-notebook-tasks-'));
  const app = await createApp({ directory });
  t.after(async () => { await app.close(); await rm(directory, { recursive: true }); });
  t.mock.timers.enable({ apis: ['Date'], now: new Date(fixture.checks[1].instant) });
  const title = 'Release plan';
  const create = blocks => app.inject({ method: 'POST', url: '/api/pages', payload: { title, blocks } });
  const invalid = await create([{ ...fixture.blocks[1], dueDate: '2026-02-30' }]);
  assert.equal(invalid.statusCode, 400);
  const created = await create([...fixture.blocks].reverse());
  assert.equal(created.statusCode, 201);
  const page = created.json();
  const pageApi = `/api/pages/${page.id}`;
  const today = async () => (await app.inject('/api/tasks/today')).json();

  const legacyId = '89ff691e-4b97-4fd0-9dc3-0224d08da2fe';
  await writeFile(join(directory, 'workspace', `${legacyId}.json`), JSON.stringify({
    id: legacyId, version: 1, revision: 1, updatedAt: fixture.checks[1].instant,
    title: 'Older note', blocks: [fixture.blocks[0]],
  }));
  assert.equal((await app.inject(`/api/pages/${legacyId}`)).statusCode, 200);
  const result = await today();
  assert.deepEqual(result, { date: '2026-11-25', unreadable: 0, tasks: fixture.blocks.slice(1, 3).map(block => ({
    pageId: page.id, pageTitle: title, blockId: block.id, text: block.text, dueDate: block.dueDate,
  })) });

  const edit = (revision, updates) => app.inject({ method: 'PUT', url: pageApi, payload: {
    title, revision, blocks: page.blocks.map(block => ({ ...block, ...updates[block.id] })),
  } });
  const [overdueTask, dueTask] = result.tasks;
  assert.equal((await edit(1, { [overdueTask.blockId]: { completed: true }, [dueTask.blockId]: { dueDate: '2026-12-01' } })).statusCode, 200);
  assert.equal((await edit(1, {})).statusCode, 409);
  assert.deepEqual((await today()).tasks, []);
  assert.equal((await edit(2, {})).statusCode, 200);
  assert.deepEqual((await today()).tasks, result.tasks);
});
