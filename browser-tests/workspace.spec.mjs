import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

async function addBlock(page, name) {
  await page.getByRole('button', { name: 'Add block', exact: true }).click();
  await page.getByRole('group', { name: 'Block types' }).getByRole('button', { name, exact: true }).click();
}

test('creates a page directly in a folder from the sidebar', async ({ page, request }, testInfo) => {
  const folderName = `Project notes ${testInfo.project.name}`;
  await page.goto('/workspace');
  const sidebar = page.getByRole('complementary', { name: 'Pages' });
  const dialog = page.getByRole('dialog', { name: 'New page' });

  await sidebar.getByRole('button', { name: 'New folder' }).click();
  await page.getByLabel('Folder name').fill(folderName);
  await page.getByRole('button', { name: 'Create folder' }).click();
  const folder = sidebar.getByRole('button', { name: folderName, exact: true });
  await folder.click();
  await expect(folder).toHaveAttribute('aria-expanded', 'false');

  await sidebar.getByRole('button', { name: `Add page to ${folderName}` }).click();
  const destination = dialog.getByLabel('Folder', { exact: true });
  const folderId = await destination.inputValue();
  await expect(destination.locator('option:checked')).toHaveText(folderName);
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  await sidebar.getByRole('button', { name: 'New page', exact: true }).click();
  await expect(destination).toHaveValue('');
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  const templates = [
    ['Blank', []],
    ['Architecture Decision Record', ['Context', 'Options considered', 'Decision', 'Consequences']],
    ['Design review', ['Goals', 'Proposed design', 'Risks', 'Open questions', 'Follow-ups']],
    ['Runbook', ['Symptoms', 'Diagnosis', 'Recovery', 'Verification', 'Escalation']],
  ];
  for (const [template, headings] of templates) {
    const title = `${template} notes ${testInfo.project.name}`;
    await page.goto('/workspace');
    await sidebar.getByRole('button', { name: `Add page to ${folderName}` }).click();
    await dialog.getByLabel('Page title').fill(title);
    await dialog.getByLabel('Template').selectOption(template);
    await dialog.getByRole('button', { name: 'Create page' }).click();
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    const saved = await request.get(`/api/pages/${page.url().split('/').at(-1)}`);
    expect(await saved.json()).toMatchObject({
      folderId,
      blocks: headings.flatMap(text => [{ type: 'heading', text }, { type: 'paragraph', text: '' }]),
    });
  }
});

test('organizes, archives, restores, and deletes pages from the sidebar', async ({ page, request }, testInfo) => {
  const folderName = `Operations ${testInfo.project.name}`;
  const checklist = `Deployment checklist ${testInfo.project.name}`;
  const runbook = `Runbook ${testInfo.project.name}`;
  const createPage = async title => {
    const response = await request.post('/api/pages', { data: { title, blocks: [] } });
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const { id } = await createPage(checklist);
  await createPage(runbook);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/workspace');
  const sidebar = page.getByRole('complementary', { name: 'Pages' });
  const dialog = page.getByRole('dialog');
  const active = sidebar.getByRole('navigation', { name: 'Workspace pages' });
  const archived = sidebar.getByRole('navigation', { name: 'Archived pages' });
  const archive = sidebar.getByRole('button', { name: 'Archive', exact: true });

  await sidebar.getByRole('button', { name: 'New folder' }).click();
  await dialog.getByLabel('Folder name').fill(folderName);
  await dialog.getByRole('button', { name: 'Create folder' }).click();
  const operations = sidebar.getByRole('button', { name: folderName, exact: true });
  await expect(operations).toBeVisible();
  for (const title of [runbook, checklist]) {
    await active.getByRole('button', { name: `Organize ${title}` }).click();
    await dialog.getByLabel('Folder', { exact: true }).selectOption({ label: folderName });
    await dialog.getByRole('button', { name: 'Move page' }).click();
    await expect(dialog).toBeHidden();
  }
  await page.reload();
  const folderContents = page.locator(`[id="${await operations.getAttribute('aria-controls')}"]`);
  await expect(folderContents.getByRole('link', { name: runbook })).toBeVisible();
  await expect(folderContents.getByRole('link', { name: checklist })).toBeVisible();
  await operations.click();
  await expect(folderContents).toBeHidden();
  await operations.click();
  await folderContents.getByRole('button', { name: `Organize ${checklist}` }).click();
  await dialog.getByRole('button', { name: 'Archive page' }).click();
  await expect(active.getByRole('link', { name: checklist })).toHaveCount(0);

  await active.getByRole('button', { name: `Archive folder ${folderName}` }).click();
  await expect(active.getByRole('link', { name: runbook })).toHaveCount(0);
  await archive.click();
  await expect(archived.getByRole('link', { name: runbook })).toBeVisible();
  await expect(archived.getByRole('link', { name: checklist })).toBeVisible();
  await archived.getByRole('button', { name: `Restore folder ${folderName}` }).click();
  await expect(archived.getByRole('link', { name: runbook })).toHaveCount(0);
  await archived.getByRole('button', { name: `Organize ${checklist}` }).click();
  await dialog.getByRole('button', { name: 'Restore page' }).click();
  await expect(archived.getByRole('link', { name: checklist })).toHaveCount(0);
  await archive.click();

  await active.getByRole('button', { name: `Organize ${checklist}` }).click();
  await dialog.getByRole('button', { name: 'Delete page' }).click();
  await expect(dialog.getByText('Permanently delete', { exact: false })).toBeVisible();
  await dialog.getByRole('button', { name: 'Delete page' }).click();
  await expect(active.getByRole('link', { name: checklist })).toHaveCount(0);
  expect((await request.get(`/api/pages/${id}`)).status()).toBe(404);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

async function expectCode(editor, text) {
  await expect.poll(() => editor.evaluate(element =>
    Array.from(element.querySelectorAll('.cm-line'), line => line.textContent).join('\n'),
  )).toBe(text);
}

test('creates a code walkthrough and finds its saved source and snippet', async ({ page }, testInfo) => {
  const folder = `Code study ${testInfo.project.name}`;
  const title = `How workspace search works in ${testInfo.project.name}`;
  const source = `server/workspace-discovery.mjs:1 (${testInfo.project.name})`;
  const symbol = `searchPageIn${testInfo.project.name}`;
  const snippet = `const ${symbol} = (blocks) => blocks.find(Boolean);\n`
    + '// Use a long line to check that the editor keeps the rest of the page within the narrow viewport.\n';
  const explanation = 'The first matching block supplies the search excerpt.';

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/workspace');
  const sidebar = page.getByRole('complementary', { name: 'Pages' });
  await sidebar.getByRole('button', { name: 'New folder' }).click();
  await page.getByLabel('Folder name').fill(folder);
  await page.getByRole('button', { name: 'Create folder' }).click();

  await sidebar.getByRole('button', { name: `Add page to ${folder}` }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New page' });
  const pageTitle = dialog.getByLabel('Page title');
  const template = dialog.getByLabel('Template');
  await dialog.getByRole('button', { name: 'Close dialog' }).press('Tab');
  await expect(pageTitle).toBeFocused();
  await pageTitle.fill(title);
  await page.keyboard.press('Tab');
  await expect(template).toBeFocused();
  await template.press('End');
  await expect(template).toHaveValue('Code walkthrough');
  await expect(dialog.getByLabel('Folder', { exact: true }).locator('option:checked')).toHaveText(folder);
  await dialog.getByRole('button', { name: 'Create page' }).press('Enter');
  await expect(page.getByRole('heading', { name: title })).toBeVisible();

  const headings = page.getByRole('textbox', { name: 'Heading', exact: true });
  const paragraphs = page.getByRole('textbox', { name: 'Text block', exact: true });
  const sourceField = page.getByRole('textbox', { name: 'Source', exact: true });
  const editor = page.getByRole('textbox', { name: 'Code snippet' });
  const language = page.getByRole('textbox', { name: 'Code language' });
  await expect(sourceField).toBeFocused();
  await expect(sourceField).toHaveAttribute('placeholder', /repository link/);
  await expect(headings).toHaveCount(5);
  expect(await headings.evaluateAll(inputs => inputs.map(input => input.value))).toEqual([
    'Source', 'Code snippet', 'What it does', 'How it works', 'Questions to verify',
  ]);
  await expect(page.locator('.editor-block').nth(3).getByRole('textbox', { name: 'Code snippet' })).toBeVisible();
  await expect(editor.getByText('Paste or type code', { exact: true })).toBeVisible();

  await sourceField.fill(source);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Go to code' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(editor).toBeFocused();
  await language.fill('JavaScript');
  await editor.focus();
  await editor.evaluate((element, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
  }, snippet);
  await expectCode(editor, snippet);
  await expect(editor.locator('.cm-line span[class]').filter({ hasText: /^const$/ })).toBeVisible();
  await paragraphs.nth(0).fill(explanation);
  await paragraphs.nth(1).fill('Follow the request from the route handler to the search matcher. '.repeat(100));
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  const backToCode = page.getByRole('button', { name: 'Back to code' });
  await page.evaluate(() => window.scrollTo(0, 950));
  const notesScroll = await page.evaluate(() => window.scrollY);
  await backToCode.press('Enter');
  await expect(editor).toBeFocused();
  await page.getByRole('button', { name: 'Return to notes' }).press('Enter');
  await expect(backToCode).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(notesScroll);

  await editor.press('ControlOrMeta+Home');
  await editor.press('Shift+End');
  const firstLine = snippet.split('\n')[0];
  await expect.poll(() => page.evaluate(() => window.getSelection().toString())).toBe(firstLine);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(backToCode).toBeHidden();
  await expect(editor).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.getSelection().toString())).toBe(firstLine);
  const snippetPanel = page.locator('.walkthrough-snippet');
  await page.evaluate(() => window.scrollTo(0, 700));
  await expect.poll(async () => Math.round((await snippetPanel.boundingBox()).y)).toBe(66);
  expect((await snippetPanel.boundingBox()).x).toBeLessThan((await paragraphs.nth(0).boundingBox()).x);

  await page.reload();
  await expect(sourceField).toHaveValue(source);
  await expect(paragraphs.nth(0)).toHaveValue(explanation);
  await expect(language).toHaveValue('JavaScript');
  await expectCode(editor, snippet);

  const pagesButton = page.getByRole('button', { name: 'Pages', exact: true });
  await pagesButton.press('Enter');
  const folderButton = sidebar.getByRole('button', { name: folder, exact: true });
  const folderContents = sidebar.locator(`[id="${await folderButton.getAttribute('aria-controls')}"]`);
  await expect(folderContents.getByRole('link', { name: title })).toBeVisible();

  const search = sidebar.getByRole('textbox', { name: 'Search pages' });
  const result = sidebar.getByRole('navigation', { name: 'Search results' }).getByRole('link', { name: new RegExp(title) });
  await search.fill(symbol);
  await result.press('Enter');
  await expect(editor).toBeFocused();

  await pagesButton.press('Enter');
  await search.fill(source);
  await result.press('Enter');
  await expect(sourceField).toBeFocused();
});

test('upgrades an existing code walkthrough and preserves its blocks when falling back to the standard editor', async ({ page, request }) => {
  const heading = text => ({ id: randomUUID(), type: 'heading', level: 2, text });
  const paragraph = text => ({ id: randomUUID(), type: 'paragraph', text });
  const source = paragraph('server/workspace.mjs:118');
  const snippet = { id: randomUUID(), type: 'code', language: 'JavaScript', text: 'const legacyWalkthrough = true;' };
  const blocks = [heading('Source'), source, heading('Code snippet'), snippet,
    heading('What it does'), paragraph('Existing explanation'), heading('How it works'), paragraph(''),
    heading('Questions to verify'), paragraph('')];
  const title = 'Existing walkthrough';
  const created = await request.post('/api/pages', { data: { title, blocks } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  const path = `/workspace/${id}`;

  await page.goto(`${path}#block-${snippet.id}`);
  const editor = page.getByRole('textbox', { name: 'Code snippet' });
  await expect(editor).toBeFocused();
  await expect(page.locator('.walkthrough-layout')).toHaveCount(0);
  await page.getByRole('button', { name: 'Use walkthrough layout' }).press('Enter');
  await expect(page.getByRole('textbox', { name: 'Source', exact: true })).toBeFocused();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  const saved = await (await request.get(`/api/pages/${id}`)).json();
  expect(saved.walkthrough).toEqual({ sourceId: source.id, snippetId: snippet.id });
  expect(saved.blocks).toEqual(blocks);

  await page.reload();
  await expect(page.locator('.walkthrough-layout')).toBeVisible();
  await expect(editor).toBeFocused();
  await expectCode(editor, snippet.text);
  await page.getByRole('button', { name: 'Remove block 4', exact: true }).press('Enter');
  await expect(page.locator('.walkthrough-layout')).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Text block', exact: true }).nth(1)).toHaveValue('Existing explanation');
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(page.locator('.walkthrough-layout')).toHaveCount(0);
});

test('writes prose and inserts a table, code, and a diagram using the keyboard', async ({ page, request }, testInfo) => {
  const title = `Keyboard document ${testInfo.project.name}`;
  const saved = await request.post('/api/pages', { data: { title, blocks: [] } });
  expect(saved.status()).toBe(201);
  const { id } = await saved.json();
  const diagramTitle = `Keyboard diagram ${testInfo.project.name}`;
  const diagram = await request.post('/api/diagrams', { data: { title: diagramTitle, style: 'clean', nodes: [], edges: [] } });
  expect(diagram.status()).toBe(201);

  await page.goto(`/workspace/${id}`);
  await expect(page.locator('.workspace-shell')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(page.getByRole('heading', { name: title })).toHaveCSS('color', 'rgb(25, 45, 52)');
  await expect(page.getByRole('textbox', { name: 'Write a paragraph' })).toBeFocused();
  await expect(page.getByRole('textbox', { name: 'Search pages' })).toHaveCount(0);
  await page.keyboard.type('# ');
  await expect(page.getByRole('textbox', { name: 'Heading', exact: true })).toBeFocused();
  await page.keyboard.type('System inventory');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/table');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Column 1 header' })).toBeFocused();
  await page.keyboard.type('Component');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Row 1, column 1' })).toBeFocused();
  await page.keyboard.type('Gateway');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Row 2, column 1' })).toBeFocused();
  await page.keyboard.type('Queue');
  await page.keyboard.press('Alt+Enter');
  await expect(page.getByRole('textbox', { name: 'Row 2, column 3' })).toBeFocused();
  await page.keyboard.type('Async');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.getByRole('textbox', { name: 'Write a paragraph' })).toBeFocused();
  await page.keyboard.type('```ts');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Code snippet' })).toBeFocused();
  await expect(page.getByRole('textbox', { name: 'Code language' })).toHaveValue('ts');
  await page.keyboard.type('const active = true;');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.getByRole('textbox', { name: 'Write a paragraph' })).toBeFocused();
  await page.keyboard.type('/diagram');
  await page.keyboard.press('Enter');
  const search = page.getByRole('textbox', { name: 'Search diagrams' });
  await expect(search).toBeFocused();
  await page.keyboard.type(diagramTitle);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: diagramTitle })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Write a paragraph' })).toBeFocused();
  await page.keyboard.type('Deployment notes');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();

  await page.screenshot({ path: testInfo.outputPath('keyboard-document.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Row 2, column 3' })).toHaveValue('Async');
  await expect(page.getByRole('textbox', { name: 'Text block', exact: true })).toHaveValue('Deployment notes');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('highlights code live and formats pasted or edited snippets locally', async ({ page, request }, testInfo) => {
  const created = await request.post('/api/pages', { data: {
    title: `Formatted snippets ${testInfo.project.name}`,
    blocks: [{ id: randomUUID(), type: 'code', language: '', text: '' }],
  } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  const external = [];
  page.on('request', request => {
    if (!['127.0.0.1', ''].includes(new URL(request.url()).hostname)) external.push(request.url());
  });
  await page.goto(`/workspace/${id}`);
  const editor = page.getByRole('textbox', { name: 'Code snippet' });
  const language = page.getByRole('textbox', { name: 'Code language' });
  const format = page.getByRole('button', { name: 'Format code', exact: true });
  const pasted = 'const answer={value:42}';
  const formatted = 'const answer = { value: 42 };\n';

  await editor.focus();
  await editor.evaluate((element, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
  }, pasted);
  await expectCode(editor, formatted);
  await expect(language).toHaveAttribute('placeholder', 'JavaScript');
  await expect(editor.locator('.cm-line span[class]').filter({ hasText: /^const$/ })).toBeVisible();
  await editor.press('ControlOrMeta+z');
  await expectCode(editor, pasted);
  await format.click();
  await expectCode(editor, formatted);

  await editor.fill('def add(a,b):\n return a+b');
  await expect(language).toHaveAttribute('placeholder', 'Python');
  await expect(editor.locator('.cm-line span[class]').filter({ hasText: /^def$/ })).toBeVisible();
  await format.click();
  await expectCode(editor, 'def add(a, b):\n    return a + b\n');
  await editor.fill('SELECT id FROM services;');
  await format.click();
  await expectCode(editor, 'SELECT\n  id\nFROM\n  services;');

  await editor.fill('resource "aws_s3_bucket" "docs" {\nbucket="docs"\n}\n');
  await expect(language).toHaveAttribute('placeholder', 'Terraform');
  await expect(editor.locator('.cm-line span[class]').filter({ hasText: /^"aws_s3_bucket"$/ })).toBeVisible();
  await format.click();
  const terraform = 'resource "aws_s3_bucket" "docs" {\n  bucket = "docs"\n}\n';
  await expectCode(editor, terraform);
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.reload();
  await expectCode(editor, terraform);

  const invalid = 'const broken = ';
  await editor.fill(invalid);
  await format.click();
  await expect(page.getByRole('status').filter({ hasText: 'Could not format this snippet' })).toBeVisible();
  await expectCode(editor, invalid);
  await language.fill('Plain text');
  await expect(format).toBeDisabled();
  await expect(editor.locator('.cm-line span[class]')).toHaveCount(0);
  expect(external).toEqual([]);
});

test('starts writing immediately and detects the language of a slash-inserted code block', async ({ page, request }, testInfo) => {
  const title = `Quick notes ${testInfo.project.name}`;
  await page.goto('/workspace');
  await page.getByRole('button', { name: 'New page' }).click();
  await page.getByRole('textbox', { name: 'Page title' }).fill(title);
  await page.getByRole('button', { name: 'Create page' }).click();
  const starter = page.getByRole('textbox', { name: 'Write a paragraph' });
  await expect(starter).toBeFocused();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  const pageId = new URL(page.url()).pathname.split('/').at(-1);
  expect((await (await request.get(`/api/pages/${pageId}`)).json()).blocks).toEqual([]);

  await page.keyboard.type('API and web app');
  const paragraphs = page.getByRole('textbox', { name: 'Text block', exact: true });
  await expect(paragraphs.first()).toBeFocused();
  await paragraphs.first().evaluate(input => input.setSelectionRange(7, 7));
  await page.keyboard.press('Enter');
  await expect(paragraphs.nth(0)).toHaveValue('API and');
  await expect(paragraphs.nth(1)).toHaveValue(' web app');
  await expect(paragraphs.nth(1)).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('Use TLS');
  await expect(paragraphs.nth(1)).toHaveValue(' web app\nUse TLS');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/head');
  await expect(page.getByRole('listbox', { name: 'Block commands' })).toBeVisible();
  await page.keyboard.press('Enter');
  const heading = page.getByRole('textbox', { name: 'Heading', exact: true });
  await expect(heading).toBeFocused();
  await heading.fill('Example');
  await heading.press('Enter');
  await page.keyboard.type('/code');
  await page.getByRole('option', { name: 'Code snippet' }).click();

  const code = page.getByRole('textbox', { name: 'Code snippet' });
  const language = page.getByRole('textbox', { name: 'Code language' });
  await expect(code).toBeFocused();
  await code.fill('def hello():\n    return "world"');
  await expect(language).toHaveAttribute('placeholder', 'Python');
  await code.fill('SELECT name FROM services;');
  await expect(language).toHaveAttribute('placeholder', 'SQL');
  await language.fill('PostgreSQL');
  await code.fill('{"service":"web"}');
  await expect(language).toHaveValue('PostgreSQL');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.reload();
  await expect(language).toHaveValue('PostgreSQL');
  await page.getByRole('button', { name: 'Use auto' }).click();
  await expect(language).toHaveAttribute('placeholder', 'JSON');
  await expect(paragraphs).toHaveCount(2);
  await expect(heading).toHaveValue('Example');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
});

test('launches tools and manages web shortcuts at a narrow viewport', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Architecture tools' })).toBeVisible();
  await page.getByRole('link', { name: /^Diagrams/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/diagrams/);
  await page.getByRole('link', { name: 'Home' }).click();

  const name = `Design portal ${testInfo.project.name}`;
  await page.getByRole('button', { name: 'Add shortcut' }).click();
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('URL', { exact: true }).fill('ftp://example.com');
  await page.getByRole('button', { name: 'Save shortcut' }).click();
  await expect(page.getByRole('alert')).toContainText('HTTP or HTTPS');
  await page.getByLabel('URL', { exact: true }).fill('https://example.com/tools');
  await page.getByRole('button', { name: 'Save shortcut' }).click();
  const link = page.getByRole('link', { name: new RegExp(name) });
  await expect(link).toHaveAttribute('target', '_blank');
  await page.reload();
  await expect(link).toHaveAttribute('href', 'https://example.com/tools');
  await page.getByRole('button', { name: `Edit ${name}` }).click();
  await page.getByLabel('URL', { exact: true }).fill('https://example.com/architecture');
  await page.getByRole('button', { name: 'Save shortcut' }).click();
  await expect(link).toHaveAttribute('href', 'https://example.com/architecture');
  await page.getByRole('button', { name: `Remove ${name}` }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove shortcut' }).click();
  await expect(link).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByRole('link', { name: /^Workspace/ }).click();
  await expect(page.getByRole('heading', { name: 'Workspace', exact: true })).toBeVisible();
});

test('persists page blocks and renders the latest saved diagram inline', async ({ page, request }, testInfo) => {
  const title = `Architecture notes ${testInfo.project.name}`;
  const diagramTitle = `System diagram ${testInfo.project.name}`;
  const diagramResponse = await request.post('/api/diagrams', { data: {
    title: diagramTitle, style: 'handwritten',
    nodes: [
      { id: 'api', kind: 'api', label: 'Entry point', position: { x: 0, y: 0 }, width: 144, height: 70, size: 'medium' },
      { id: 'app', kind: 'application', label: 'Application', position: { x: 310, y: 24 }, width: 144, height: 70, size: 'medium' },
    ],
    edges: [{ id: 'link', source: 'api', target: 'app', sourceHandle: 'right', targetHandle: 'left', label: 'HTTPS', size: 'medium', dashed: false }],
  } });
  expect(diagramResponse.status()).toBe(201);
  const diagram = await diagramResponse.json();
  await page.goto('/workspace');
  await page.getByRole('button', { name: 'New page' }).click();
  await page.getByRole('textbox', { name: 'Page title' }).fill(title);
  await page.getByRole('button', { name: 'Create page' }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  const pageUrl = page.url();

  await addBlock(page, 'Heading');
  const heading = page.getByRole('textbox', { name: 'Heading', exact: true });
  await expect(heading).toBeFocused();
  await heading.fill('Context');
  await addBlock(page, 'Subheading');
  await page.getByRole('textbox', { name: 'Subheading' }).fill('Components');
  await addBlock(page, 'Text');
  await page.getByRole('textbox', { name: 'Text block' }).fill('The entry point handles inbound traffic.');
  await addBlock(page, 'Table');
  await page.getByRole('textbox', { name: 'Column 1 header' }).fill('Component');
  await page.getByRole('button', { name: 'Add column' }).click();
  await page.getByRole('button', { name: 'Remove column 2' }).click();
  await page.getByRole('button', { name: 'Add row' }).click();
  await page.getByRole('button', { name: 'Remove row 1' }).click();
  await page.getByRole('textbox', { name: 'Row 1, column 1' }).fill('API');
  await addBlock(page, 'Code snippet');
  const snippet = 'if (ready) {\n  start();\n}\n';
  await page.getByRole('textbox', { name: 'Code language' }).fill('JavaScript');
  await page.getByRole('textbox', { name: 'Code snippet' }).fill(snippet);
  await page.getByRole('button', { name: 'Move block 5 up' }).click();
  await addBlock(page, 'Diagram');
  await page.getByRole('dialog').getByRole('option', { name: diagramTitle }).click();
  const preview = page.locator('.diagram-preview');
  await expect(preview.getByText('Entry point')).toBeVisible();
  await expect(preview.getByText('HTTPS')).toBeVisible();
  await expect(preview.getByRole('textbox')).toHaveCount(0);
  await page.getByRole('link', { name: diagramTitle }).click();
  await expect(page).toHaveURL(new RegExp(`/diagrams/${diagram.id}$`));
  await expect(page.getByRole('main', { name: 'Diagram canvas' })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(pageUrl);
  await expectCode(page.getByRole('textbox', { name: 'Code snippet' }), snippet);
  await expect(page.getByRole('textbox', { name: 'Row 1, column 1' })).toHaveValue('API');
  await expect(page.locator('.editor-block').nth(3).getByRole('textbox', { name: 'Code snippet' })).toBeVisible();
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search pages' }).fill('unknown page');
  await expect(page.getByText('No matching pages.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Search pages' }).fill('Architecture');
  await expect(page.getByRole('link', { name: title })).toBeVisible();
  await page.getByRole('textbox', { name: 'Search pages' }).press('Escape');

  const revised = await request.put(`/api/diagrams/${diagram.id}`, { data: {
    ...diagram, title: `${diagramTitle} updated`,
    nodes: diagram.nodes.map(node => node.id === 'api' ? { ...node, label: 'Updated entry point' } : node),
  } });
  expect(revised.status()).toBe(200);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(preview.getByText('Updated entry point')).toBeVisible();
  await expect(page.getByRole('link', { name: `${diagramTitle} updated` })).toBeVisible();
  expect((await request.delete(`/api/diagrams/${diagram.id}`, { data: { revision: 2 } })).status()).toBe(204);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(preview.getByText('Diagram unavailable.')).toBeVisible();
  const replacementTitle = `Replacement diagram ${testInfo.project.name}`;
  const replacement = await request.post('/api/diagrams', { data: {
    title: replacementTitle, style: 'clean', nodes: [], edges: [],
  } });
  expect(replacement.status()).toBe(201);
  await preview.getByRole('button', { name: 'Replace diagram' }).click();
  await page.getByRole('dialog').getByRole('option', { name: replacementTitle }).click();
  await expect(preview.getByRole('link', { name: replacementTitle })).toBeVisible();
  await page.getByRole('button', { name: 'Remove block 6' }).click();
  await expect(preview).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByRole('button', { name: 'Rename page' }).click();
  await page.getByRole('textbox', { name: 'Page title' }).fill(`${title} updated`);
  await page.getByRole('button', { name: 'Save title' }).click();
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByRole('heading', { name: 'Architecture tools' })).toBeVisible();
  await page.goto(pageUrl);
  await expect(page.getByRole('heading', { name: `${title} updated` })).toBeVisible();
  await page.getByRole('button', { name: 'Delete page' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete page' }).click();
  await expect(page).toHaveURL(/\/workspace$/);
  await page.goto(pageUrl);
  await expect(page.getByRole('heading', { name: 'Could not open page' })).toBeVisible();
});

test('retains drafts on storage failure and recovers a conflicting edit as a new page', async ({ page, request }, testInfo) => {
  const title = `Recovery notes ${testInfo.project.name}`;
  const response = await request.post('/api/pages', { data: {
    title, blocks: [{ id: randomUUID(), type: 'paragraph', text: 'Original' }],
  } });
  expect(response.status()).toBe(201);
  const original = await response.json();
  const url = `/workspace/${original.id}`;
  const api = `/api/pages/${original.id}`;
  await page.goto(url);
  const editor = page.getByRole('textbox', { name: 'Text block' });
  await expect(editor).toHaveValue('Original');
  let fail = true;
  await page.route(`**${api}`, route => fail && route.request().method() === 'PUT'
    ? route.fulfill({ status: 500, json: { message: 'Simulated storage error.' } }) : route.continue());
  await editor.fill('Keep this edit');
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByRole('alert')).toContainText('Simulated storage error.');
  await expect(editor).toHaveValue('Keep this edit');
  fail = false;
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();

  let releaseFirst;
  const held = new Promise(resolve => { releaseFirst = resolve; });
  let firstRequestStarted;
  const started = new Promise(resolve => { firstRequestStarted = resolve; });
  await page.route(`**${api}`, async route => {
    if (route.request().method() === 'PUT' && route.request().postDataJSON().blocks[0].text === 'First pending draft') {
      firstRequestStarted();
      await held;
    }
    await route.fallback();
  });
  await editor.fill('First pending draft');
  await started;
  try { await editor.fill('More edits during the save'); }
  finally { releaseFirst(); }
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  const latest = await (await request.get(api)).json();
  expect(latest.blocks[0].text).toBe('More edits during the save');
  const newer = await request.put(api, { data: { ...latest, blocks: [{ ...latest.blocks[0], text: 'Other tab' }] } });
  expect(newer.status()).toBe(200);
  await editor.fill('Conflicting local draft');
  await expect(page.getByRole('alert')).toContainText('newer version');
  await page.getByRole('button', { name: 'Keep edits as a new page' }).click();
  await expect(page.getByRole('heading', { name: `${title} copy` })).toBeVisible();
  await expect(editor).toHaveValue('Conflicting local draft');
  await page.goto(url);
  await expect(editor).toHaveValue('Other tab');
});
