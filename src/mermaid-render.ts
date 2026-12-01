import mermaid from 'mermaid';
import { maxMermaidText } from '../shared/workspace.mjs';

mermaid.initialize({
  startOnLoad: false,
  securityLevel: 'strict',
  htmlLabels: false,
  suppressErrorRendering: true,
  maxTextSize: maxMermaidText,
});

export async function renderMermaid(source: string) {
  // Keep Mermaid's site configuration authoritative for pasted diagrams.
  if (/^\s*---[^\S\r\n]*(?:\r?\n|$)/.test(source) || /%%\s*\{/.test(source)) {
    throw new Error('Remove Mermaid frontmatter or configuration directives to preview this diagram.');
  }
  await document.fonts.ready;
  const { svg } = await mermaid.render(`mermaid-${crypto.randomUUID()}`, source);
  const markup = document.createElement('template');
  markup.innerHTML = svg;
  const diagram = markup.content.querySelector('svg');
  if (!diagram) throw new Error('Mermaid did not produce a diagram.');
  // Normalize the generated SVG as XML and keep link labels without their targets.
  for (const link of diagram.querySelectorAll('a')) link.replaceWith(...link.childNodes);
  const standalone = new XMLSerializer().serializeToString(diagram);
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(standalone)}`;
  const image = new Image();
  image.src = url;
  await image.decode();
  return url;
}
