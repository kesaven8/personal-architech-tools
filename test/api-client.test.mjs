import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { createApp } from '../server/app.mjs';
import { apiLimit } from '../shared/api-client.mjs';

const endpoint = '/api/api-client/send';
const collectionPath = '/api/api-client/collections';
const sendHeaders = { 'Content-Type': 'application/json', 'X-System-Notebook-API-Client': '1' };
const row = (key, value, extra) => ({ id: randomUUID(), enabled: true, key, value, sensitive: false, ...extra });
const draft = (url, extra) => ({
  id: randomUUID(), name: 'Request', method: 'GET', url, params: [], headers: [],
  auth: { mode: 'none', key: '', placement: 'header' }, body: { mode: 'none', fields: [], text: '' }, ...extra,
});
const file = { name: 'sample.bin', type: 'application/octet-stream', data: Buffer.from([0, 16, 255]).toString('base64') };

async function useApp(t, options) {
  const directory = await mkdtemp(join(tmpdir(), 'system-notebook-api-'));
  let app = await createApp({ directory, ...options });
  t.after(async () => { await app.close(); await rm(directory, { recursive: true }); });
  return { directory, app, restart: async () => { await app.close(); app = await createApp({ directory }); return app; } };
}

async function listen(t, handler) {
  const fixture = createServer(handler);
  fixture.listen(0, '127.0.0.1');
  await once(fixture, 'listening');
  t.after(() => new Promise(resolve => fixture.close(resolve)));
  return `http://127.0.0.1:${fixture.address().port}`;
}

test('REST dispatch preserves methods, query order, headers, auth and request bodies', async t => {
  const { app } = await useApp(t);
  const url = await listen(t, async (request, reply) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    reply.setHeader('Content-Type', 'application/json');
    reply.setHeader('X-Fixture-Method', request.method);
    reply.end(JSON.stringify({ url: request.url, headers: request.headers, body: Buffer.concat(chunks).toString('base64') }));
  });
  async function send(payload) {
    const result = await app.inject({ method: 'POST', url: endpoint, headers: sendHeaders, payload });
    assert.equal(result.statusCode, 200, result.body);
    return result.json();
  }
  for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']) {
    const response = await send(draft(url, { method, body: { mode: 'json', fields: [], text: '{"a":1}' } }));
    assert.ok(response.headers.some(([key, value]) => key === 'x-fixture-method' && value === method));
    if (method === 'HEAD') assert.equal(response.text, '');
    else assert.equal(Buffer.from(JSON.parse(response.text).body, 'base64').toString(), method === 'GET' ? '' : '{"a":1}');
  }
  const bearer = draft(`${url}/api?item=%20&signed=a%2Fb#part`, {
    params: [row('item', 'a+b'), row('ignore', 'yes', { enabled: false }), row('item', 'c')],
    headers: [row('X-Custom', 'sample'), row('cookie', 'session=one')],
    auth: { mode: 'bearer', key: '', placement: 'header', secret: 'test-token' },
  });
  let echo = JSON.parse((await send(bearer)).text);
  assert.equal(echo.url, '/api?item=%20&signed=a%2Fb&item=a%2Bb&item=c');
  assert.equal(echo.headers.authorization, 'Bearer test-token');
  assert.equal(echo.headers['x-custom'], 'sample');
  assert.equal(echo.headers.cookie, 'session=one');

  for (const [auth, field, expected] of [
    [{ mode: 'basic', key: '', placement: 'header', username: 'me', secret: 'pass' }, 'authorization', 'Basic bWU6cGFzcw=='],
    [{ mode: 'api-key', key: 'X-Key', placement: 'header', secret: 'secret' }, 'x-key', 'secret'],
  ]) {
    echo = JSON.parse((await send(draft(url, { auth }))).text);
    assert.equal(echo.headers[field], expected);
  }
  const queryKey = { mode: 'api-key', key: 'key', placement: 'query', secret: 'a+b' };
  assert.equal(JSON.parse((await send(draft(url, { auth: queryKey }))).text).url, '/?key=a%2Bb');

  echo = JSON.parse((await send(draft(url, { method: 'POST', body: {
    mode: 'urlencoded', text: '', fields: [row('word', 'one two', { kind: 'text' }), row('word', 'three', { kind: 'text' })],
  } }))).text);
  assert.match(echo.headers['content-type'], /^application\/x-www-form-urlencoded/);
  assert.equal(Buffer.from(echo.body, 'base64').toString(), 'word=one+two&word=three');
  echo = JSON.parse((await send(draft(url, { method: 'POST', body: {
    mode: 'multipart', text: '', fields: [row('note', 'example', { kind: 'text' }), row('attachment', '', { kind: 'file', file })],
  } }))).text);
  assert.match(echo.headers['content-type'], /^multipart\/form-data; boundary=/);
  const multipart = Buffer.from(echo.body, 'base64');
  assert.ok(multipart.includes('filename="sample.bin"'));
  assert.ok(multipart.includes(Buffer.from(file.data, 'base64')));
  echo = JSON.parse((await send(draft(url, { method: 'PUT', headers: [row('content-type', 'application/x-test')],
    body: { mode: 'binary', text: '', fields: [], file } }))).text);
  assert.equal(echo.body, file.data);
  assert.equal(echo.headers['content-type'], 'application/x-test');
  echo = JSON.parse((await send(draft(url, { method: 'POST', body: { mode: 'xml', text: '<doc/>', fields: [] } }))).text);
  assert.match(echo.headers['content-type'], /^application\/xml/);
  assert.equal(Buffer.from(echo.body, 'base64').toString(), '<doc/>');

  for (const payload of [draft(`${url}?key=other`, { auth: queryKey }),
    { ...bearer, headers: [row('AUTHORIZATION', 'manual')] }, draft('file:///etc/hosts'),
    draft(url, { headers: [row('invalid header', 'value')] })]) {
    assert.equal((await app.inject({ method: 'POST', url: endpoint, headers: sendHeaders, payload })).statusCode, 400);
  }
  assert.equal((await app.inject({ method: 'POST', url: endpoint, payload: bearer })).statusCode, 403);
  assert.equal((await app.inject({ method: 'POST', url: endpoint, headers: { ...sendHeaders, origin: 'https://example.org' }, payload: bearer })).statusCode, 403);
  assert.equal((await app.inject({ method: 'POST', url: endpoint, headers: sendHeaders,
    payload: { ...bearer, oversized: 'x'.repeat(apiLimit) } })).statusCode, 413);
});

test('captures redirects and binary data, limits decoded previews and aborts stalled requests', async t => {
  const { app } = await useApp(t, { apiClientOptions: { timeout: 1200 } });
  let received;
  let disconnected;
  const started = new Promise(resolve => { received = resolve; });
  const closed = new Promise(resolve => { disconnected = resolve; });
  const url = await listen(t, (request, reply) => {
    if (request.url === '/redirect') {
      reply.writeHead(302, { Location: '/binary' }).end();
    } else if (request.url === '/binary') {
      reply.writeHead(200, { 'Content-Type': 'application/octet-stream' }).end(Buffer.from(file.data, 'base64'));
    } else if (request.url === '/large') {
      reply.writeHead(200, { 'Content-Type': 'text/plain', 'Content-Encoding': 'gzip' }).end(gzipSync('a'.repeat(apiLimit + 1)));
    } else if (request.url === '/cancel') {
      reply.once('close', disconnected);
      received();
    }
  });
  const probe = path => app.inject({ method: 'POST', url: endpoint, headers: sendHeaders, payload: draft(url + path) });
  const redirected = (await probe('/redirect')).json();
  assert.equal(redirected.status, 302);
  assert.ok(redirected.headers.some(([key, value]) => key === 'location' && value === '/binary'));
  const binary = (await probe('/binary')).json();
  assert.equal(binary.text, null);
  assert.equal(binary.data, file.data);
  const large = (await probe('/large')).json();
  assert.equal(large.truncated, true);
  assert.equal(large.bytes, apiLimit);
  assert.equal(large.text.length, apiLimit);
  assert.equal((await probe('/timeout')).statusCode, 504);

  const local = await app.listen({ host: '127.0.0.1', port: 0 });
  const abort = new AbortController();
  const sending = fetch(local + endpoint, { method: 'POST', headers: sendHeaders,
    body: JSON.stringify(draft(url + '/cancel')), signal: abort.signal });
  await started;
  abort.abort();
  await assert.rejects(sending, { name: 'AbortError' });
  await closed;
});

test('stores and round-trips versioned collections while stripping session-only data', async t => {
  const instance = await useApp(t);
  let { app } = instance;
  const item = draft('https://test.invalid/literal', {
    headers: [row('Authorization', 'secret-header'), row('X-Test', 'public')],
    params: [row('private', 'secret-param', { sensitive: true })],
    auth: { mode: 'basic', key: '', placement: 'header', username: 'secret-user', secret: 'secret-password' },
    body: { mode: 'multipart', text: 'literal body', file,
      fields: [row('attachment', '', { kind: 'file', file }), row('private', 'secret-field', { sensitive: true, kind: 'text' })] },
  });
  const created = await app.inject({ method: 'POST', url: collectionPath, payload: { name: 'Checks', requests: [item] } });
  assert.equal(created.statusCode, 201);
  const collection = created.json();
  const path = `${collectionPath}/${collection.id}`;
  const disk = await readFile(join(instance.directory, 'api-client', `${collection.id}.json`), 'utf8');
  assert.doesNotMatch(disk, /secret-|sample\.bin/);
  assert.match(disk, /literal body/);
  assert.equal(collection.requests[0].headers[0].sensitive, true);
  assert.equal(collection.requests[0].auth.mode, 'basic');
  const updated = await app.inject({ method: 'PUT', url: path, payload: { ...collection, name: 'Renamed' } });
  assert.equal(updated.statusCode, 200);
  assert.equal((await app.inject({ method: 'PUT', url: path, payload: collection })).statusCode, 409);
  assert.equal((await app.inject({ method: 'DELETE', url: path, payload: { revision: 1 } })).statusCode, 409);
  app = await instance.restart();
  assert.deepEqual((await app.inject(collectionPath)).json().collections, [updated.json()]);

  const exported = (await app.inject(path + '/export')).json();
  assert.equal(exported.version, 1);
  assert.doesNotMatch(JSON.stringify(exported), /secret-|sample\.bin/);
  const imported = await app.inject({ method: 'POST', url: collectionPath + '/import', payload: { ...exported, requests: [item] } });
  assert.equal(imported.statusCode, 201);
  assert.notEqual(imported.json().id, collection.id);
  assert.deepEqual(imported.json().requests, exported.requests);
  assert.equal((await app.inject({ method: 'DELETE', url: path, payload: { revision: 2 } })).statusCode, 204);
});

test('keeps credential references when collections are saved, exported and imported', async t => {
  const { app } = await useApp(t);
  const item = draft('{{baseUrl}}/orders', {
    headers: [row('Authorization', 'Bearer {{token}}'), row('X-API-Key', '{{key}}'),
      row('{{headerName}}', 'literal-secret'), row('Cookie', '{{cookie}}; literal-secret')],
    params: [row('tenant', '{{tenant}}', { sensitive: true })],
    auth: { mode: 'basic', key: '', placement: 'header', username: '{{user}}', secret: 'literal-secret{{password}}' },
    body: { mode: 'urlencoded', text: '', fields: [row('account', '{{account}}', { sensitive: true, kind: 'text' })] },
  });
  const created = await app.inject({ method: 'POST', url: collectionPath, payload: { name: 'References', requests: [item] } });
  assert.equal(created.statusCode, 201);
  const exported = (await app.inject(`${collectionPath}/${created.json().id}/export`)).json();
  const [saved] = exported.requests;
  assert.equal(saved.url, item.url);
  assert.deepEqual(saved.headers.map(header => header.value), ['Bearer {{token}}', '{{key}}', '', '']);
  assert.equal(saved.params[0].value, '{{tenant}}');
  assert.equal(saved.auth.username, '{{user}}');
  assert.equal(saved.auth.secret, undefined);
  assert.equal(saved.body.fields[0].value, '{{account}}');
  assert.doesNotMatch(JSON.stringify(exported), /literal-secret/);
  const imported = await app.inject({ method: 'POST', url: collectionPath + '/import', payload: exported });
  assert.equal(imported.statusCode, 201);
  assert.deepEqual(imported.json().requests, exported.requests);
});
