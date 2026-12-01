import { awsIconSource } from './diagram';
import { blobDataUrl, downloadDiagram } from './download';
import { tintedIcon } from './icon-tint';
import { isBoundary, parentFirst, textSizes, type Boundary, type Component, type Connector, type Content, type Side } from './model';
import { parseNoteLabel } from './note-label';

const boundaryColors: Record<Boundary, [fill: string, stroke: string, text: string, opacity: number]> = {
  boundary: ['#e3f2f0', '#81a6ab', '#386067', 31],
  region: ['#dcefe2', '#3da683', '#287758', 24],
  vpc: ['#e9e0fa', '#967adc', '#584487', 20],
  az: ['#e2f3fa', '#4d94ba', '#306889', 20],
  subnet: ['#e9f2de', '#73a658', '#426941', 27],
};
const nativeShapes: Partial<Record<Component['kind'], string>> = {
  circle: 'ellipse;perimeter=ellipsePerimeter;',
  rectangle: 'rounded=0;',
  trapezium: 'shape=trapezoid;perimeter=trapezoidPerimeter;fixedSize=0;size=0.2;',
  database: 'shape=cylinder3;boundedLbl=1;',
  note: 'shape=note;',
  'flow-start': 'shape=rectangle;rounded=1;absoluteArcSize=0;arcSize=50;',
  'flow-end': 'shape=rectangle;rounded=1;absoluteArcSize=0;arcSize=50;',
  'flow-step': 'shape=rectangle;rounded=0;',
  'flow-decision': 'shape=rhombus;perimeter=rhombusPerimeter;boundedLbl=1;',
  'flow-subprocess': 'shape=process;rounded=0;',
};
const anchor: Record<Side, [number, number]> = {
  top: [0.5, 0], right: [1, 0.5], bottom: [0.5, 1], left: [0, 0.5],
};

function xml(value: string | number) {
  return String(value)
    .replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
    .replaceAll('\t', '&#9;').replaceAll('\n', '&#10;').replaceAll('\r', '&#13;');
}

function labelStyle(content: Content, item: Component | Connector, fallback: string) {
  const font = content.style === 'handwritten' ? 'Comic Sans MS' : 'Helvetica';
  return 'html=0;whiteSpace=wrap;fontFamily=' + font + ';fontSize=' + textSizes[item.size] +
    ';fontColor=' + (item.textColor ?? content.textColor ?? fallback) + ';';
}

async function embeddedIcon(source: string, tint?: string) {
  let uri: string;
  if (tint) {
    uri = await tintedIcon(source, tint);
  } else {
    const response = await fetch(source);
    if (!response.ok) throw new Error('An AWS icon could not be loaded for draw.io export.');
    uri = await blobDataUrl(await response.blob());
  }
  // draw.io restores the base64 marker when reading the semicolon-delimited style.
  return uri.replace(';base64,', ',');
}

function nodeStyle(content: Content, item: Component, hasChildren: boolean, hasIcon: boolean, iconSize: number) {
  const container = hasChildren || isBoundary(item.kind) ? 'container=1;collapsible=0;recursiveResize=0;' : '';
  if (isBoundary(item.kind)) {
    const [fill, stroke, text, opacity] = boundaryColors[item.kind];
    return labelStyle(content, item, text) + container +
      'rounded=1;arcSize=8;strokeWidth=1.5;dashed=1;verticalAlign=top;align=left;spacingTop=3;' +
      'spacingLeft=' + (hasIcon ? 32 : 9) + ';fillColor=' + (item.fillColor ?? fill) +
      ';fillOpacity=' + (item.fillColor ? 25 : opacity) + ';strokeColor=' + stroke + ';';
  }
  const fill = item.fillColor ?? (item.kind === 'note' ? '#ffffe8' : '#ffffff');
  const stroke = item.kind === 'aws' ? '#b4c6cb' : item.kind === 'note' ? '#d0b975' :
    item.kind === 'person' || item.kind === 'external' ? '#9caaca' : '#8eb6b2';
  const layout = hasChildren
    ? 'verticalAlign=top;align=left;spacingTop=8;spacingLeft=' + (hasIcon ? 46 : 10) + ';'
    : 'align=center;verticalAlign=middle;spacingTop=' + (hasIcon ? iconSize + 4 : 0) + ';';
  return labelStyle(content, item, '#203b45') + container + (nativeShapes[item.kind] ?? 'rounded=1;arcSize=10;') +
    layout + 'spacingRight=6;strokeWidth=1.5;fillColor=' + fill + ';strokeColor=' + stroke + ';';
}

function iconCell(id: string, item: Component, image: string, size: number, hasChildren: boolean) {
  const boundary = isBoundary(item.kind);
  const x = boundary || hasChildren ? 10 : (item.width - size) / 2;
  const y = boundary ? 5 : hasChildren ? 8 : Math.max(3, (item.height - size - textSizes[item.size] - 10) / 2);
  const style = 'shape=image;imageAspect=1;movable=0;resizable=0;editable=0;part=1;image=' + image + ';';
  return '<mxCell id="icon-' + id + '" parent="' + id + '" vertex="1" connectable="0" style="' + xml(style) +
    '"><mxGeometry x="' + x + '" y="' + y + '" width="' + size + '" height="' + size + '" as="geometry"/></mxCell>';
}

function terminalStyle(side: Side | undefined, prefix: 'exit' | 'entry') {
  if (!side) return '';
  const [x, y] = anchor[side];
  return prefix + 'X=' + x + ';' + prefix + 'Y=' + y + ';' + prefix + 'Perimeter=1;';
}

export async function exportDrawio(content: Content) {
  const nodeIds = new Map(content.nodes.map((node, index) => [node.id, 'node-' + index]));
  const parents = new Set(content.nodes.map(node => node.parentId));
  const images = new Map<string, Promise<string>>();
  const nodes = await Promise.all(parentFirst(content.nodes).map(async item => {
    const id = nodeIds.get(item.id)!;
    const parent = item.parentId ? nodeIds.get(item.parentId)! : '1';
    const hasChildren = parents.has(item.id);
    const source = awsIconSource(item);
    const iconSize = isBoundary(item.kind) ? 18 : hasChildren ? 28 : Math.min(45, Math.max(16, item.height - textSizes[item.size] - 12));
    let style = nodeStyle(content, item, hasChildren, Boolean(source), iconSize);
    let label = item.label;
    if (item.kind === 'note') {
      const parts = parseNoteLabel(label);
      if (parts.some(part => part.kind !== 'text')) {
        const html = parts.map(({ kind, text }) => {
          const escaped = xml(text);
          if (kind === 'text') return escaped;
          const block = kind === 'block' ? 'display:block;min-height:1em;' : '';
          return `<code style="font-family:monospace;${block}">${escaped}</code>`;
        }).join('');
        label = `<div style="white-space:pre-wrap;overflow-wrap:anywhere">${html}</div>`;
        style = style.replace('html=0;', 'html=1;');
      }
    }
    const { x, y } = item.position;
    const shape = '<mxCell id="' + id + '" parent="' + parent + '" vertex="1" value="' + xml(label) +
      '" style="' + style + '"><mxGeometry x="' + x + '" y="' + y + '" width="' + item.width + '" height="' +
      item.height + '" as="geometry"/></mxCell>';
    if (!source) return shape;

    const key = source + ' ' + (item.iconTint ?? '');
    let image = images.get(key);
    if (!image) {
      image = embeddedIcon(source, item.iconTint);
      images.set(key, image);
    }
    return shape + iconCell(id, item, await image, iconSize, hasChildren);
  }));
  const edges = content.edges.map((edge, index) => {
    const style = labelStyle(content, edge, '#203b45') +
      'edgeStyle=orthogonalEdgeStyle;rounded=1;endArrow=block;endFill=1;strokeColor=#53697c;strokeWidth=1.7;' +
      (edge.dashed ? 'dashed=1;dashPattern=6 5;' : '') +
      terminalStyle(edge.sourceHandle, 'exit') + terminalStyle(edge.targetHandle, 'entry');
    return '<mxCell id="edge-' + index + '" parent="1" edge="1" source="' + nodeIds.get(edge.source) +
      '" target="' + nodeIds.get(edge.target) + '" value="' + xml(edge.label) + '" style="' + style +
      '"><mxGeometry relative="1" as="geometry"/></mxCell>';
  });
  const background = content.backgroundColor ? ' background="' + content.backgroundColor + '"' : '';
  const file = '<?xml version="1.0" encoding="UTF-8"?>\n<mxfile compressed="false"><diagram id="architecture" name="' +
    xml(content.title) + '"><mxGraphModel page="0"' + background + '><root><mxCell id="0"/><mxCell id="1" parent="0"/>' +
    nodes.join('') + edges.join('') + '</root></mxGraphModel></diagram></mxfile>';
  downloadDiagram(new Blob([file], { type: 'application/vnd.jgraph.mxfile' }), content.title, 'drawio');
}
