export const bookmarkColors = {
  violet: 'Violet', blue: 'Blue', teal: 'Teal', green: 'Green',
  amber: 'Amber', coral: 'Coral', pink: 'Pink', slate: 'Slate',
};

export function webAddress(value) {
  if (typeof value !== 'string' || value.trim().length > 2048) return null;
  const address = value.trim();
  if (!/^https?:\/\//i.test(address) || /[\s\u0000-\u001f\u007f\\]/u.test(address)) return null;
  try {
    const url = new URL(address);
    return url.username || url.password || url.href.length > 2048 ? null : url;
  } catch {
    return null;
  }
}

export function summaryAddress(value) {
  const url = webAddress(value);
  if (!url || url.port) return null;
  const hostname = url.hostname.replace(/\.$/, '');
  if (!/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/.test(hostname)) return null;
  if (/(?:^|\.)(?:local|localhost|internal|lan|home|corp|onion|test|invalid|example|alt|arpa)$/.test(hostname)) return null;
  url.hash = '';
  return url;
}
