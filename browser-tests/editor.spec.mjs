import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const node = (id, kind, label, x, y, width, height, extra = {}) => ({
  id, kind, label, position: { x, y }, width, height, size: 'medium', ...extra,
});

async function dragPointer(page, x, y, targetX, targetY) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(targetX, targetY, { steps: 12 });
  await page.mouse.up();
}

async function getDownload(page, background) {
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const download = Promise.race([
    page.waitForEvent('download', { timeout: 35000 }),
    page.getByRole('alert').filter({ hasText: 'PNG export timed out' }).waitFor({ timeout: 35000 }).then(async () => {
      throw new Error(await page.getByRole('alert').innerText());
    }),
  ]);
  await page.getByRole('button', { name: background, exact: true }).click();
  return readFile(await (await download).path());
}

test('adds and renames a connected code flow step in one undo operation', async ({ page, request }) => {
  const created = await request.post('/api/diagrams', { data: {
    title: 'Quick-add code flow', style: 'clean', edges: [], nodes: [
      node('frame', 'boundary', 'Order validation', 32, 32, 416, 368),
      node('start', 'flow-start', 'Order received', 96, 64, 160, 64, { parentId: 'frame' }),
      node('obstacle', 'rectangle', 'Existing component', 96, 160, 160, 64, { parentId: 'frame' }),
    ],
  } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  await page.goto(`/diagrams/${id}`);
  const canvas = page.getByRole('main', { name: 'Diagram canvas' });
  await canvas.getByText('Order received', { exact: true }).click();
  const add = canvas.getByRole('button', { name: 'Add next step' });
  const choices = canvas.getByRole('group', { name: 'Next step shape' });
  await add.click();
  await expect(choices.getByRole('button')).toHaveText(['Step', 'Decision', 'Subprocess', 'End']);
  await choices.getByRole('button', { name: 'Step', exact: true }).press('Escape');
  await expect(choices).toHaveCount(0);
  await expect(add).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(choices.getByRole('button', { name: 'Step', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  const label = canvas.getByRole('textbox', { name: 'Label' });
  await expect(label).toBeFocused();
  await label.fill('Order valid?');
  await label.press('Enter');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  const saved = await (await request.get(`/api/diagrams/${id}`)).json();
  const decision = saved.nodes.at(-1);
  expect(decision).toMatchObject({ kind: 'flow-decision', label: 'Order valid?', parentId: 'frame', position: { x: 96, y: 224 } });
  expect(saved.edges).toMatchObject([{ source: 'start', target: decision.id, sourceHandle: 'bottom', targetHandle: 'top' }]);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(canvas.locator('.component-flow-decision, .react-flow__edge')).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(canvas.getByText('Order valid?', { exact: true })).toBeVisible();
  await expect(canvas.locator('.react-flow__edge')).toHaveCount(1);
  await canvas.getByText('Order valid?', { exact: true }).click();
  await add.click();
  await choices.getByRole('button', { name: 'End', exact: true }).click();
  await expect(label).toBeFocused();
  await label.press('Escape');
  await expect(canvas.locator('.component-flow-end')).toBeVisible();
});

test('saves, previews, and exports a code flow with a linked subprocess', async ({ page, request }) => {
  const create = async (title, nodes = [], edges = []) => {
    const response = await request.post('/api/diagrams', { data: { title, style: 'clean', nodes, edges } });
    expect(response.status()).toBe(201);
    return response.json();
  };
  const details = await create('Payment authorization');
  const replacement = await create('Payment recovery');
  const edge = (id, source, target, sourceHandle, targetHandle, label = '', dashed = false) =>
    ({ id, source, target, sourceHandle, targetHandle, label, dashed, size: 'small' });
  const diagram = await create('Order checkout', [
    node('start', 'flow-start', 'Order received', 0, 144, 152, 64, { fillColor: '#e8f5f3' }),
    node('validate', 'flow-step', 'Validate order', 208, 144, 152, 64),
    node('valid', 'flow-decision', 'Order valid?', 416, 120, 176, 112, { fillColor: '#fff5db' }),
    node('pay', 'flow-subprocess', 'Authorize payment', 696, 144, 192, 64, { fillColor: '#eaf2fb' }),
    node('reject', 'flow-end', 'Return 400', 428, 304, 152, 64, { fillColor: '#fcefee' }),
    node('retry', 'flow-step', 'Wait and retry', 712, 304, 160, 64),
    node('done', 'flow-end', 'Order confirmed', 712, -16, 160, 64, { fillColor: '#e8f5f3' }),
  ], [
    edge('receive', 'start', 'validate', 'right', 'left'),
    edge('check', 'validate', 'valid', 'right', 'left'),
    edge('yes', 'valid', 'pay', 'right', 'left', 'Yes'),
    edge('no', 'valid', 'reject', 'bottom', 'top', 'No'),
    edge('approved', 'pay', 'done', 'top', 'bottom', 'Approved'),
    edge('transient', 'pay', 'retry', 'bottom', 'top', 'Transient error'),
    edge('retry-payment', 'retry', 'pay', 'right', 'right', 'Retry', true),
  ]);
  await page.goto(`/diagrams/${diagram.id}`);
  const canvas = page.getByRole('main', { name: 'Diagram canvas' });
  const subprocess = canvas.getByText('Authorize payment', { exact: true });
  const picker = page.getByRole('combobox', { name: 'Linked diagram' });
  await subprocess.click();
  await expect(picker.locator(`option[value="${diagram.id}"]`)).toHaveCount(0);
  await picker.selectOption(details.id);
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.reload();
  const link = canvas.getByRole('link', { name: /Open linked diagram/ });
  await expect(link).toHaveAttribute('href', `/diagrams/${details.id}`);
  await expect(canvas.getByText('Transient error', { exact: true })).toBeVisible();
  const [popup] = await Promise.all([page.waitForEvent('popup'), link.click()]);
  await expect(popup).toHaveURL(`/diagrams/${details.id}`);
  await popup.close();
  await expect(page).toHaveURL(`/diagrams/${diagram.id}`);

  const notes = await request.post('/api/pages', { data: { title: 'Checkout notes', blocks: [
    { id: randomUUID(), type: 'diagram', diagramId: diagram.id },
  ] } });
  expect(notes.status()).toBe(201);
  const preview = await page.context().newPage();
  await preview.goto(`/workspace/${(await notes.json()).id}`);
  await expect(preview.locator('.diagram-preview .component-flow-decision')).toContainText('Order valid?');
  await expect(preview.locator('.diagram-preview .component-flow-subprocess')).toContainText('Authorize payment');
  await expect(preview.getByRole('link', { name: /Open linked diagram/ })).toHaveCount(0);
  await preview.close();

  const png = await getDownload(page, 'White');
  expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Draw.io (.drawio)' }).click()]);
  const xml = await readFile(await download.path(), 'utf8');
  expect(xml).toMatch(/vertex="1" value="Order valid\?"[^>]+shape=rhombus;/);
  expect(xml).toMatch(/vertex="1" value="Authorize payment"[^>]+shape=process;/);
  expect(xml).toMatch(/edge="1"[^>]+value="Retry"/);

  const renamed = await request.put(`/api/diagrams/${details.id}`, { data: { ...details, title: 'Authorize card payment' } });
  expect(renamed.ok()).toBeTruthy();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(link).toHaveAccessibleName(/Authorize card payment/);
  await page.getByRole('button', { name: 'Diagrams', exact: true }).click();
  const [duplicated] = await Promise.all([
    page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/api/diagrams')),
    page.getByRole('button', { name: 'Duplicate diagram' }).click(),
  ]);
  const copy = await duplicated.json();
  await expect(page).toHaveURL(`/diagrams/${copy.id}`);
  expect(copy.nodes.find(item => item.id === 'pay').linkedDiagramId).toBe(details.id);
  expect((await request.delete(`/api/diagrams/${details.id}`, { data: { revision: (await renamed.json()).revision } })).ok()).toBeTruthy();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(canvas.getByRole('img', { name: 'Linked diagram unavailable' })).toBeVisible();
  await subprocess.click();
  await expect(picker).toHaveValue(details.id);
  await picker.selectOption(replacement.id);
  await expect(link).toHaveAttribute('href', `/diagrams/${replacement.id}`);
  await page.getByRole('button', { name: 'Clear link' }).click();
  await expect(picker).toHaveValue('');
  await expect(link).toHaveCount(0);
});

test('downloads an editable draw.io file with nested shapes and embedded AWS icons', async ({ page, request }, testInfo) => {
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  const title = 'Systems: AWS & <Partners>';
  const label = 'Lambda & <worker> "東"\nSecond line';
  const created = await request.post('/api/diagrams', { data: {
    title, style: 'clean', backgroundColor: '#d9eaff', textColor: '#243857',
    nodes: [
      node('lambda', 'aws', label, 36, 42, 148, 100, { parentId: 'subnet', iconId: 'service-aws-lambda', iconTint: '#268450' }),
      node('0', 'vpc', 'Production VPC', -20, 20, 480, 310),
      node('subnet', 'subnet', 'Private subnet', 24, 35, 420, 245, { parentId: '0', fillColor: '#b9e4db' }),
      node('partner', 'trapezium', 'Partner', 520, 90, 120, 82),
    ],
    edges: [
      { id: '0', source: 'lambda', target: 'partner', sourceHandle: 'right', targetHandle: 'left', label: 'HTTPS & TLS', size: 'small', dashed: true },
    ],
  } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  await page.goto(`/diagrams/${id}`);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Draw.io (.drawio)' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('Systems- AWS & -Partners-.drawio');
  await download.saveAs(testInfo.outputPath('architecture.drawio'));
  const file = await readFile(await download.path(), 'utf8');
  const diagram = await page.evaluate(async file => {
    const xml = new DOMParser().parseFromString(file, 'application/xml');
    const attributes = element => Object.fromEntries(Array.from(element?.attributes ?? [], attr => [attr.name, attr.value]));
    const cells = Array.from(xml.querySelectorAll('root > mxCell'));
    const icons = await Promise.all(cells.filter(cell => cell.id.startsWith('icon-')).map(async cell => {
      const uri = cell.getAttribute('style').match(/(?:^|;)image=([^;]+)/)[1];
      const image = new Image();
      image.src = uri.replace(',', ';base64,');
      await image.decode();
      return { parent: cell.getAttribute('parent'), mime: uri.split(',')[0], width: image.naturalWidth };
    }));
    return {
      format: xml.documentElement.nodeName, page: attributes(xml.querySelector('diagram')),
      settings: attributes(xml.querySelector('mxGraphModel')),
      cells: Object.fromEntries(cells.map(cell => [cell.id, { ...attributes(cell), geometry: attributes(cell.firstElementChild) }])),
      count: cells.length, icons,
    };
  }, file);
  expect(diagram.format).toBe('mxfile');
  expect(diagram.page.name).toBe(title);
  expect(diagram.settings.background).toBe('#d9eaff');
  expect(diagram.count).toBe(10);
  expect(Object.keys(diagram.cells)).toHaveLength(diagram.count);
  expect(diagram.cells['node-0']).toMatchObject({
    value: label, parent: 'node-2', vertex: '1', geometry: { x: '36', y: '42', width: '148', height: '100' },
  });
  expect(diagram.cells['node-2']).toMatchObject({ parent: 'node-1', geometry: { x: '24', y: '35' } });
  expect(diagram.cells['node-2'].style).toContain('fillColor=#b9e4db;');
  expect(diagram.cells['node-3'].style).toContain('shape=trapezoid;');
  expect(diagram.cells['edge-0']).toMatchObject({
    source: 'node-0', target: 'node-3', edge: '1', value: 'HTTPS & TLS', geometry: { relative: '1' },
  });
  const edgeStyle = diagram.cells['edge-0'].style;
  for (const setting of ['dashed=1', 'exitX=1', 'exitY=0.5', 'entryX=0', 'entryY=0.5', 'fontColor=#243857']) {
    expect(edgeStyle.split(';')).toContain(setting);
  }
  expect(diagram.icons).toEqual([
    { parent: 'node-1', mime: 'data:image/svg+xml', width: expect.any(Number) },
    { parent: 'node-2', mime: 'data:image/svg+xml', width: expect.any(Number) },
    { parent: 'node-0', mime: 'data:image/png', width: expect.any(Number) },
  ]);
});

test('applies diagram colors and preserves them in saved views and exports', async ({ page, request }) => {
  test.setTimeout(90_000);
  const title = 'Diagram colors';
  const created = await request.post('/api/diagrams', { data: {
    title, style: 'clean',
    nodes: [
      node('vpc', 'vpc', 'VPC', 0, 0, 675, 350),
      node('subnet', 'subnet', 'Subnet', 42, 50, 585, 255, { parentId: 'vpc', fillColor: '#a5d2ea' }),
      node('lambda', 'aws', 'Lambda', 78, 85, 128, 96, { parentId: 'subnet', iconId: 'service-aws-lambda' }),
      node('gateway', 'trapezium', 'Gateway', 380, 85, 125, 96, { parentId: 'subnet' }),
    ],
    edges: [{ id: 'link', source: 'lambda', target: 'gateway', sourceHandle: 'right', targetHandle: 'left', label: 'HTTPS', size: 'medium', dashed: false }],
  } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  await page.goto(`/diagrams/${id}`);
  const canvas = page.getByRole('main', { name: 'Diagram canvas' });
  const picker = name => page.getByRole('group', { name, exact: true });
  const setColor = async (name, hex) => {
    await picker(name).getByRole('textbox', { name, exact: true }).fill(hex);
    await picker(name).getByRole('button', { name: 'Apply' }).click();
  };
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  const redo = page.getByRole('button', { name: 'Redo', exact: true });

  const background = picker('Canvas background');
  const backgroundHex = background.getByRole('textbox', { name: 'Canvas background', exact: true });
  await backgroundHex.fill('bad color');
  await expect(backgroundHex).toHaveAttribute('aria-invalid', 'true');
  await expect(background.getByRole('button', { name: 'Apply' })).toBeDisabled();
  await background.getByLabel('Pick canvas background').fill('#d7e9fa');
  await expect(canvas).toHaveCSS('background-color', 'rgb(245, 249, 249)');
  await background.getByRole('button', { name: 'Apply' }).click();
  await expect(canvas).toHaveCSS('background-color', 'rgb(215, 233, 250)');
  await undo.click();
  await expect(canvas).toHaveCSS('background-color', 'rgb(245, 249, 249)');
  await redo.click();
  await expect(canvas).toHaveCSS('background-color', 'rgb(215, 233, 250)');
  await setColor('Default text color', '#252a7a');

  const vpc = canvas.getByRole('group', { name: 'VPC', exact: true });
  await vpc.locator('.boundary-heading span').click();
  await setColor('Fill color', '#1548b0');
  await expect.poll(() => vpc.locator('.boundary').evaluate(element => element.style.backgroundColor)).toContain('25%');
  const subnet = canvas.getByRole('group', { name: 'Subnet', exact: true });
  await expect.poll(() => subnet.locator('.boundary').evaluate(element => element.style.backgroundColor)).toContain('25%');
  await setColor('Icon tint', '#21734e');
  await expect(vpc.locator('img')).toHaveAttribute('src', /^data:image\/png/);
  const gateway = canvas.getByRole('group', { name: 'Gateway', exact: true });
  await gateway.locator('.node-label').click();
  await setColor('Fill color', '#f19c46');
  await expect.poll(() => gateway.locator('.trapezium-outline').evaluate(element => getComputedStyle(element, '::before').backgroundColor))
    .toBe('rgb(241, 156, 70)');
  await setColor('Text color', '#812050');
  await expect(gateway.locator('.node-label')).toHaveCSS('color', 'rgb(129, 32, 80)');
  await picker('Text color').getByRole('button', { name: 'Reset' }).click();
  await expect(gateway.locator('.node-label')).toHaveCSS('color', 'rgb(37, 42, 122)');
  await undo.click();
  await expect(gateway.locator('.node-label')).toHaveCSS('color', 'rgb(129, 32, 80)');

  const lambda = canvas.getByRole('group', { name: 'Lambda', exact: true });
  await lambda.locator('.node-label').click();
  await setColor('Fill color', '#d0efaa');
  await setColor('Icon tint', '#c629ab');
  const icon = lambda.locator('img');
  await expect(icon).toHaveAttribute('src', /^data:image\/png/);
  await picker('Icon tint').getByRole('button', { name: 'Reset' }).click();
  await expect(icon).toHaveAttribute('src', '/generated/aws/service-aws-lambda.svg');
  await undo.click();
  await expect(icon).toHaveAttribute('src', /^data:image\/png/);
  await expect(lambda.locator('.node-label')).toHaveCSS('color', 'rgb(37, 42, 122)');
  const edge = canvas.locator('.react-flow__edge[data-id="link"]');
  await edge.press('F2');
  await canvas.getByRole('textbox', { name: 'Connection label' }).press('Escape');
  await setColor('Text color', '#303030');
  await expect(canvas.locator('.edge-label')).toHaveCSS('color', 'rgb(48, 48, 48)');

  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  const saved = await (await request.get(`/api/diagrams/${id}`)).json();
  expect(saved).toMatchObject({ backgroundColor: '#d7e9fa', textColor: '#252a7a', edges: [{ textColor: '#303030' }] });
  await page.getByRole('combobox', { name: 'Appearance' }).selectOption('dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(canvas).toHaveCSS('background-color', 'rgb(215, 233, 250)');
  await expect(icon).toHaveAttribute('src', /^data:image\/png/);
  await expect(gateway.locator('.node-label')).toHaveCSS('color', 'rgb(129, 32, 80)');
  await page.getByRole('button', { name: 'Diagrams', exact: true }).click();
  await page.getByRole('button', { name: 'Duplicate diagram' }).click();
  await expect(page.getByRole('button', { name: `${title} copy`, exact: true })).toBeVisible();
  const copyId = new URL(page.url()).pathname.split('/').at(-1);
  const copy = await (await request.get(`/api/diagrams/${copyId}`)).json();
  expect(copy).toMatchObject({ backgroundColor: saved.backgroundColor, textColor: saved.textColor, nodes: saved.nodes, edges: saved.edges });

  const pixels = source => page.evaluate(async src => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let shapeFill = 0;
    let cardFill = 0;
    let highlights = 0;
    let defaultText = 0;
    let overrideText = 0;
    const tintShades = new Set();
    for (let index = 0; index < data.length; index += 4) {
      if (data[index + 3] !== 255) continue;
      const r = data[index];
      const g = data[index + 1];
      const b = data[index + 2];
      if (r === 241 && g === 156 && b === 70) shapeFill++;
      if (r === 208 && g === 239 && b === 170) cardFill++;
      if (r === 255 && g === 255 && b === 255) highlights++;
      if (r === 37 && g === 42 && b === 122) defaultText++;
      if (r === 129 && g === 32 && b === 80) overrideText++;
      if (r > 140 && g < 100 && b > 105) tintShades.add(`${r},${g},${b}`);
    }
    return { corner: Array.from(data.slice(0, 4)), shapeFill, cardFill, highlights, defaultText, overrideText, tintShades: tintShades.size };
  }, source);

  for (const [mode, expected] of [
    ['Diagram background', [215, 233, 250, 255]],
    ['White', [255, 255, 255, 255]],
    ['Transparent', [0, 0, 0, 0]],
  ]) {
    const png = await getDownload(page, mode);
    const result = await pixels(`data:image/png;base64,${png.toString('base64')}`);
    expect(result.corner).toEqual(expected);
    expect(result.shapeFill).toBeGreaterThan(100);
    expect(result.cardFill).toBeGreaterThan(100);
    expect(result.defaultText).toBeGreaterThan(0);
    expect(result.overrideText).toBeGreaterThan(0);
    expect(result.tintShades).toBeGreaterThan(5);
  }

  const notes = await request.post('/api/pages', { data: {
    title: 'Colored architecture review',
    blocks: [{ id: randomUUID(), type: 'diagram', diagramId: copyId }],
  } });
  expect(notes.status()).toBe(201);
  const { id: pageId } = await notes.json();
  await page.goto(`/workspace/${pageId}`);
  const preview = page.locator('.embedded-canvas');
  await expect(preview).toHaveCSS('background-color', 'rgb(215, 233, 250)');
  await expect(preview.locator('.component-aws .node-label')).toHaveCSS('color', 'rgb(37, 42, 122)');
  await expect(preview.locator('.edge-label')).toHaveCSS('color', 'rgb(48, 48, 48)');
  const previewIcon = preview.locator('.node-aws-icon');
  await expect(previewIcon).toHaveAttribute('src', /^data:image\/png/);
  const artwork = await pixels(await previewIcon.getAttribute('src'));
  expect(artwork.highlights).toBeGreaterThan(100);
  expect(artwork.tintShades).toBeGreaterThan(5);
  await page.getByRole('button', { name: 'Organize page', exact: true }).click();
  await page.getByRole('button', { name: 'Print review' }).click();
  await expect(page.getByRole('button', { name: 'Print / Save as PDF' })).toBeEnabled({ timeout: 35_000 });
  await expect(page.locator('.print-review')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(page.getByRole('button', { name: 'Print / Save as PDF' })).toBeHidden();
  const printImage = page.getByRole('img', { name: `${title} copy` });
  await expect(printImage).toBeVisible();
  const print = await pixels(await printImage.getAttribute('src'));
  expect(print.corner).toEqual([215, 233, 250, 255]);
  expect(print.shapeFill).toBeGreaterThan(100);
  expect(print.cardFill).toBeGreaterThan(100);
  expect(print.defaultText).toBeGreaterThan(0);
  expect(print.overrideText).toBeGreaterThan(0);
  expect(print.tintShades).toBeGreaterThan(5);
});

test('adds, saves, and exports geometric shapes', async ({ page, request }) => {
  const created = await request.post('/api/diagrams', { data: {
    title: 'Geometry', style: 'clean', nodes: [], edges: [],
  } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  await page.goto(`/diagrams/${id}`);

  const palette = page.getByRole('complementary', { name: 'Shape palette' });
  const canvas = page.getByRole('main', { name: 'Diagram canvas' });
  await palette.getByRole('button', { name: 'Circle', exact: true }).click();
  await palette.getByRole('button', { name: 'Rectangle', exact: true })
    .dragTo(canvas, { targetPosition: { x: 90, y: 160 } });
  await palette.getByRole('searchbox', { name: 'Find a shape' }).fill('trapezoid');
  await palette.getByRole('button', { name: 'Trapezium', exact: true })
    .dragTo(canvas, { targetPosition: { x: 580, y: 160 } });
  await canvas.getByRole('group', { name: 'Trapezium', exact: true }).dblclick();
  const editor = canvas.getByRole('textbox', { name: 'Label', exact: true });
  await editor.fill('Input');
  await editor.press('Enter');

  await expect.poll(async () => {
    const { nodes } = await (await request.get(`/api/diagrams/${id}`)).json();
    return nodes.map(({ kind, label }) => [kind, label]);
  }).toEqual([['circle', 'Circle'], ['rectangle', 'Rectangle'], ['trapezium', 'Input']]);

  await page.reload();
  const circle = canvas.locator('.component-circle');
  await expect(circle).toHaveCSS('border-radius', '50%');
  const circleBox = await circle.boundingBox();
  expect(circleBox.width).toBeCloseTo(circleBox.height, 0);
  await expect(canvas.locator('.component-rectangle')).toHaveCSS('border-radius', '0px');
  const trapezium = canvas.getByRole('group', { name: 'Input', exact: true });
  await expect(trapezium.locator('.trapezium-outline')).toHaveCSS('clip-path', 'polygon(20% 0px, 80% 0px, 100% 100%, 0px 100%)');
  await expect(trapezium.locator('.react-flow__handle')).toHaveCount(4);

  const png = await getDownload(page, 'Transparent');
  expect(png.subarray(1, 4).toString()).toBe('PNG');
});

test('finds vendor-neutral architecture icons, saves them, and exports them', async ({ page, request }, testInfo) => {
  const title = `Integration icons ${testInfo.project.name}`;
  const response = await request.post('/api/diagrams', { data: { title, style: 'clean', nodes: [], edges: [] } });
  expect(response.status()).toBe(201);
  const { id } = await response.json();
  await page.goto(`/diagrams/${id}`);
  await expect(page.getByRole('button', { name: title })).toBeVisible();

  const search = page.getByRole('searchbox', { name: 'Find a shape' });
  const palette = page.getByRole('complementary', { name: 'Shape palette' });
  const canvas = page.getByRole('main', { name: 'Diagram canvas' });
  const examples = [
    ['rest', 'API', 'api'], ['message bus', 'Event bus', 'event-bus'],
    ['login', 'Authentication', 'authentication'], ['bearer', 'JWT', 'jwt'],
    ['api gateway', 'Gateway', 'gateway'], ['reverse-proxy', 'Reverse proxy', 'reverse-proxy'],
    ['queues', 'Queue', 'queue'], ['cron', 'Scheduler', 'scheduler'],
  ];
  for (const [index, [term, name]] of examples.entries()) {
    await search.fill(term);
    await palette.getByRole('button', { name, exact: true }).dragTo(canvas, {
      targetPosition: { x: 115 + (index % 4) * 200, y: 155 + Math.floor(index / 4) * 155 },
    });
  }
  await expect.poll(async () => {
    const { nodes } = await (await request.get(`/api/diagrams/${id}`)).json();
    return nodes.map(node => node.kind);
  }).toEqual(examples.map(([, , kind]) => kind));
  await page.reload();
  for (const [, name, kind] of examples) {
    await expect(canvas.getByRole('group', { name, exact: true }).locator(`.component-${kind} .node-symbol svg`)).toBeVisible();
  }
  const png = await getDownload(page, 'White');
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  expect(png.readUInt32BE(16)).toBeGreaterThan(1000);
});

test('edits a multiline note with the keyboard and records one history entry', async ({ page, request }) => {
  const created = await request.post('/api/diagrams', { data: {
    title: 'Inline note', style: 'handwritten',
    nodes: [node('note', 'note', 'Runbook', 0, 0, 230, 110)], edges: [],
  } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  await page.goto(`/diagrams/${id}`);
  const canvas = page.getByRole('main', { name: 'Diagram canvas' });
  const note = canvas.getByTestId('rf__node-note');
  const undo = canvas.getByRole('button', { name: 'Undo', exact: true });
  await expect(canvas.getByText('100%', { exact: true })).toBeVisible();
  await canvas.getByRole('button', { name: 'Zoom in' }).click();
  await expect(canvas.getByText('100%', { exact: true })).toHaveCount(0);
  await note.focus();
  await note.press('F2');
  const label = canvas.getByRole('textbox', { name: 'Label', exact: true });
  await expect(label).toBeFocused();
  await expect(label).toHaveCSS('font-family', /Excalifont/);
  expect(await label.evaluate(field => [field.selectionStart, field.selectionEnd])).toEqual([0, 7]);
  await expect(page.getByRole('complementary', { name: 'Properties' })
    .getByRole('textbox', { name: 'Label', exact: true })).toHaveCount(0);
  await label.press('x');
  await expect(label).toHaveValue('x');
  await label.press('Control+z');
  await expect(label).toHaveValue('Runbook');
  await label.fill('Discard this draft');
  await label.press('Escape');
  await expect(note).toBeFocused();
  await expect(note).toHaveAccessibleName('Runbook');
  await expect(undo).toBeDisabled();
  await note.press('F2');
  await label.press('Enter');
  await expect(undo).toBeDisabled();

  await note.press('F2');
  await label.pressSequentially('First line');
  await label.press('Shift+Enter');
  await expect(label).toHaveValue('First line\n');
  await label.pressSequentially('Second line');
  await label.press('Enter');
  await expect(note.locator('.node-label')).toHaveJSProperty('textContent', 'First line\nSecond line');
  await note.press('Control+z');
  await expect(note).toHaveAccessibleName('Runbook');
  await expect(undo).toBeDisabled();
  await canvas.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(note.locator('.node-label')).toHaveJSProperty('textContent', 'First line\nSecond line');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.reload();
  await expect(note.locator('.node-label')).toHaveJSProperty('textContent', 'First line\nSecond line');

  await canvas.getByRole('button', { name: 'Pan tool' }).click();
  const bounds = await note.boundingBox();
  await page.mouse.dblclick(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await expect(label).toHaveCount(0);
});

test('formats code in diagram notes and preserves it in previews and exports', async ({ page, request }) => {
  test.setTimeout(90_000);
  const literal = 'Keep `this label` as text';
  const longLine = 'longIdentifier'.repeat(7);
  const snippet = `  first(<b> & value)\n\n  ${longLine}`;
  const markup = ['Use `Status.CREATING` <b> & continue.', '```', snippet, '```', 'Literal `unmatched'].join('\n');
  const created = await request.post('/api/diagrams', { data: {
    title: 'Note snippets', style: 'handwritten',
    nodes: [node('code-note', 'note', 'Runbook', 0, 0, 300, 310),
      node('plain-note', 'note', 'An unmatched `backtick', 332, 0, 240, 96),
      node('service', 'service', literal, 332, 120, 240, 96)],
    edges: [],
  } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  await page.goto(`/diagrams/${id}`);
  const note = page.getByTestId('rf__node-code-note');
  const label = note.getByRole('textbox', { name: 'Label', exact: true });
  await note.press('F2');
  await expect(label).toHaveAccessibleDescription(/inline.*above and below a snippet/);
  await label.fill(markup);
  await label.press('Escape');
  await expect(note).toHaveAccessibleName('Runbook');
  await note.press('F2');
  await label.fill(markup);
  await label.press('Enter');

  const prose = note.locator('.node-label');
  const inline = prose.locator('code').first();
  const block = prose.locator('.note-code-block');
  await expect(prose).toHaveCSS('font-family', /Excalifont/);
  await expect(inline).toHaveText('Status.CREATING');
  await expect(inline).toHaveCSS('font-family', /monospace/);
  await expect(block).toHaveJSProperty('textContent', snippet);
  await expect(block).toHaveCSS('white-space', 'pre-wrap');
  expect(await block.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await expect(prose).toContainText('Literal `unmatched');
  await expect(prose.locator('b')).toHaveCount(0);
  await expect(page.getByTestId('rf__node-plain-note')).toHaveText('An unmatched `backtick');
  await expect(page.getByTestId('rf__node-service')).toHaveText(literal);
  await note.press('Control+z');
  await expect(note).toHaveAccessibleName('Runbook');
  await note.press('Control+Shift+z');
  await expect(inline).toHaveText('Status.CREATING');
  await page.locator('.react-flow__pane').click({ position: { x: 30, y: 100 } });
  await page.getByRole('button', { name: 'Clean' }).click();
  await expect(prose).toHaveCSS('font-family', /Inter Variable/);
  await expect(inline).toHaveCSS('font-family', /monospace/);
  await expect.poll(async () => {
    const saved = await (await request.get(`/api/diagrams/${id}`)).json();
    return [saved.style, saved.nodes[0].label];
  }).toEqual(['clean', markup]);
  await page.reload();
  await expect(block).toHaveJSProperty('textContent', snippet);

  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', { name: 'Draw.io (.drawio)' }).click(),
  ]);
  const file = await readFile(await download.path(), 'utf8');
  const exported = await page.evaluate(file => {
    const xml = new DOMParser().parseFromString(file, 'application/xml');
    const cell = xml.querySelector('[id="node-0"]');
    const html = new DOMParser().parseFromString(cell.getAttribute('value'), 'text/html');
    return {
      style: cell.getAttribute('style'),
      text: html.body.textContent,
      snippets: Array.from(html.querySelectorAll('code'), code => code.textContent),
      unexpectedElements: html.querySelectorAll('b').length,
      plainStyle: xml.querySelector('[id="node-1"]').getAttribute('style'),
    };
  }, file);
  expect(exported.style).toContain('html=1;');
  expect(exported.snippets).toEqual(['Status.CREATING', snippet]);
  expect(exported.text).toContain('<b> & continue.');
  expect(exported.unexpectedElements).toBe(0);
  expect(exported.plainStyle).toContain('html=0;');
  const png = await getDownload(page, 'White');
  expect(png.subarray(1, 4).toString()).toBe('PNG');

  const notes = await request.post('/api/pages', { data: {
    title: 'Note snippets preview', blocks: [{ id: randomUUID(), type: 'diagram', diagramId: id }],
  } });
  expect(notes.status()).toBe(201);
  const { id: pageId } = await notes.json();
  await page.goto(`/workspace/${pageId}`);
  await expect(page.locator('.embedded-canvas .note-code-block')).toHaveJSProperty('textContent', snippet);
});

test('drags an overlapping boundary by its title and border', async ({ page, request }) => {
  const created = await request.post('/api/diagrams', { data: {
    title: 'Overlapping boundaries', style: 'handwritten',
    nodes: [
      node('small', 'boundary', 'Small', 448, 320, 128, 96),
      node('large', 'boundary', 'Large', 0, 0, 640, 352),
      node('api', 'api', 'API', 48, 64, 160, 64, { parentId: 'large' }),
    ], edges: [],
  } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  await page.goto(`/diagrams/${id}`);

  const small = page.getByRole('group', { name: 'Small', exact: true });
  const title = small.locator('.boundary-heading span');
  await expect(title).toBeVisible();
  const titleBox = await title.boundingBox();
  const smallBox = await small.boundingBox();
  const zoom = smallBox.width / 128;
  const savedNodes = async () => (await (await request.get(`/api/diagrams/${id}`)).json()).nodes;

  const titleX = titleBox.x + titleBox.width / 2;
  const titleY = titleBox.y + titleBox.height / 2;
  await dragPointer(page, titleX, titleY, titleX, titleY - 96 * zoom);
  await expect.poll(async () => (await savedNodes()).find(item => item.id === 'small').parentId).toBe('large');

  const groupedBox = await small.boundingBox();
  const borderX = groupedBox.x + groupedBox.width / 3;
  const borderY = groupedBox.y + groupedBox.height - 4 * zoom;
  await dragPointer(page, borderX, borderY, borderX, borderY + 128 * zoom);
  await expect.poll(async () => (await savedNodes()).find(item => item.id === 'small').parentId).toBeUndefined();
  const saved = await savedNodes();
  expect(saved.find(item => item.id === 'small')).toMatchObject({ width: 128, height: 96 });
  expect(saved.find(item => item.id === 'large').position).toEqual({ x: 0, y: 0 });
  expect(saved.find(item => item.id === 'api')).toMatchObject({ parentId: 'large', position: { x: 48, y: 64 } });
});

test('creates a link between boundaries and restores it after reload', async ({ page, request }) => {
  const created = await request.post('/api/diagrams', { data: {
    title: 'Boundary links', style: 'clean',
    nodes: [
      node('source', 'boundary', 'Collaborator Service', 0, 0, 240, 160),
      node('target', 'vpc', 'Payments VPC', 384, 64, 240, 160),
    ], edges: [],
  } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  await page.goto(`/diagrams/${id}`);

  const source = page.getByRole('group', { name: 'Collaborator Service', exact: true });
  const target = page.getByRole('group', { name: 'Payments VPC', exact: true });
  await source.locator('.boundary-heading').click();
  const right = source.locator('[data-handleid="right"]');
  await expect(right).toHaveCSS('opacity', '1');
  const start = await right.boundingBox();
  const end = await target.locator('[data-handleid="left"]').boundingBox();
  await dragPointer(page, start.x + start.width / 2, start.y + start.height / 2,
    end.x + end.width / 2, end.y + end.height / 2);

  await expect.poll(async () => (await (await request.get(`/api/diagrams/${id}`)).json()).edges).toMatchObject([
    { source: 'source', target: 'target', sourceHandle: 'right', targetHandle: 'left' },
  ]);
  await page.reload();
  await expect(page.locator('.react-flow__edge-path')).toBeVisible();
});

test('resizes a component and moves it with its grouped child after reload', async ({ page, request }) => {
  const created = await request.post('/api/diagrams', { data: {
    title: 'Grouped components', style: 'clean',
    nodes: [
      node('service', 'service', 'Service', 0, 0, 160, 64),
      node('api', 'api', 'API', 368, 96, 160, 64),
    ], edges: [],
  } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  await page.goto(`/diagrams/${id}`);

  const service = page.getByRole('group', { name: 'Service', exact: true });
  const api = page.getByRole('group', { name: 'API', exact: true });
  await service.click();
  const serviceBox = await service.boundingBox();
  const zoom = serviceBox.width / 160;
  const resize = service.locator('.react-flow__resize-control.handle.bottom.right');
  await expect(resize).toBeVisible();
  const corner = await resize.boundingBox();
  const x = corner.x + corner.width / 2;
  const y = corner.y + corner.height / 2;
  await dragPointer(page, x, y, x + 152 * zoom, y + 128 * zoom);

  const savedNodes = async () => (await (await request.get(`/api/diagrams/${id}`)).json()).nodes;
  await expect.poll(async () => (await savedNodes()).find(item => item.id === 'service').width).toBeGreaterThan(280);
  expect((await savedNodes()).find(item => item.id === 'service').height).toBeGreaterThan(160);
  const childBox = await api.boundingBox();
  await dragPointer(page, childBox.x + childBox.width / 2, childBox.y + childBox.height / 2,
    serviceBox.x + 144 * zoom, serviceBox.y + 116 * zoom);
  await expect.poll(async () => (await savedNodes()).find(item => item.id === 'api').parentId).toBe('service');
  const childPosition = (await savedNodes()).find(item => item.id === 'api').position;

  await page.reload();
  const label = service.locator('.node-label');
  await label.hover();
  const labelBox = await label.boundingBox();
  const labelX = labelBox.x + labelBox.width / 2;
  const labelY = labelBox.y + labelBox.height / 2;
  const childBeforeMove = await api.boundingBox();
  await dragPointer(page, labelX, labelY, labelX + 64, labelY + 32);
  await expect.poll(async () => (await savedNodes()).find(item => item.id === 'service').position.x).toBeGreaterThan(0);
  expect((await savedNodes()).find(item => item.id === 'api')).toMatchObject({ parentId: 'service', position: childPosition });
  expect((await api.boundingBox()).x).toBeGreaterThan(childBeforeMove.x);
});

test('exports AWS diagrams and keeps the editor working with only local resources', async ({ page, request }, testInfo) => {
  const title = `Payments ${testInfo.project.name}`;
  const created = await request.post('/api/diagrams', { data: {
    title, style: 'handwritten',
    nodes: [
      node('customer', 'person', 'Customer application', -280, 90, 160, 64),
      node('vpc', 'vpc', 'Production VPC', 0, 0, 850, 330),
      node('subnet', 'subnet', 'Private subnet', 38, 36, 770, 235, { parentId: 'vpc' }),
      node('lambda', 'aws', 'Payments Lambda', 75, 88, 140, 104, { parentId: 'subnet', iconId: 'service-aws-lambda' }),
      node('rds', 'aws', 'Payments RDS database', 520, 88, 168, 104, { parentId: 'subnet', iconId: 'service-amazon-rds' }),
    ],
    edges: [{ id: 'connection', source: 'lambda', target: 'rds', sourceHandle: 'right', targetHandle: 'left', label: 'Long connector label with HTTPS and private DNS', size: 'large', dashed: true }],
  } });
  expect(created.status()).toBe(201);
  const diagram = await created.json();
  const remote = [];
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1' || url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
    remote.push(url.href);
    return route.abort();
  });
  await page.goto(`/diagrams/${diagram.id}`);
  await expect(page.getByRole('button', { name: title })).toBeVisible();
  await expect(page.locator('.react-flow__edge-path')).toBeAttached();
  await expect.poll(() => page.evaluate(() => document.fonts.check('17px Excalifont', 'Payments'))).toBe(true);
  await page.getByRole('button', { name: 'Zoom in' }).click({ clickCount: 4 });
  const png = await getDownload(page, 'Transparent');
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  const pixels = async bytes => page.evaluate(async base64 => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const data = ctx.getImageData(0, 0, image.width, image.height).data;
    let orange = 0;
    let dark = 0;
    for (let index = 0; index < data.length; index += 4) {
      if (data[index + 3] === 255 && data[index] > 215 && data[index + 1] > 75 && data[index + 1] < 176 && data[index + 2] < 100) orange++;
      if (data[index + 3] === 255 && data[index] < 110 && data[index + 1] < 136 && data[index + 2] < 150) dark++;
    }
    return { width: image.width, height: image.height, alpha: data[3], orange, dark };
  }, bytes.toString('base64'));
  const transparent = await pixels(png);
  expect(transparent.width).toBeGreaterThan(2200);
  expect(transparent.alpha).toBe(0);
  expect(transparent.orange).toBeGreaterThan(300);
  expect(transparent.dark).toBeGreaterThan(300);

  await page.getByRole('button', { name: 'Clean', exact: false }).click();
  const whitePng = await getDownload(page, 'White');
  const white = await pixels(whitePng);
  expect(white.alpha).toBe(255);
  expect(white.orange).toBeGreaterThan(300);
  await page.getByRole('button', { name: 'Fit diagram' }).click();
  const vpc = page.getByRole('group', { name: 'Production VPC', exact: true });
  const heading = vpc.locator('.boundary-heading span');
  await heading.hover();
  const titleBox = await heading.boundingBox();
  await page.mouse.move(titleBox.x + titleBox.width / 2, titleBox.y + titleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(titleBox.x + titleBox.width / 2 + 64, titleBox.y + titleBox.height / 2 + 36, { steps: 12 });
  await page.mouse.up();
  await expect.poll(async () => (await (await request.get(`/api/diagrams/${diagram.id}`)).json()).nodes.find(node => node.id === 'vpc').position.x).toBeGreaterThan(0);
  const saved = await (await request.get(`/api/diagrams/${diagram.id}`)).json();
  expect(saved.nodes.find(node => node.id === 'lambda').parentId).toBe('subnet');
  expect(saved.nodes.find(node => node.id === 'lambda').position).toEqual({ x: 75, y: 88 });
  await page.getByRole('button', { name: 'AWS', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Find an AWS icon' }).fill('SQS');
  await page.getByRole('button', { name: 'SQS', exact: true }).click();
  const canvas = page.getByRole('main', { name: 'Diagram canvas' });
  await canvas.getByRole('group', { name: 'SQS', exact: true }).dblclick();
  const label = canvas.getByRole('textbox', { name: 'Label', exact: true });
  await label.fill('Orders queue');
  await label.press('Tab');
  await expect.poll(async () => (await (await request.get(`/api/diagrams/${diagram.id}`)).json()).nodes.some(node => node.label === 'Orders queue')).toBe(true);
  await vpc.locator('.boundary-heading span').dblclick();
  const boundaryTitle = canvas.getByRole('textbox', { name: 'Boundary title' });
  await boundaryTitle.fill('Payments VPC');
  await page.getByRole('heading', { name: 'Properties' }).click();
  await page.getByLabel('Text size').selectOption('large');
  const renamedVpc = canvas.getByRole('group', { name: 'Payments VPC', exact: true });
  await expect(renamedVpc).toBeVisible();
  await expect.poll(async () => (await (await request.get(`/api/diagrams/${diagram.id}`)).json()).nodes
    .find(node => node.id === 'vpc')).toMatchObject({ label: 'Payments VPC', size: 'large' });
  const resize = await renamedVpc.locator('.react-flow__resize-control.handle.bottom.right').boundingBox();
  await page.mouse.move(resize.x + resize.width / 2, resize.y + resize.height / 2);
  await page.mouse.down();
  await page.mouse.move(resize.x + resize.width / 2 + 32, resize.y + resize.height / 2 + 32, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await (await request.get(`/api/diagrams/${diagram.id}`)).json()).nodes
    .find(node => node.id === 'vpc').width).toBeGreaterThan(850);
  expect(remote).toEqual([]);
  await page.getByRole('button', { name: 'Fit diagram' }).click();
  await page.screenshot({ path: testInfo.outputPath('workspace.png'), animations: 'disabled' });
  await writeFile(testInfo.outputPath('white-export.png'), whitePng);
});

test('creates, edits, retries a failed save, and manages diagrams', async ({ page, request }, testInfo) => {
  await page.goto('/diagrams');
  await page.getByRole('button', { name: 'Diagrams', exact: true }).click();
  await page.locator('.library-menu').getByRole('button', { name: 'New diagram' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill(`Workspace ${testInfo.project.name}`);
  await page.getByRole('button', { name: 'Create diagram' }).click();
  const canvas = page.getByRole('main', { name: 'Diagram canvas' });
  const palette = page.getByRole('complementary', { name: 'Shape palette' });
  await expect(canvas).toBeVisible();
  await palette.getByRole('button', { name: 'Service', exact: true }).dragTo(canvas, { targetPosition: { x: 140, y: 160 } });
  await palette.getByRole('button', { name: 'Database', exact: true }).dragTo(canvas, { targetPosition: { x: 550, y: 250 } });
  await expect(canvas.locator('.react-flow__node')).toHaveCount(2);
  const service = canvas.getByRole('group', { name: 'Service', exact: true });
  const database = canvas.getByRole('group', { name: 'Database', exact: true });
  await service.hover();
  const right = await service.locator('[data-handleid="right"]').boundingBox();
  const left = await database.locator('[data-handleid="left"]').boundingBox();
  await page.mouse.move(right.x + right.width / 2, right.y + right.height / 2);
  await page.mouse.down();
  await page.mouse.move(left.x + left.width / 2, left.y + left.height / 2, { steps: 16 });
  await page.mouse.up();
  const line = canvas.locator('.react-flow__edge-path');
  await expect(line).toBeVisible();
  const midpoint = await line.evaluate(path => {
    const point = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM());
    return { x: point.x, y: point.y };
  });
  await page.mouse.dblclick(midpoint.x, midpoint.y);
  const connectionLabel = canvas.getByRole('textbox', { name: 'Connection label' });
  await expect(connectionLabel).toHaveValue('');
  await connectionLabel.fill('SQL');
  await connectionLabel.press('Enter');
  await canvas.getByText('SQL', { exact: true }).dblclick();
  await connectionLabel.fill('');
  await connectionLabel.press('Enter');
  await expect(canvas.locator('.edge-label')).toHaveCount(0);
  const edge = canvas.getByRole('group', { name: 'Connector', exact: true });
  await edge.focus();
  await edge.press('F2');
  await connectionLabel.fill('PostgreSQL');
  await connectionLabel.press('Enter');
  await page.getByLabel('Line style').selectOption('dashed');
  await expect(canvas.getByText('PostgreSQL')).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(canvas.locator('.react-flow__edge-path')).toHaveCSS('stroke-dasharray', '6px, 5px');
  await service.click();
  await database.click({ modifiers: ['Shift'] });
  await page.getByRole('button', { name: 'Align middles' }).click();
  const aligned = await Promise.all([service.boundingBox(), database.boundingBox()]);
  expect(Math.abs(aligned[0].y - aligned[1].y)).toBeLessThan(2);
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();

  let fail = true;
  await page.route('**/api/diagrams/*', route => fail && route.request().method() === 'PUT'
    ? route.fulfill({ status: 500, json: { message: 'Simulated storage error.' } }) : route.continue());
  await page.getByRole('button', { name: `Workspace ${testInfo.project.name}` }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill(`Renamed ${testInfo.project.name}`);
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByText('Save failed', { exact: true })).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Diagrams', exact: true }).click();
  await page.getByRole('button', { name: 'Duplicate diagram' }).click();
  await expect(page.getByRole('button', { name: `Renamed ${testInfo.project.name} copy` })).toBeVisible();
  await page.getByRole('button', { name: 'Diagrams', exact: true }).click();
  await page.getByRole('button', { name: 'Delete diagram' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: `Renamed ${testInfo.project.name} copy` })).toBeVisible();
  const list = await (await request.get('/api/diagrams')).json();
  expect(list.diagrams.map(item => item.title)).toContain(`Renamed ${testInfo.project.name}`);
  expect(list.diagrams.map(item => item.title)).toContain(`Renamed ${testInfo.project.name} copy`);
});
