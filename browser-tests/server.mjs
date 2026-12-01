import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createApp } from '../server/app.mjs';

const directory = await mkdtemp(join(tmpdir(), 'system-notebook-browser-'));
const app = await createApp({ directory, staticRoot: resolve('dist') });
async function shutdown() {
  await app.close();
  await rm(directory, { recursive: true });
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
await app.listen({ port: 4179, host: '127.0.0.1' });
