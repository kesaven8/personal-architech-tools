const provider = 'https://api.microlink.io/';
const imageTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']);

async function limitedBytes(response, limit) {
  if (!response.body) throw new Error('Empty response');
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body.cancel();
    throw new Error('Response too large');
  }
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, length);
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel();
        throw new Error('Response too large');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

function plainText(value, length) {
  return typeof value === 'string' ? value.trim().slice(0, length) : '';
}

export async function loadSummary(address, fetcher = fetch, timeoutMs = 8000) {
  const endpoint = new URL(provider);
  endpoint.searchParams.set('url', address.href);
  const options = { redirect: 'error', signal: AbortSignal.timeout(timeoutMs) };
  const response = await fetcher(endpoint, options);
  if (response.status === 429) {
    await response.body?.cancel();
    return { rateLimited: true };
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('Metadata request failed');
  }
  const result = JSON.parse((await limitedBytes(response, 128 * 1024)).toString('utf8'));
  if (result.code === 'ERATE') return { rateLimited: true };
  if (result.status !== 'success' || !result.data) throw new Error('Metadata unavailable');
  const { data } = result;
  const summary = {
    title: plainText(data.title, 240),
    description: plainText(data.description, 1200),
    image: null,
  };
  if (typeof data.image?.url === 'string' && data.image.url) {
    try {
      endpoint.searchParams.set('embed', 'image.url');
      const image = await fetcher(endpoint, options);
      const type = image.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
      if (image.ok && imageTypes.has(type)) {
        const bytes = await limitedBytes(image, 1024 * 1024);
        if (bytes.length) summary.image = `data:${type};base64,${bytes.toString('base64')}`;
      } else {
        await image.body?.cancel();
      }
    } catch {
      // The page title and description remain available if the image fails.
    }
  }
  return summary;
}
