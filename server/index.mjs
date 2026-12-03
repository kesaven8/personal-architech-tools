import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createApp } from './app.mjs';

const previousLibrary = join(process.env.LOCALAPPDATA || join(homedir(), '.local', 'share'), 'BookmarkLibrary', 'library.sqlite');
const bookmarkFile = process.env.BOOKMARK_LIBRARY_DB || (existsSync(previousLibrary) ? previousLibrary : undefined);
const app = await createApp({
  directory: resolve(process.env.DIAGRAM_DIR ?? 'diagrams'),
  staticRoot: resolve('dist'),
  logger: true,
  bookmarkOptions: bookmarkFile ? { file: resolve(bookmarkFile) } : undefined,
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => { await app.close(); });
}

await app.listen({ host: process.env.HOST ?? '127.0.0.1', port: Number(process.env.PORT ?? 8080) });
