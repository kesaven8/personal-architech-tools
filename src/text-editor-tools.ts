export function removeTrailingCommas(source: string) {
  let insideString = false;
  let escaped = false;
  let previous = '';
  let start = 0;
  const parts: string[] = [];

  for (let index = 0; index < source.length; index++) {
    const character = source[index];
    if (insideString) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') {
        insideString = false;
        previous = character;
      }
      continue;
    }
    if (character === '"') insideString = true;
    if (character === ',' && previous && !'[{:,'.includes(previous)) {
      let next = index + 1;
      while (/[ \t\n\r]/.test(source[next] ?? '')) next++;
      if (source[next] === ']' || source[next] === '}') {
        parts.push(source.slice(start, index));
        start = index + 1;
      }
    }
    if (!/[ \t\n\r]/.test(character)) previous = character;
  }
  parts.push(source.slice(start));
  const cleaned = parts.join('');
  JSON.parse(cleaned);
  return { cleaned, count: parts.length - 1 };
}

type DiffLine = { number: number; text: string };
type DiffRow = { original?: DiffLine; revised?: DiffLine; equal: boolean };

export function compareText(originalText: string, revisedText: string) {
  const original = originalText ? originalText.split('\n') : [];
  const revised = revisedText ? revisedText.split('\n') : [];
  const rows: DiffRow[] = [];
  const line = (lines: string[], index: number) => ({ number: index + 1, text: lines[index] });
  let added = 0;
  let removed = 0;
  let left = 0;
  let right = 0;
  let leftEnd = original.length;
  let rightEnd = revised.length;

  function equal() {
    rows.push({ original: line(original, left++), revised: line(revised, right++), equal: true });
  }

  function changed(nextLeft: number, nextRight: number) {
    while (left < nextLeft || right < nextRight) {
      const oldLine = left < nextLeft ? line(original, left++) : undefined;
      const newLine = right < nextRight ? line(revised, right++) : undefined;
      if (oldLine) removed++;
      if (newLine) added++;
      rows.push({ original: oldLine, revised: newLine, equal: false });
    }
  }

  while (left < leftEnd && right < rightEnd && original[left] === revised[right]) equal();
  while (leftEnd > left && rightEnd > right && original[leftEnd - 1] === revised[rightEnd - 1]) {
    leftEnd--;
    rightEnd--;
  }

  const height = leftEnd - left;
  const width = rightEnd - right;
  // Bound the work for large unrelated blocks. The full changed block is still shown.
  const coarse = width * height > 2_000_000;
  if (height && width && !coarse) {
    const stride = width + 1;
    const lengths = new Uint32Array((height + 1) * stride);
    const leftStart = left;
    const rightStart = right;
    for (let i = height - 1; i >= 0; i--) {
      for (let j = width - 1; j >= 0; j--) {
        const offset = i * stride + j;
        lengths[offset] = original[leftStart + i] === revised[rightStart + j]
          ? lengths[offset + stride + 1] + 1
          : Math.max(lengths[offset + stride], lengths[offset + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < height && j < width) {
      if (original[leftStart + i] === revised[rightStart + j]) {
        changed(leftStart + i++, rightStart + j++);
        equal();
      } else {
        const offset = i * stride + j;
        if (lengths[offset + stride] >= lengths[offset + 1]) i++;
        else j++;
      }
    }
  }
  changed(leftEnd, rightEnd);
  while (left < original.length) equal();

  return { rows, added, removed, coarse };
}
