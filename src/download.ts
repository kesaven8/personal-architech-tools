export function blobDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export function downloadDiagram(blob: Blob, title: string, extension: 'png' | 'drawio') {
  downloadBlob(blob, title, extension, 'diagram');
}

export function downloadBlob(blob: Blob, title: string, extension: string, fallback = 'download') {
  const name = title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/[. ]+$/, '') || fallback;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = `${name}.${extension}`;
  link.href = url;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}
