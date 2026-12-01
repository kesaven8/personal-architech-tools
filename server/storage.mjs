import { randomUUID } from 'node:crypto';
import { readFile, rename, unlink, writeFile } from 'node:fs/promises';

export async function readDocument(file, schema) {
  try {
    return schema.parse(JSON.parse(await readFile(file, 'utf8')));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export async function writeDocument(file, document, log) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(document, null, 2)}\n`, { flag: 'wx', flush: true });
    await rename(temporary, file);
  } finally {
    await unlink(temporary).catch(error => {
      if (error.code !== 'ENOENT') log.warn(error, 'Could not remove temporary storage file');
    });
  }
}

export function createWriteQueue() {
  const pending = new Map();
  return async function serialized(file, operation) {
    const previous = pending.get(file) ?? Promise.resolve();
    const current = previous.catch(() => {}).then(operation);
    pending.set(file, current);
    try {
      return await current;
    } finally {
      if (pending.get(file) === current) pending.delete(file);
    }
  };
}
