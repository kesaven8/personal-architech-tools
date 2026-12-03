import { randomUUID } from 'node:crypto';
import { mkdir, readdir, unlink } from 'node:fs/promises';
import { STATUS_CODES, validateHeaderName, validateHeaderValue } from 'node:http';
import { join } from 'node:path';
import { apiId, apiLimit, apiRequest, apiRevision, collectionContent, collectionDocument, collectionExport,
  permitsBody, savedRequest } from '../shared/api-client.mjs';
import { createWriteQueue, readDocument, writeDocument } from './storage.mjs';

const managedHeaders = new Set([
  'connection', 'content-length', 'expect', 'host', 'keep-alive', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade', 'x-system-notebook-api-client',
]);
const rawTypes = { json: 'application/json; charset=utf-8', xml: 'application/xml; charset=utf-8', text: 'text/plain; charset=utf-8' };
const enabled = rows => rows.filter(row => row.enabled && row.key.trim());
const invalid = message => Object.assign(new Error(message), { statusCode: 400 });

function fileBlob(file) {
  if (!file) throw invalid('Choose a file before sending.');
  const bytes = Buffer.from(file.data, 'base64');
  if (bytes.toString('base64') !== file.data) throw invalid('The selected file data is invalid.');
  return new Blob([bytes], { type: file.type || 'application/octet-stream' });
}

function outboundRequest(request) {
  let url;
  try { url = new URL(request.url); } catch { throw invalid('Enter a complete HTTP or HTTPS URL.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw invalid('Use an HTTP or HTTPS URL and enter credentials in Authorization.');
  }
  url.hash = '';
  const query = new URLSearchParams(enabled(request.params).map(row => [row.key, row.value]));
  const headers = new Headers();
  function appendHeader(key, value) {
    if (managedHeaders.has(key.toLowerCase())) throw invalid('One of the headers is managed by the HTTP client.');
    try {
      validateHeaderName(key);
      validateHeaderValue(key, value);
      headers.append(key, value);
    } catch {
      throw invalid('Check the names and values of your request headers.');
    }
  }
  for (const row of enabled(request.headers)) appendHeader(row.key.trim(), row.value);
  const { auth } = request;
  if (auth.mode !== 'none') {
    const key = auth.mode === 'api-key' ? auth.key.trim() : 'Authorization';
    if (!key) throw invalid('Enter the API key name.');
    if (!auth.secret && !(auth.mode === 'basic' && auth.username)) throw invalid('Enter the required authorization credentials.');
    if (auth.mode === 'api-key' && auth.placement === 'query') {
      if (url.searchParams.has(key) || query.has(key)) throw invalid('The API key conflicts with an existing query parameter.');
      query.append(key, auth.secret);
    } else {
      if (headers.has(key)) throw invalid('Authorization conflicts with a manually entered header.');
      const value = auth.mode === 'bearer' ? `Bearer ${auth.secret}` : auth.mode === 'basic'
        ? `Basic ${Buffer.from(`${auth.username ?? ''}:${auth.secret ?? ''}`).toString('base64')}` : auth.secret;
      appendHeader(key, value);
    }
  }
  if (query.size) url.search += `${url.search ? '&' : '?'}${query}`;

  let body;
  const payload = request.body;
  if (permitsBody(request.method)) {
    if (Object.hasOwn(rawTypes, payload.mode)) {
      body = payload.text;
      if (!headers.has('content-type')) headers.set('content-type', rawTypes[payload.mode]);
    } else if (payload.mode === 'urlencoded') {
      body = new URLSearchParams(enabled(payload.fields).map(row => [row.key, row.value]));
    } else if (payload.mode === 'multipart') {
      if (headers.has('content-type')) throw invalid('Disable the custom Content-Type so the multipart boundary can be generated.');
      body = new FormData();
      for (const row of enabled(payload.fields)) {
        if (row.kind === 'file') body.append(row.key, fileBlob(row.file), row.file.name);
        else body.append(row.key, row.value);
      }
    } else if (payload.mode === 'binary') {
      body = fileBlob(payload.file);
    }
  }
  return { url, options: { method: request.method, headers, body, redirect: 'manual' } };
}

async function captureResponse(response) {
  const reader = response.body?.getReader();
  const chunks = [];
  let bytes = 0;
  let truncated = false;
  if (reader) {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const remaining = apiLimit - bytes;
        chunks.push(value.subarray(0, remaining));
        bytes += Math.min(value.length, remaining);
        if (value.length > remaining) {
          truncated = true;
          void reader.cancel().catch(() => {});
          break;
        }
      }
    } finally {
      reader.releaseLock();
    }
  }
  const data = Buffer.concat(chunks, bytes);
  const headers = [...response.headers];
  const contentType = response.headers.get('content-type') ?? '';
  const mediaType = contentType.split(';')[0].trim();
  let text = null;
  if (/^(?:text\/|(?:application|image)\/(?:[\w.-]+\+)?(?:json|xml)$|application\/(?:javascript|x-www-form-urlencoded)$)/i.test(mediaType) || !mediaType || bytes === 0) {
    const charset = /charset\s*=\s*"?([^;"\s]+)/i.exec(contentType)?.[1] ?? 'utf-8';
    try { text = new TextDecoder(charset, { fatal: !mediaType }).decode(data); }
    catch { if (mediaType) text = data.toString('utf8'); }
    if (!mediaType && text?.includes('\0')) text = null;
  }
  return { status: response.status, statusText: response.statusText || STATUS_CODES[response.status] || '',
    headers, contentType, bytes, truncated, text, data: data.toString('base64') };
}

export async function apiClientRoutes(app, { directory, timeout = 30000 }) {
  const serialized = createWriteQueue();
  const fileOf = id => join(directory, `${id}.json`);
  const load = id => readDocument(fileOf(id), collectionDocument);
  const save = document => writeDocument(fileOf(document.id), document, app.log);
  const base = '/api/api-client';
  const collections = `${base}/collections`;
  const missing = reply => reply.code(404).send({ message: 'Collection not found.' });
  const badCollection = reply => reply.code(400).send({ message: 'The collection is invalid or exceeds its limits.' });
  const conflict = reply => reply.code(409).send({ message: 'A newer version of this collection is saved.' });

  app.post(`${base}/send`, async (request, reply) => {
    // A cross-origin form cannot set this header. The app also checks Host and Origin.
    if (request.headers['x-system-notebook-api-client'] !== '1' ||
        request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return reply.code(403).send({ message: 'Open the API Client in System Workbench to send requests.' });
    }
    const draft = apiRequest.safeParse(request.body);
    if (!draft.success) return reply.code(400).send({ message: 'Check the request fields and size limits.' });
    const { url, options } = outboundRequest(draft.data);
    const disconnect = new AbortController();
    const abort = () => disconnect.abort();
    reply.raw.once('close', abort);
    const deadline = AbortSignal.timeout(timeout);
    const signal = AbortSignal.any([disconnect.signal, deadline]);
    const start = performance.now();
    try {
      const response = await fetch(url, { ...options, signal });
      const capture = await captureResponse(response);
      return { ...capture, elapsedMs: Math.round(performance.now() - start) };
    } catch {
      if (disconnect.signal.aborted) return reply;
      return deadline.aborted
        ? reply.code(504).send({ message: 'The request timed out.' })
        : reply.code(502).send({ message: 'Could not reach the API. Check the URL, connection, and TLS certificate.' });
    } finally {
      reply.raw.off('close', abort);
    }
  });

  app.get(collections, async () => {
    const items = [];
    const unreadable = [];
    const files = await readdir(directory).catch(error => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const id = apiId.safeParse(file.slice(0, -5));
      if (!id.success) continue;
      try {
        const collection = await load(id.data);
        if (collection) items.push(collection);
      } catch {
        unreadable.push(file);
      }
    }
    items.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    return { collections: items, unreadable };
  });

  async function create(content, reply) {
    const collection = { name: content.name, requests: content.requests.map(savedRequest),
      version: 1, revision: 1, id: randomUUID() };
    await mkdir(directory, { recursive: true });
    await save(collection);
    return reply.code(201).send(collection);
  }

  app.post(collections, async (request, reply) => {
    const content = collectionContent.safeParse(request.body);
    return content.success ? create(content.data, reply) : badCollection(reply);
  });
  app.post(`${collections}/import`, async (request, reply) => {
    const content = collectionExport.safeParse(request.body);
    return content.success ? create(content.data, reply) : badCollection(reply);
  });
  app.get(`${collections}/:id/export`, async (request, reply) => {
    const id = apiId.safeParse(request.params.id);
    const collection = id.success ? await load(id.data) : null;
    return collection ? { version: 1, format: 'system-notebook-api-collection', name: collection.name,
      requests: collection.requests.map(savedRequest) } : missing(reply);
  });

  app.put(`${collections}/:id`, async (request, reply) => {
    const id = apiId.safeParse(request.params.id);
    if (!id.success) return missing(reply);
    const content = collectionContent.extend({ revision: apiRevision }).safeParse(request.body);
    if (!content.success) return badCollection(reply);
    return serialized(id.data, async () => {
      const existing = await load(id.data);
      if (!existing) return missing(reply);
      if (existing.revision !== content.data.revision) return conflict(reply);
      const collection = { ...existing, name: content.data.name, requests: content.data.requests.map(savedRequest),
        revision: existing.revision + 1 };
      await save(collection);
      return collection;
    });
  });
  app.delete(`${collections}/:id`, async (request, reply) => {
    const id = apiId.safeParse(request.params.id);
    const revision = apiRevision.safeParse(request.body?.revision);
    if (!id.success) return missing(reply);
    if (!revision.success) return badCollection(reply);
    return serialized(id.data, async () => {
      const existing = await load(id.data);
      if (!existing) return missing(reply);
      if (existing.revision !== revision.data) return conflict(reply);
      await unlink(fileOf(existing.id));
      return reply.code(204).send();
    });
  });
}
