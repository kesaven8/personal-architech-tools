import { useEffect, useState } from 'react';
import { Check, Clipboard, Download, Radio } from 'lucide-react';
import { formatApiBody } from './code-format';
import { downloadBlob } from './download';
import { ApiTabs, PayloadCode } from './api-client-editor';
import { responseLanguage, type ApiResponse } from './api-client-model';

const views = ['Pretty', 'Raw', 'Headers'] as const;
function displaySize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KiB` : `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

export function ResponsePanel({ response, pending, message, error }: {
  response?: ApiResponse; pending: boolean; message: string; error: boolean;
}) {
  const [view, setView] = useState<(typeof views)[number]>('Pretty');
  const [pretty, setPretty] = useState<{ source: ApiResponse; text: string | null }>();
  const [feedback, setFeedback] = useState('');
  const language = responseLanguage(response?.contentType ?? '');
  useEffect(() => {
    if (view !== 'Pretty' || !response?.text || !language || response.truncated) return;
    let active = true;
    const result = (text: string | null) => { if (active) setPretty({ source: response, text }); };
    void formatApiBody(response.text, language).then(result).catch(() => result(null));
    return () => { active = false; };
  }, [response, language, view]);
  useEffect(() => { setFeedback(''); }, [response, view]);

  function download() {
    if (!response) return;
    if (view === 'Headers') {
      downloadBlob(new Blob([response.headers.map(([key, value]) => `${key}: ${value}`).join('\n')]), 'response-headers', 'txt');
      return;
    }
    const bytes = Uint8Array.from(atob(response.data), character => character.charCodeAt(0));
    const mime = response.contentType.split(';')[0].trim().toLowerCase();
    const extension = language || (mime === 'application/pdf' ? 'pdf' : response.text === null ? 'bin' : 'txt');
    downloadBlob(new Blob([bytes], { type: 'application/octet-stream' }), response.truncated ? 'response-preview' : 'response', extension);
  }

  const formatted = pretty?.source === response ? pretty?.text : undefined;
  const body = view === 'Pretty' ? (formatted ?? response?.text) : response?.text;
  const copyValue = view === 'Headers' ? response?.headers.map(([key, value]) => `${key}: ${value}`).join('\n') : body;
  return <section className="api-panel api-response" aria-labelledby="api-response-heading" aria-busy={pending}>
    <div className="api-panel-heading">
      <h2 id="api-response-heading">Response</h2>
      {response && <div className="api-response-metrics" role="status">
        <span className="api-status" data-family={Math.floor(response.status / 100)}>{response.status} {response.statusText}</span>
        <span>{response.elapsedMs} ms</span><span>{response.truncated ? '≥ ' : ''}{displaySize(response.bytes)}</span>
      </div>}
    </div>
    {response ? <>
      <div className="api-response-toolbar">
        <ApiTabs id="api-response" values={views} value={view} onChange={setView} />
        <div className="api-response-actions">
          <button type="button" className="toolbar-button" disabled={!copyValue}
            onClick={async () => {
              if (!copyValue) return;
              try { await navigator.clipboard.writeText(copyValue); setFeedback('Copied.'); }
              catch { setFeedback('Clipboard unavailable.'); }
            }}>{feedback === 'Copied.' ? <Check size={15} /> : <Clipboard size={15} />} Copy</button>
          <button type="button" className="toolbar-button" disabled={view !== 'Headers' && !response.bytes}
            onClick={download}><Download size={15} /> {response.truncated && view !== 'Headers' ? 'Download preview' : 'Download'}</button>
        </div>
      </div>
      <div className="api-response-content" id="api-response-panel" role="tabpanel" aria-labelledby={`api-response-${view}`}>
        {feedback && <p className="api-hint" role="status">{feedback}</p>}
        {response.truncated && <p className="api-warning" role="status">Showing the first 5 MiB. The response is larger than the preview limit.</p>}
        {view === 'Headers' ? <dl className="api-response-headers">
          {response.headers.map(([key, value], index) => <div key={`${key}-${index}`}><dt>{key}</dt><dd>{value}</dd></div>)}
        </dl> : !response.bytes ? <p className="api-hint">The response body is empty.</p>
          : body === null ? <p className="api-hint">Binary response. Use Download to view the file.</p>
            : view === 'Raw' ? <pre className="api-raw" aria-label="Raw response" tabIndex={0}>{body}</pre>
              : <>
                {formatted === null && <p className="api-warning">Could not format this {language.toUpperCase()} response. Showing the original text.</p>}
                <PayloadCode text={body ?? ''} language={language} label="Response body" />
              </>}
      </div>
    </> : <div className="api-empty-response">
      <div className="api-empty-icon"><Radio size={22} /></div>
      <p role={error ? 'alert' : 'status'} className={error ? 'api-error' : undefined}>
        {pending ? 'Waiting for the API…' : message || 'Send a request to see the response here.'}
      </p>
    </div>}
  </section>;
}
