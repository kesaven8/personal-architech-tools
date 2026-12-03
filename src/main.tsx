import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@xyflow/react/dist/style.css';
import './styles.css';
import './workspace.css';
import { Dashboard } from './dashboard';
import { appName } from './navigation';
import { AppearanceProvider } from './appearance';

const DiagramApp = lazy(() => import('./diagram-app').then(module => ({ default: module.DiagramApp })));
const Workspace = lazy(() => import('./workspace').then(module => ({ default: module.Workspace })));
const WorkspacePrint = lazy(() => import('./workspace-print').then(module => ({ default: module.WorkspacePrint })));
const Bookmarks = lazy(() => import('./bookmarks').then(module => ({ default: module.Bookmarks })));
const ApiClient = lazy(() => import('./api-client').then(module => ({ default: module.ApiClient })));
const TextEditor = lazy(() => import('./text-editor').then(module => ({ default: module.TextEditor })));
const [, area, id] = window.location.pathname.split('/');
const printPage = id && new URLSearchParams(window.location.search).get('view') === 'print';

createRoot(document.getElementById('root')!).render(
  <AppearanceProvider>
    <Suspense fallback={<p className="section-empty" role="status">Loading {appName}…</p>}>
      {area === 'diagrams' ? <DiagramApp initialId={id} />
        : area === 'workspace' ? (printPage ? <WorkspacePrint id={id} /> : <Workspace initialId={id} />)
          : area === 'bookmarks' ? <Bookmarks />
            : area === 'api-client' ? <ApiClient />
              : area === 'text-editor' ? <TextEditor /> : <Dashboard />}
    </Suspense>
  </AppearanceProvider>,
);
