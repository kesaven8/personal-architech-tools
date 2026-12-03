import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createApp } from '../server/app.mjs';

async function start(options) {
  const { directory, ...bookmarkOptions } = options;
  const app = await createApp({ directory, bookmarkOptions });
  return {
    async call(path, method = 'GET', data, headers = {}) {
      const response = await app.inject({ url: path, method, headers, payload: data });
      return { status: response.statusCode, body: response.json() };
    },
    stop: () => app.close(),
  };
}

async function temporaryLibrary(t, options) {
  const directory = await mkdtemp(join(tmpdir(), 'bookmark-library-'));
  const app = await start({ directory, file: ':memory:', ...options });
  t.after(async () => { await app.stop(); await removeFixture(directory); });
  return app;
}

async function removeFixture(directory) {
  const fixture = resolve(directory);
  assert.equal(dirname(fixture), resolve(tmpdir()));
  await rm(fixture, { recursive: true, force: true });
}

test('the library persists edits, detects stale writes, and unfiles bookmarks when a folder is deleted', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'bookmark-library-'));
  const file = join(directory, 'library.sqlite');
  let app;
  try {
    app = await start({ directory, file });
    assert.deepEqual(await app.call('/api/library'), { status: 200, body: { folders: [], bookmarks: [] } });
    const addFolder = await app.call('/api/bookmark-folders', 'POST', { name: 'Research', color: 'blue' });
    assert.equal(addFolder.status, 201);
    const folder = addFolder.body;
    const addBookmark = await app.call('/api/bookmarks', 'POST', {
      title: 'SQLite', url: 'https://sqlite.org/', folderId: folder.id,
    });
    assert.equal(addBookmark.status, 201);
    const bookmark = addBookmark.body;
    const changedFolder = await app.call(`/api/bookmark-folders/${folder.id}`, 'PUT', {
      ...folder, name: 'References', color: 'teal',
    });
    assert.equal(changedFolder.status, 200);
    assert.equal(changedFolder.body.color, 'teal');
    const changedBookmark = await app.call(`/api/bookmarks/${bookmark.id}`, 'PUT', {
      ...bookmark, title: 'SQLite documentation', url: 'https://sqlite.org/docs.html',
    });
    assert.equal(changedBookmark.status, 200);
    assert.equal((await app.call(`/api/bookmarks/${bookmark.id}`, 'PUT', bookmark)).status, 409);
    assert.equal((await app.call(`/api/bookmark-folders/${folder.id}`, 'DELETE', folder)).status, 409);
    assert.equal((await app.call(`/api/bookmark-folders/${folder.id}`, 'DELETE', changedFolder.body)).status, 200);
    assert.equal((await app.call(`/api/bookmarks/${bookmark.id}`, 'DELETE', changedBookmark.body)).status, 409);
    await app.stop();
    app = undefined;
    app = await start({ directory, file });
    const reopened = await app.call('/api/library');
    const saved = { ...changedBookmark.body, folderId: null, revision: 3 };
    assert.deepEqual(reopened.body, { folders: [], bookmarks: [saved] });
    assert.equal((await app.call(`/api/bookmarks/${bookmark.id}`, 'DELETE', saved)).status, 200);
    assert.equal((await app.call(`/api/bookmarks/${bookmark.id}`, 'PUT', saved)).status, 404);
  } finally {
    await app?.stop();
    await removeFixture(directory);
  }
});

test('validation protects the local library and its outbound preview endpoint', async t => {
  const app = await temporaryLibrary(t, { fetcher: () => assert.fail('Unexpected outbound request') });
  for (const url of ['javascript:alert(1)', 'ftp://example.com', 'https://user:pass@example.com', 'http:/example.com']) {
    assert.equal((await app.call('/api/bookmarks', 'POST', { title: 'Invalid', url })).status, 400);
  }
  assert.equal((await app.call('/api/bookmark-folders', 'POST', { name: 'Research', color: 'unknown' })).status, 400);
  assert.equal((await app.call('/api/bookmarks', 'POST', { title: 'A link', url: 'https://example.com', folderId: 5 })).status, 409);
  assert.equal((await app.call('/api/bookmarks', 'POST', { title: 'a'.repeat(17000) })).status, 413);
  assert.equal((await app.call('/api/bookmarks', 'POST', {}, { origin: 'https://example.com' })).status, 403);
  assert.equal((await app.call('/api/bookmarks', 'POST', {}, { 'sec-fetch-site': 'cross-site' })).status, 403);
  const local = await app.call('/api/bookmarks', 'POST', { title: 'Local', url: 'http://localhost:8000' });
  assert.equal(local.status, 201);
  assert.equal((await app.call(`/api/bookmarks/${local.body.id}/preview`, 'POST', { url: local.body.url })).status, 400);
  assert.equal((await app.call(`/api/bookmarks/${local.body.id}/preview`, 'POST', { url: 'https://example.com' })).status, 409);
});

test('summaries use only the provider and handle missing images, limits, and timeouts', async t => {
  const requests = [];
  let scenario = 'success';
  const app = await temporaryLibrary(t, {
    previewTimeout: 80,
    async fetcher(url, { signal, redirect }) {
      requests.push(new URL(url));
      assert.equal(redirect, 'error');
      if (scenario === 'timeout') {
        await delay(1000, undefined, { signal });
        assert.fail('The preview request should time out');
      }
      if (scenario === 'rate') return new Response(null, { status: 429 });
      if (url.searchParams.has('embed')) {
        return scenario === 'no-image'
          ? new Response(null, { status: 404 })
          : new Response(Uint8Array.of(1, 2, 3), { headers: { 'Content-Type': 'image/png' } });
      }
      return Response.json({
        status: 'success',
        data: { title: 'Example page', description: 'A page description.', image: { url: 'https://images.example.com/image.png' } },
      });
    },
  });
  const { body: item } = await app.call('/api/bookmarks', 'POST', { title: 'Example', url: 'https://example.com/?q=one#secret' });
  await app.call('/api/library');
  assert.equal(requests.length, 0);
  const getSummary = () => app.call(`/api/bookmarks/${item.id}/preview`, 'POST', { url: item.url });
  assert.deepEqual(await getSummary(), { status: 200, body: {
    title: 'Example page', description: 'A page description.', image: 'data:image/png;base64,AQID',
  } });
  assert.equal(requests[1].searchParams.get('embed'), 'image.url');
  for (const url of requests) {
    assert.equal(url.origin, 'https://api.microlink.io');
    assert.equal(url.searchParams.get('url'), 'https://example.com/?q=one');
  }
  scenario = 'no-image';
  assert.equal((await getSummary()).body.image, null);
  scenario = 'rate';
  assert.equal((await getSummary()).status, 429);
  scenario = 'timeout';
  assert.equal((await getSummary()).status, 502);
  assert.equal((await app.call('/api/library')).body.bookmarks[0].url, item.url);
});
