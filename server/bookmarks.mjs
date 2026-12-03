import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { bookmarkColors, summaryAddress, webAddress } from '../shared/bookmarks.mjs';
import { loadSummary } from './bookmark-preview.mjs';

function problem(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

function title(value, field) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed || trimmed.length > 120) throw problem(400, `Enter a ${field} between 1 and 120 characters.`);
  return trimmed;
}

function recordId(value) {
  const id = Number(value);
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(id)) throw problem(404, 'This item was not found.');
  return id;
}

function bodyOf(request) {
  const body = request.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw problem(400, 'Send a valid JSON object.');
  return body;
}

function openLibrary(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS folders (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, color TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS bookmarks (
      id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, url TEXT NOT NULL,
      folderId INTEGER REFERENCES folders(id) ON DELETE SET NULL,
      revision INTEGER NOT NULL DEFAULT 1
    );
    CREATE INDEX IF NOT EXISTS bookmarks_folder ON bookmarks(folderId);
    CREATE TRIGGER IF NOT EXISTS bookmark_folder_removed AFTER UPDATE OF folderId ON bookmarks
    WHEN OLD.folderId IS NOT NULL AND NEW.folderId IS NULL AND OLD.revision = NEW.revision
    BEGIN
      UPDATE bookmarks SET revision = revision + 1 WHERE id = NEW.id;
    END;
  `);

  return {
    close: () => db.close(),
    folders: {
      list: db.prepare('SELECT * FROM folders ORDER BY name COLLATE NOCASE, id'),
      find: db.prepare('SELECT * FROM folders WHERE id = ?'),
      insert: db.prepare('INSERT INTO folders (name, color) VALUES (?, ?) RETURNING *'),
      update: db.prepare('UPDATE folders SET name = ?, color = ?, revision = revision + 1 WHERE id = ? AND revision = ? RETURNING *'),
      remove: db.prepare('DELETE FROM folders WHERE id = ? AND revision = ?'),
    },
    bookmarks: {
      list: db.prepare('SELECT * FROM bookmarks ORDER BY id DESC'),
      find: db.prepare('SELECT * FROM bookmarks WHERE id = ?'),
      insert: db.prepare('INSERT INTO bookmarks (title, url, folderId) VALUES (?, ?, ?) RETURNING *'),
      update: db.prepare('UPDATE bookmarks SET title = ?, url = ?, folderId = ?, revision = revision + 1 WHERE id = ? AND revision = ? RETURNING *'),
      remove: db.prepare('DELETE FROM bookmarks WHERE id = ? AND revision = ?'),
    },
  };
}

export async function bookmarkRoutes(app, { file, fetcher = fetch, previewTimeout }) {
  let storage;
  const library = () => storage ??= openLibrary(file);
  app.addHook('onClose', async () => { storage?.close(); });

  function folderValues(body) {
    const name = title(body.name, 'folder name');
    if (typeof body.color !== 'string' || !Object.hasOwn(bookmarkColors, body.color)) throw problem(400, 'Choose a folder color.');
    return [name, body.color];
  }

  function bookmarkValues(body) {
    const name = title(body.title, 'bookmark title');
    const url = webAddress(body.url);
    if (!url) throw problem(400, 'Enter a valid HTTP or HTTPS address without a username or password.');
    const folder = body.folderId ?? null;
    if (folder !== null && (!Number.isSafeInteger(folder) || !library().folders.find.get(folder))) {
      throw problem(409, 'That folder is no longer available. Choose another folder or Unfiled.');
    }
    return [name, url.href, folder];
  }

  app.get('/api/library', async () => ({ folders: library().folders.list.all(), bookmarks: library().bookmarks.list.all() }));

  function registerCollection(path, collection, values) {
    app.post(path, { bodyLimit: 16384 }, async (request, reply) =>
      reply.code(201).send(library()[collection].insert.get(...values(bodyOf(request)))));
    for (const method of ['PUT', 'DELETE']) {
      app.route({ method, url: `${path}/:id`, bodyLimit: 16384, async handler(request) {
        const id = recordId(request.params.id);
        const body = bodyOf(request);
        const { find, update, remove } = library()[collection];
        const record = find.get(id);
        if (!record) throw problem(404, 'This item was deleted. Your edits are still in the form.');
        if (!Number.isSafeInteger(body.revision) || body.revision < 1) throw problem(400, 'A saved revision is required.');
        if (record.revision === body.revision) {
          if (method === 'PUT') {
            const updated = update.get(...values(body), id, body.revision);
            if (updated) return updated;
          } else if (remove.run(id, body.revision).changes) {
            return { id };
          }
        }
        throw problem(409, 'This item changed in another tab. Review the update before saving again.');
      } });
    }
  }
  registerCollection('/api/bookmark-folders', 'folders', folderValues);
  registerCollection('/api/bookmarks', 'bookmarks', bookmarkValues);

  app.post('/api/bookmarks/:id/preview', { bodyLimit: 16384 }, async (request, reply) => {
    const id = recordId(request.params.id);
    const find = library().bookmarks.find;
    const record = find.get(id);
    if (!record) throw problem(404, 'This bookmark was deleted.');
    if (bodyOf(request).url !== record.url) throw problem(409, 'The bookmark address changed. Reopen the preview to continue.');
    const address = summaryAddress(record.url);
    if (!address) throw problem(400, 'Page summaries are available for public web addresses.');
    let summary;
    try {
      summary = await loadSummary(address, fetcher, previewTimeout);
    } catch {
      return reply.code(502).send({ message: 'Page summary is unavailable. You can still open the saved link.' });
    }
    if (find.get(id)?.url !== record.url) throw problem(409, 'The bookmark changed. Reopen the preview to continue.');
    if (summary.rateLimited) throw problem(429, 'The preview service reached its request limit. Try again later.');
    return summary;
  });
}
