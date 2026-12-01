import { useEffect, useRef, useState } from 'react';
import { ApiError, api, type Content, type Diagram, type DiagramSummary } from './model';

type SaveState = { phase: 'saved' | 'saving' | 'failed'; message?: string; code?: number };
type Session<T, D> = { document: D; content: T; saved: T; token: number };

export function useDocumentSession<T, D extends T & { id: string; revision: number }>(
  save: (document: D, content: T) => Promise<D>,
  onSaved: (document: D) => void,
) {
  const active = useRef<Session<T, D> | null>(null);
  const sequence = useRef(0);
  const pending = useRef<Promise<boolean> | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const [session, setSession] = useState<Session<T, D> | null>(null);
  const [status, setStatus] = useState<SaveState>({ phase: 'saved' });

  function load(document: D | null) {
    window.clearTimeout(timer.current);
    active.current = document ? { document, content: document, saved: document, token: ++sequence.current } : null;
    setSession(active.current);
    setStatus({ phase: 'saved' });
  }

  async function flush(): Promise<boolean> {
    window.clearTimeout(timer.current);
    if (pending.current) return (await pending.current) && flush();
    const item = active.current;
    if (!item || item.content === item.saved) return true;
    const sent = item.content;
    setStatus({ phase: 'saving' });
    const operation = save(item.document, sent).then(document => {
      onSaved(document);
      if (active.current?.token === item.token) {
        active.current = { ...active.current, document, saved: sent };
        setSession(active.current);
        setStatus({ phase: active.current.content === sent ? 'saved' : 'saving' });
      }
      return true;
    }).catch((error: Error) => {
      if (active.current?.token === item.token) {
        setStatus({ phase: 'failed', message: error.message, code: error instanceof ApiError ? error.status : undefined });
      }
      return false;
    }).finally(() => { pending.current = null; });
    pending.current = operation;
    if (!(await operation)) return false;
    return active.current?.token !== item.token || active.current.content === active.current.saved ? true : flush();
  }

  function edit(content: T) {
    if (!active.current || active.current.content === content) return;
    active.current = { ...active.current, content };
    setSession(active.current);
    setStatus({ phase: 'saving' });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 550);
  }

  useEffect(() => {
    function protectEdits(event: BeforeUnloadEvent) {
      if (active.current && active.current.content !== active.current.saved) {
        event.preventDefault();
        event.returnValue = '';
      }
    }
    window.addEventListener('beforeunload', protectEdits);
    return () => {
      window.removeEventListener('beforeunload', protectEdits);
      window.clearTimeout(timer.current);
    };
  }, []);

  return { session, status, load, edit, flush, current: () => active.current };
}

export function useDiagramSession(onSaved: (document: DiagramSummary) => void) {
  return useDocumentSession<Content, Diagram>((document, content) =>
    api(`/${document.id}`, 'PUT', { ...content, revision: document.revision }), onSaved);
}
