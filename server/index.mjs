import { resolve } from 'node:path';
import { createApp } from './app.mjs';

const app = await createApp({
  directory: resolve(process.env.DIAGRAM_DIR ?? 'diagrams'),
  staticRoot: resolve('dist'),
  logger: true,
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => { await app.close(); });
}

await app.listen({ host: process.env.HOST ?? '127.0.0.1', port: Number(process.env.PORT ?? 8080) });
