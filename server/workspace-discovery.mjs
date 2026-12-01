function searchableText(block) {
  if (block.type === 'table') return [block.headers, ...block.rows].flat().join(' ');
  return 'text' in block ? block.text : '';
}

function excerpt(text, offset, length) {
  const start = Math.max(0, offset - 40);
  const end = Math.min(text.length, offset + Math.min(length, 120) + 60);
  return `${start ? '…' : ''}${text.slice(start, end).replace(/\s+/g, ' ')}${end < text.length ? '…' : ''}`;
}

export function searchPage(page, folder, query) {
  const titleMatch = page.title.toLowerCase().includes(query);
  for (const block of page.blocks) {
    const text = searchableText(block);
    const offset = text.toLowerCase().indexOf(query);
    if (offset >= 0) return { pageId: page.id, title: page.title, blockId: block.id,
      excerpt: excerpt(text, offset, query.length), titleMatch, updatedAt: page.updatedAt };
  }
  if (titleMatch || folder?.title.toLowerCase().includes(query)) {
    return { pageId: page.id, title: page.title, blockId: null,
      excerpt: titleMatch ? '' : folder.title, titleMatch, updatedAt: page.updatedAt };
  }
}
