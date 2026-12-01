import { useCallback, useEffect, useRef, useState } from 'react';
import { Printer } from 'lucide-react';
import { DiagramCapture } from './export';
import { api, type Diagram } from './model';
import { Brand } from './navigation';
import { pages, pageUrl, type Block, type Page } from './workspace-model';

type Asset = { url: string } | { error: string };
type AssetBlock = Extract<Block, { type: 'mermaid' | 'diagram' }>;

function PrintImage({ block, onReady }: { block: AssetBlock; onReady: (id: string) => void }) {
  const [diagram, setDiagram] = useState<Diagram>();
  const [asset, setAsset] = useState<Asset>();
  const objectUrl = useRef('');
  const alive = useRef(false);
  const capturing = useRef(false);
  const title = block.type === 'mermaid' ? 'Mermaid diagram' : diagram?.title ?? 'Linked diagram';
  const finish = useCallback((result: Asset) => {
    if (!alive.current) return;
    setAsset(result);
    onReady(block.id);
  }, [block.id, onReady]);

  useEffect(() => {
    const controller = new AbortController();
    alive.current = true;
    async function prepare() {
      try {
        if (block.type === 'diagram') {
          const result = await api<Diagram>(`/${block.diagramId}`, 'GET', undefined, controller.signal);
          if (controller.signal.aborted) return;
          setDiagram(result);
          if (!result.nodes.length) finish({ error: 'This diagram is empty.' });
        } else {
          if (!block.text.trim()) { finish({ error: 'No Mermaid source was entered.' }); return; }
          const { renderMermaid } = await import('./mermaid-render');
          if (controller.signal.aborted) return;
          const url = await renderMermaid(block.text);
          if (!controller.signal.aborted) finish({ url });
        }
      } catch (error) {
        if (!controller.signal.aborted) finish({ error: error instanceof Error ? error.message : String(error) });
      }
    }
    void prepare();
    return () => {
      alive.current = false;
      controller.abort();
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    };
  }, [block, finish]);

  const capture = useCallback((result: Blob | Error) => {
    if (!alive.current || capturing.current) return;
    capturing.current = true;
    if (result instanceof Error) { finish({ error: result.message }); return; }
    objectUrl.current = URL.createObjectURL(result);
    const image = new Image();
    image.src = objectUrl.current;
    void image.decode().then(() => finish({ url: image.src }))
      .catch(() => finish({ error: 'The captured diagram could not be displayed.' }));
  }, [finish]);

  return <figure className="print-figure">
    <figcaption>{title}</figcaption>
    {!asset && diagram && diagram.nodes.length > 0 &&
      <DiagramCapture content={diagram} backgroundColor={diagram.backgroundColor ?? '#ffffff'} fitPrint onResult={capture} />}
    {!asset ? <p className="print-loading" role="status">Preparing diagram…</p> : 'url' in asset
      ? <img src={asset.url} alt={title} />
      : <p className="print-placeholder">Preview unavailable. {asset.error}</p>}
  </figure>;
}

function PrintBlock({ block, onReady }: { block: Block; onReady: (id: string) => void }) {
  switch (block.type) {
    case 'paragraph': return block.text && <p className="print-paragraph">{block.text}</p>;
    case 'heading': return block.level === 2 ? <h2>{block.text}</h2> : <h3>{block.text}</h3>;
    case 'code': return <pre aria-label={block.language ? `${block.language} code` : 'Code'}><code>{block.text}</code></pre>;
    case 'table': return <table><thead><tr>{block.headers.map((cell, index) => <th scope="col" key={index}>{cell}</th>)}</tr></thead>
      <tbody>{block.rows.map((row, index) => <tr key={index}>{row.map((cell, column) => <td key={column}>{cell}</td>)}</tr>)}</tbody></table>;
    case 'task': return <p className="print-task">
      <span className="print-checkbox" role="checkbox" aria-checked={block.completed} aria-label="Task completion" tabIndex={-1}>
        {block.completed ? '✓' : ''}
      </span>
      {block.text}{block.dueDate && <small>Due <time dateTime={block.dueDate}>{block.dueDate}</time></small>}
    </p>;
    case 'diagram':
    case 'mermaid': return <PrintImage block={block} onReady={onReady} />;
  }
}

export function WorkspacePrint({ id }: { id: string }) {
  const [page, setPage] = useState<Page>();
  const [error, setError] = useState('');
  const [resolved, setResolved] = useState<Set<string>>(() => new Set());
  const [fontsReady, setFontsReady] = useState(false);
  const onReady = useCallback((blockId: string) => setResolved(previous => new Set(previous).add(blockId)), []);

  useEffect(() => {
    const controller = new AbortController();
    pages.get(id, controller.signal).then(saved => {
      if (controller.signal.aborted) return;
      setPage(saved);
      document.title = `${saved.title} · Architecture review`;
    }).catch((problem: Error) => { if (!controller.signal.aborted) setError(problem.message); });
    return () => controller.abort();
  }, [id]);

  useEffect(() => {
    if (!page) return;
    let cancelled = false;
    void document.fonts.ready.then(() => { if (!cancelled) setFontsReady(true); });
    return () => { cancelled = true; };
  }, [page]);

  const ready = Boolean(page && fontsReady && page.blocks.every(block =>
    (block.type !== 'diagram' && block.type !== 'mermaid') || resolved.has(block.id)));

  return <div className="system-notebook-shell print-shell">
    <header className="topbar print-toolbar">
      <a className="toolbar-button" href={pageUrl(id)}>Back to page</a><Brand section="Architecture review" />
      <button className="primary" disabled={!ready} onClick={() => window.print()}><Printer size={16} /> Print / Save as PDF</button>
    </header>
    <main className="print-review">
      {error ? <p role="alert">{error}</p> : !page ? <p role="status">Loading review…</p> : <article>
        <h1>{page.title}</h1>
        {page.blocks.map(block => <PrintBlock key={block.id} block={block} onReady={onReady} />)}
      </article>}
    </main>
  </div>;
}
