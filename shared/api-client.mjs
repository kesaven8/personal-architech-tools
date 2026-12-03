import { z } from 'zod';

export const apiMethods = /** @type {const} */ (['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
export const apiLimit = 5 * 1024 * 1024;
export const permitsBody = method => method !== 'GET' && method !== 'HEAD';
export const credentialHeader = name => /^(authorization|proxy-authorization|cookie|cookie2|x-api-key|api-key|x-auth-token|x-access-token)$/i.test(name.trim());
export const apiId = z.uuid();
export const apiRevision = z.number().int().positive();
const name = z.string().trim().min(1).max(120);
const value = z.string().max(65536);
/** @template {z.ZodType<{ id: string }>} T @param {T} schema */
const rows = schema => z.array(schema).max(100).refine(items => new Set(items.map(item => item.id)).size === items.length, 'Duplicate row IDs.');
const row = z.object({ id: apiId, enabled: z.boolean(), key: z.string().max(1024), value, sensitive: z.boolean() });
const attachment = z.object({
  name: z.string().min(1).max(255), type: z.string().max(255), data: z.string().max(apiLimit),
});
const auth = z.object({
  mode: z.enum(['none', 'bearer', 'basic', 'api-key']),
  key: z.string().max(1024), placement: z.enum(['header', 'query']),
  username: value.optional(), secret: value.optional(),
});
const body = z.object({
  mode: z.enum(['none', 'json', 'xml', 'text', 'urlencoded', 'multipart', 'binary']),
  text: z.string().max(apiLimit), fields: rows(row.extend({ kind: z.enum(['text', 'file']), file: attachment.optional() })),
  file: attachment.optional(),
});
export const apiRequest = z.object({
  id: apiId, name, method: z.enum(apiMethods), url: z.string().max(16384),
  params: rows(row), headers: rows(row), auth, body,
});
export const collectionContent = z.object({
  name, requests: z.array(apiRequest).max(100)
    .refine(items => new Set(items.map(item => item.id)).size === items.length, 'Duplicate request IDs.'),
});
export const collectionDocument = collectionContent.extend({ version: z.literal(1), id: apiId, revision: apiRevision });
export const collectionExport = collectionContent.extend({ version: z.literal(1), format: z.literal('system-notebook-api-collection') });

export const variableNamePattern = /^[A-Za-z0-9_.-]+$/;
export const variableReference = /\{\{([A-Za-z0-9_.-]+)\}\}/g;
const completeReference = new RegExp(`^${variableReference.source}$`);
const bearerReference = new RegExp(`^Bearer ${variableReference.source}$`, 'i');
const templatedHeader = new RegExp(variableReference.source);
export const privateHeader = name => credentialHeader(name) || templatedHeader.test(name);
const savedCredential = value => completeReference.test(value ?? '') ? value : undefined;

export function savedRequest(request) {
  const clear = row => row.sensitive ? { ...row, value: savedCredential(row.value) ?? '' } : row;
  const headers = request.headers.map(row => {
    const header = { ...row, sensitive: row.sensitive || privateHeader(row.key) };
    return (/^authorization$/i.test(row.key.trim()) || templatedHeader.test(row.key)) && bearerReference.test(row.value)
      ? header : clear(header);
  });
  const { mode, key, placement, username, secret } = request.auth;
  const auth = { mode, key, placement };
  const savedUsername = mode === 'basic' ? savedCredential(username) : undefined;
  const savedSecret = mode === 'none' ? undefined : savedCredential(secret);
  const { mode: bodyMode, text, fields } = request.body;
  return {
    ...request, headers, params: request.params.map(clear), auth: {
      ...auth, ...(savedUsername && { username: savedUsername }), ...(savedSecret && { secret: savedSecret }),
    },
    body: {
      mode: bodyMode, text,
      fields: fields.map(({ file, ...row }) => clear(row.kind === 'file' ? { ...row, value: '' } : row)),
    },
  };
}
