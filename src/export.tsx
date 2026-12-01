import { useCallback, useEffect, useId, useMemo, useRef } from 'react';
import { ConnectionMode, ReactFlow, ReactFlowProvider, useNodesInitialized } from '@xyflow/react';
import { toBlob } from 'html-to-image';
import { DiagramTextColorContext, edgeTypes, makeEdges, makeNodes, nodeTypes, PreviewContext } from './diagram';
import { blobDataUrl, downloadDiagram } from './download';
import { tintedIcon } from './icon-tint';
import { absolutePosition, type Content } from './model';

type Props = { content: Content; backgroundColor?: string; onDone: (error?: Error) => void };
type CaptureProps = Omit<Props, 'onDone'> & { onResult: (result: Blob | Error) => void; fitPrint?: boolean };

async function inlineImage(image: HTMLImageElement) {
  const { iconSource, iconTint } = image.dataset;
  if (iconSource && iconTint) {
    image.src = await tintedIcon(iconSource, iconTint);
  } else if (!image.src.startsWith('data:')) {
    const response = await fetch(image.src);
    if (!response.ok) throw new Error('An icon could not be loaded for PNG export.');
    image.src = await blobDataUrl(await response.blob());
  }
  await image.decode();
}

function ExportRender({ content, backgroundColor, onResult, fitPrint }: CaptureProps) {
  const id = useId();
  const stage = useRef<HTMLDivElement>(null);
  const initialized = useNodesInitialized({ includeHiddenNodes: true });
  const exportPhase = useRef('Preparing the canvas');
  const nodes = useMemo(() => makeNodes(content.nodes), [content.nodes]);
  const edges = useMemo(() => makeEdges(content.edges), [content.edges]);
  const byId = new Map(content.nodes.map(item => [item.id, item]));
  const positions = content.nodes.map(node => absolutePosition(node, byId));
  const x = Math.min(...positions.map(position => position.x));
  const y = Math.min(...positions.map(position => position.y));
  const width = Math.max(...positions.map((position, index) => position.x + content.nodes[index].width)) - x;
  const height = Math.max(...positions.map((position, index) => position.y + content.nodes[index].height)) - y;
  const offset = { x: 128 - x, y: 128 - y, zoom: 1 };

  useEffect(() => {
    const timeout = window.setTimeout(() => onResult(new Error(`PNG export timed out. ${exportPhase.current} took too long.`)), 30000);
    return () => window.clearTimeout(timeout);
  }, [onResult]);

  useEffect(() => {
    if (!initialized) return;
    let cancelled = false;
    async function capture() {
      const viewport = stage.current?.querySelector<HTMLElement>('.react-flow__viewport');
      if (!viewport) throw new Error('The export canvas could not start.');
      exportPhase.current = 'Loading fonts and icons';
      await document.fonts.ready;
      await Promise.all(Array.from(viewport.querySelectorAll('img'), inlineImage));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (cancelled) return;

      const origin = viewport.getBoundingClientRect();
      const boxes = Array.from(viewport.querySelectorAll('[data-export-part], .react-flow__edge-path'), part => part.getBoundingClientRect());
      const padding = 28;
      const left = Math.floor(Math.min(...boxes.map(box => box.left)) - origin.left) - padding;
      const top = Math.floor(Math.min(...boxes.map(box => box.top)) - origin.top) - padding;
      const outputWidth = Math.ceil(Math.max(...boxes.map(box => box.right)) - origin.left) - left + padding;
      const outputHeight = Math.ceil(Math.max(...boxes.map(box => box.bottom)) - origin.top) - top + padding;
      if (!fitPrint && (outputWidth > 8192 || outputHeight > 8192 || outputWidth * outputHeight > 16_000_000)) {
        throw new Error('This diagram is too large to export at 2×. Move distant components closer together and try again.');
      }
      exportPhase.current = 'Rendering the image';
      const scale = fitPrint ? Math.min(1, 1800 / Math.max(outputWidth, outputHeight)) : 1;
      const blob = await toBlob(viewport, {
        width: outputWidth, height: outputHeight, pixelRatio: fitPrint ? scale : 2, skipAutoScale: true,
        backgroundColor,
        style: { transform: `translate(${-left}px, ${-top}px)`, overflow: 'visible' },
      });
      if (!blob) throw new Error('The browser could not create a PNG.');
      if (cancelled) return;
      onResult(blob);
    }
    void capture().catch((error: Error) => { if (!cancelled) onResult(error); });
    return () => { cancelled = true; };
  }, [content, initialized, onResult, backgroundColor, fitPrint]);

  return <div className="export-stage" ref={stage} aria-hidden="true" data-text-style={content.style} style={{ width: Math.min(width + 256, 8500), height: Math.min(height + 256, 8500) }}>
    <ReactFlow id={`export-${id}`} nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
      defaultViewport={offset} maxZoom={2} connectionMode={ConnectionMode.Loose} nodesDraggable={false}
      nodesConnectable={false} elementsSelectable={false} proOptions={{ hideAttribution: true }} />
  </div>;
}

export function DiagramCapture(props: CaptureProps) {
  return <DiagramTextColorContext.Provider value={props.content.textColor}>
    <PreviewContext.Provider value><ReactFlowProvider><ExportRender {...props} /></ReactFlowProvider></PreviewContext.Provider>
  </DiagramTextColorContext.Provider>;
}

export function PngExport({ content, backgroundColor, onDone }: Props) {
  const download = useCallback((result: Blob | Error) => {
    if (result instanceof Error) { onDone(result); return; }
    downloadDiagram(result, content.title, 'png');
    onDone();
  }, [content.title, onDone]);
  return <DiagramCapture content={content} backgroundColor={backgroundColor} onResult={download} />;
}
