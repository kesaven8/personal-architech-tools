import type { z } from 'zod';
import type { blockSchema, pageContent, pageDocument, pageFolder, shortcutDocument } from '../shared/workspace.mjs';
import { request } from './model';

export type Block = z.infer<typeof blockSchema>;
export type PageContent = z.infer<typeof pageContent>;
export type Page = z.infer<typeof pageDocument>;
export type PageSummary = Pick<Page, 'id' | 'title' | 'updatedAt' | 'revision' | 'folderId' | 'archived'>;
export type PageFolder = z.infer<typeof pageFolder>;
export type PagePlacement = { folderId: string | null } | { archived: boolean };
export type Shortcuts = z.infer<typeof shortcutDocument>;
export type Shortcut = Shortcuts['shortcuts'][number];
export type PageSearchResult = { pageId: string; title: string; blockId: string | null; excerpt: string };
export type DiagramBacklink = { pageId: string; title: string; blockId: string; archived: boolean };

export const pages = {
  search: (q: string, archived: boolean, signal: AbortSignal) =>
    request<{ results: PageSearchResult[]; folders: PageFolder[]; hasMore: boolean; unreadable: number }>(
      `/api/pages/search?${new URLSearchParams({ q, archived: String(archived) })}`, 'GET', undefined, signal),
  list: (signal?: AbortSignal) => request<{ pages: PageSummary[]; folders: PageFolder[]; unreadable: number }>('/api/pages', 'GET', undefined, signal),
  get: (id: string, signal?: AbortSignal) => request<Page>(`/api/pages/${encodeURIComponent(id)}`, 'GET', undefined, signal),
  create: (content: PageContent & { folderId?: string | null }) => request<Page>('/api/pages', 'POST', content),
  save: (page: Page, content: PageContent) => request<Page>(`/api/pages/${page.id}`, 'PUT', {
    title: content.title, blocks: content.blocks, walkthrough: content.walkthrough, revision: page.revision,
  }),
  remove: (page: PageSummary) => request<void>(`/api/pages/${page.id}`, 'DELETE', { revision: page.revision }),
  organize: (page: PageSummary, placement: PagePlacement) => request<Page>(`/api/pages/${page.id}/placement`, 'PUT', { ...placement, revision: page.revision }),
};

export const pageFolders = {
  create: (title: string) => request<PageFolder>('/api/page-folders', 'POST', { title }),
  archive: (folder: PageFolder) => request<PageFolder>(`/api/page-folders/${folder.id}`, 'PUT', { archived: !folder.archived }),
};

export const pageUrl = (id: string) => `/workspace/${id}`;
export const todayUrl = '/workspace?view=today';
export const taskUrl = (pageId: string, blockId: string) => `${pageUrl(pageId)}#block-${blockId}`;
export const diagramUrl = (id: string) => `/diagrams/${id}`;
