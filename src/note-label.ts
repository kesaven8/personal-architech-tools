type NotePart = { kind: 'text' | 'inline' | 'block'; text: string };

export function parseNoteLabel(label: string): NotePart[] {
  const parts: NotePart[] = [];
  const snippets = /(?:^|\r?\n)```[ \t]*\r?\n([\s\S]*?)^```[ \t]*(?=\r?$)|(?<!`)`([^`\r\n]+)`(?!`)/gm;
  let offset = 0;

  for (const match of label.matchAll(snippets)) {
    const [source, block, inline] = match;
    if (match.index > offset) parts.push({ kind: 'text', text: label.slice(offset, match.index) });
    offset = match.index + source.length;
    if (block === undefined) {
      parts.push({ kind: 'inline', text: inline });
    } else {
      parts.push({ kind: 'block', text: block.replace(/\r?\n$/, '') });
      // The block itself supplies the line breaks immediately around its fences.
      offset += label.slice(offset).match(/^\r?\n/)?.[0].length ?? 0;
    }
  }

  if (offset < label.length) parts.push({ kind: 'text', text: label.slice(offset) });
  return parts;
}
