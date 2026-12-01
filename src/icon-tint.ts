const tints = new Map<string, Promise<string>>();

async function renderTint(source: string, tint: string) {
  const image = new Image();
  image.src = source;
  await image.decode();

  const canvas = document.createElement('canvas');
  const scale = 128 / Math.max(image.naturalWidth, image.naturalHeight);
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The browser could not tint the icon.');

  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const channels = [1, 3, 5].map(offset => {
    const channel = Number.parseInt(tint.slice(offset, offset + 2), 16);
    // Keep a tonal range on both sides of even a black or white tint.
    return Math.min(239, Math.max(16, channel));
  });
  for (let index = 0; index < pixels.data.length; index += 4) {
    const light = (0.2126 * pixels.data[index] + 0.7152 * pixels.data[index + 1] + 0.0722 * pixels.data[index + 2]) / 255;
    // Map shadows toward black and highlights toward white, leaving alpha intact.
    for (let channel = 0; channel < 3; channel++) {
      const middle = channels[channel];
      pixels.data[index + channel] = light <= 0.5
        ? middle * light * 2
        : middle + (255 - middle) * (light * 2 - 1);
    }
  }
  context.putImageData(pixels, 0, 0);
  return canvas.toDataURL();
}

export function tintedIcon(source: string, tint: string) {
  const key = `${source} ${tint.toLowerCase()}`;
  const cached = tints.get(key);
  if (cached) return cached;

  const pending = renderTint(source, tint).catch(error => {
    if (tints.get(key) === pending) tints.delete(key);
    throw error;
  });
  if (tints.size >= 128) {
    const oldest = tints.keys().next().value;
    if (oldest !== undefined) tints.delete(oldest);
  }
  tints.set(key, pending);
  return pending;
}
