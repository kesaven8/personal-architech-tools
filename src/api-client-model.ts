import type { z } from 'zod';
import { apiLimit, permitsBody, variableReference, type apiRequest, type collectionDocument } from '../shared/api-client.mjs';
import type { Environment } from './api-client-environment-model';
import { blobDataUrl } from './download';
import { ApiError } from './model';

export type ApiDraft = z.infer<typeof apiRequest>;
export type Collection = z.infer<typeof collectionDocument>;
export type Row = ApiDraft['params'][number];
export type Field = ApiDraft['body']['fields'][number];
export type Attachment = NonNullable<ApiDraft['body']['file']>;
export type ApiResponse = {
  status: number; statusText: string; headers: [string, string][]; contentType: string;
  bytes: number; truncated: boolean; text: string | null; data: string; elapsedMs: number;
};
export type CollectionList = { collections: Collection[]; unreadable: string[] };
export const collectionsUrl = '/api/api-client/collections';
export const blankRow = (): Row => ({ id: crypto.randomUUID(), enabled: true, key: '', value: '', sensitive: false });
export const blankDraft = (): ApiDraft => ({
  id: crypto.randomUUID(), name: 'Untitled request', method: 'GET', url: '', params: [], headers: [],
  auth: { mode: 'none', key: '', placement: 'header' },
  body: { mode: 'none', text: '', fields: [] },
});

export async function loadAttachment(file: File): Promise<Attachment> {
  if (file.size > Math.floor(apiLimit / 4) * 3) throw new Error('Choose a file smaller than 3.75 MiB.');
  const data = await blobDataUrl(file);
  return { name: file.name, type: file.type, data: data.slice(data.indexOf(',') + 1) };
}

export async function sendRequest(draft: ApiDraft, signal: AbortSignal, environment?: Environment): Promise<ApiResponse> {
  const variables = new Map(environment?.variables.map(variable => [variable.name, variable]));
  const sizeError = 'The complete request exceeds the 5 MiB limit.';
  let expandedLength = 0;
  function resolve(text: string) {
    let length = 0;
    let end = 0;
    const resolved = text.replace(variableReference, (reference, name: string, offset: number) => {
      const variable = variables.get(name);
      if (!environment) throw new Error(`Select an environment to resolve ${reference}.`);
      if (!variable) throw new Error(`Variable ${reference} is missing from the selected environment.`);
      if (variable.private && !variable.value) throw new Error(`Enter a value for private variable ${reference} in Manage environments.`);
      const value = variable.value ?? '';
      length += offset - end + value.length;
      end = offset + reference.length;
      if (expandedLength + length > apiLimit) throw new Error(sizeError);
      return value;
    });
    expandedLength += resolved.length;
    if (expandedLength > apiLimit) throw new Error(sizeError);
    return resolved;
  }
  const resolveRows = <T extends Row>(rows: T[]) => rows.filter(row => row.enabled && row.key.trim()).map(row => ({
    ...row, key: resolve(row.key), value: 'kind' in row && row.kind === 'file' ? row.value : resolve(row.value),
  }));
  const mode = permitsBody(draft.method) ? draft.body.mode : 'none';
  const usesText = mode === 'json' || mode === 'xml' || mode === 'text';
  const usesFields = mode === 'urlencoded' || mode === 'multipart';
  const { mode: authMode, key, placement, username, secret } = draft.auth;
  const body = JSON.stringify({
    ...draft, name: draft.name.trim() || 'Untitled request', url: resolve(draft.url),
    params: resolveRows(draft.params), headers: resolveRows(draft.headers),
    auth: { mode: authMode, key: authMode === 'api-key' ? resolve(key) : key, placement,
      username: authMode === 'basic' && username !== undefined ? resolve(username) : undefined,
      secret: authMode !== 'none' && secret !== undefined ? resolve(secret) : undefined },
    body: { mode, text: usesText ? resolve(draft.body.text) : '',
      fields: usesFields ? resolveRows(draft.body.fields) : [],
      file: mode === 'binary' ? draft.body.file : undefined },
  });
  if (new Blob([body]).size > apiLimit) throw new Error(sizeError);
  const response = await fetch('/api/api-client/send', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-System-Notebook-API-Client': '1' }, body, signal,
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new ApiError(payload?.message ?? 'System Workbench could not send the request.', response.status);
  }
  return response.json();
}

export function responseLanguage(contentType: string) {
  const mime = contentType.split(';')[0].trim().toLowerCase();
  if (/[/+]json$/.test(mime)) return 'json';
  if (/[/+]xml$/.test(mime)) return 'xml';
  return '';
}
