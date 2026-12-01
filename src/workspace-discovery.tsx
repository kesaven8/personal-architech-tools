import { useEffect, useState } from 'react';
import { api } from './model';
import type { LinkHandler } from './navigation';
import { pages, pageUrl, taskUrl, type DiagramBacklink } from './workspace-model';

export function UnreadablePages({ count }: { count: number }) {
  return count > 0 && <p className="panel-hint" role="status">{count} {count === 1 ? 'page file is' : 'page files are'} unreadable.</p>;
}

export function PageSearch({ query, archived, onNavigate, onFolder }: {
  query: string; archived: boolean; onNavigate: LinkHandler; onFolder: (id: string) => void;
}) {
  const [result, setResult] = useState<Awaited<ReturnType<typeof pages.search>>>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      pages.search(query, archived, controller.signal).then(data => {
        if (!controller.signal.aborted) setResult(data);
      }).catch((problem: Error) => { if (!controller.signal.aborted) setError(problem.message); });
    }, 225);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query, archived, attempt]);

  if (error) return <div className="sidebar-error" role="alert"><p>{error}</p>
    <button className="toolbar-button" onClick={() => { setError(''); setAttempt(value => value + 1); }}>Retry search</button></div>;
  if (!result) return <p className="panel-hint" role="status">Searching pages…</p>;
  return <>
    <UnreadablePages count={result.unreadable} />
    {result.results.length || result.folders.length ? <nav className="page-list" aria-label="Search results">
      {result.results.map(match => <div className="page-row" key={match.pageId}>
        <a className="discovery-link" href={match.blockId ? taskUrl(match.pageId, match.blockId) : pageUrl(match.pageId)} onClick={onNavigate}>
          <strong>{match.title}</strong>{match.excerpt && <small>{match.excerpt}</small>}
        </a>
      </div>)}
      {result.folders.map(folder => <div className="page-row" key={folder.id}>
        <button className="toolbar-button" onClick={() => onFolder(folder.id)}>Open folder {folder.title}</button>
      </div>)}
    </nav> : <p className="panel-hint" role="status">No matching pages.</p>}
    {result.hasMore && <p className="panel-hint" role="status">Showing the first 50 matches. Narrow your search to see more.</p>}
  </>;
}

export function DiagramBacklinks({ id, onNavigate }: { id: string; onNavigate: LinkHandler }) {
  const [data, setData] = useState<{ references: DiagramBacklink[]; unreadable: number }>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    api<NonNullable<typeof data>>(`/${id}/backlinks`, 'GET', undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch((problem: Error) => { if (!controller.signal.aborted) setError(problem.message); });
    return () => controller.abort();
  }, [id]);
  if (error) return <p className="panel-hint" role="alert">{error}</p>;
  if (!data) return <p className="panel-hint" role="status">Loading references…</p>;
  const seen = new Set<string>();
  return <>
    <UnreadablePages count={data.unreadable} />
    {data.references.length ? <ul className="backlinks-list">{data.references.map(reference => {
      if (seen.has(reference.pageId)) return null;
      seen.add(reference.pageId);
      return <li key={reference.pageId}><a href={taskUrl(reference.pageId, reference.blockId)} onClick={onNavigate}>
        {reference.title}{reference.archived && <small>Archived</small>}
      </a></li>;
    })}</ul> : <p className="panel-hint">This diagram is unused in saved pages.</p>}
  </>;
}
