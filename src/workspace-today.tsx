import { useEffect, useState } from 'react';
import { request } from './model';
import type { LinkHandler } from './navigation';
import { taskUrl } from './workspace-model';

type TodayResult = {
  date: string;
  tasks: { blockId: string; text: string; dueDate: string; pageId: string; pageTitle: string }[];
  unreadable: number;
};

const deadlineFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });

export function WorkspaceToday({ onNavigate }: { onNavigate: LinkHandler }) {
  const [result, setResult] = useState<TodayResult>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active: AbortController | undefined;
    function refresh() {
      active?.abort();
      const controller = new AbortController();
      active = controller;
      request<TodayResult>('/api/tasks/today', 'GET', undefined, controller.signal).then(data => {
        if (controller.signal.aborted) return;
        setResult(data);
        setError('');
      }).catch((problem: Error) => { if (!controller.signal.aborted) setError(problem.message); });
    }
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      active?.abort();
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, [attempt]);

  return <section aria-labelledby="today-heading">
    <div className="page-heading"><h1 id="today-heading">Today</h1></div>
    {error ? <div className="inline-error" role="alert"><span>{error}</span>
      <button type="button" className="secondary" onClick={() => setAttempt(value => value + 1)}>Retry tasks</button></div>
      : !result ? <p className="section-empty" role="status">Loading tasks…</p> : <>
        {result.unreadable > 0 && <p className="section-empty" role="status">
          {result.unreadable} {result.unreadable === 1 ? 'page file could' : 'page files could'} not be read.
        </p>}
        {result.tasks.length ? <ul className="today-tasks">
          {result.tasks.map(task => <li key={`${task.pageId}/${task.blockId}`}>
            <a className="today-task" href={taskUrl(task.pageId, task.blockId)} onClick={onNavigate}>
              <span className="today-task-description"><strong>{task.text}</strong><span>{task.pageTitle}</span></span>
              <time className={task.dueDate < result.date ? 'today-task-overdue' : undefined} dateTime={task.dueDate}>
                {task.dueDate < result.date ? `Overdue · ${deadlineFormat.format(new Date(task.dueDate))}` : 'Due today'}
              </time>
            </a>
          </li>)}
        </ul> : <p className="section-empty" role="status">No due or overdue tasks.</p>}
      </>}
  </section>;
}
