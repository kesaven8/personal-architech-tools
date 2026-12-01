import { useEffect, useState } from 'react';
import { maxMermaidText } from '../shared/workspace.mjs';
import type { Block } from './workspace-model';

type MermaidBlock = Extract<Block, { type: 'mermaid' }>;
type Preview = { source: string; url: string } | { source: string; error: string };

export const sequenceExample = 'sequenceDiagram\n    participant Client\n    participant API\n    Client->>API: Request order\n    API-->>Client: Return order';
export const erExample = 'erDiagram\n    CUSTOMER ||--o{ ORDER : places\n    CUSTOMER {\n        int id PK\n    }\n    ORDER {\n        int id PK\n        int customer_id FK\n    }';

export function MermaidEditor({ block, onEdit }: { block: MermaidBlock; onEdit: (block: MermaidBlock) => void }) {
  const [preview, setPreview] = useState<Preview>();
  const source = block.text;
  useEffect(() => {
    if (!source.trim()) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const { renderMermaid } = await import('./mermaid-render');
        if (cancelled) return;
        const url = await renderMermaid(source);
        if (!cancelled) setPreview({ source, url });
      } catch (error) {
        if (!cancelled) setPreview({ source, error: error instanceof Error ? error.message : String(error) });
      }
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [source]);

  return <div className="mermaid-editor">
    <textarea data-block-input aria-label="Mermaid source" className="mermaid-source" rows={6}
      placeholder="sequenceDiagram" value={source} maxLength={maxMermaidText}
      onChange={event => onEdit({ ...block, text: event.currentTarget.value })} />
    {!source.trim() ? <div className="block-tools">
      <button className="secondary" onClick={() => onEdit({ ...block, text: sequenceExample })}>Sequence example</button>
      <button className="secondary" onClick={() => onEdit({ ...block, text: erExample })}>Entity-relationship example</button>
    </div> : preview?.source !== source ? <p className="panel-hint" role="status">Rendering Mermaid preview…</p>
      : 'url' in preview ? <img className="mermaid-preview" src={preview.url} alt="Mermaid diagram" />
        : <p className="mermaid-error form-error" role="alert">{preview.error}</p>}
  </div>;
}
