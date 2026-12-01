import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

async function create(request, path, data) {
  const response = await request.post(path, { data });
  expect(response.status(), await response.text()).toBe(201);
  return response.json();
}

test('creates editable templates and follows saved search results and diagram backlinks', async ({ page, request }, info) => {
  const suffix = `${info.project.name} ${Date.now()}`;
  await page.goto('/workspace');
  await expect(page.getByRole('button', { name: 'New page' })).toBeVisible();
  for (const [template, heading] of [
    ['Architecture Decision Record', 'Options considered'], ['Design review', 'Proposed design'], ['Runbook', 'Escalation'],
  ]) {
    if (!(await page.getByRole('button', { name: 'New page' }).isVisible())) {
      await page.getByRole('button', { name: 'Pages', exact: true }).click();
    }
    await page.getByRole('button', { name: 'New page' }).click();
    const title = `Template sample ${suffix} · ${template}`;
    await page.getByLabel('Page title').fill(title);
    await page.getByLabel('Template', { exact: true }).selectOption(template);
    await page.getByRole('button', { name: 'Create page' }).click();
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    await page.reload();
    await expect.poll(() => page.locator('.heading-input').evaluateAll(inputs => inputs.map(input => input.value)))
      .toContain(heading);
  }
  const diagram = await create(request, '/api/diagrams', { title: `Shipping ${suffix}`, style: 'handwritten', nodes: [], edges: [] });
  const body = { id: randomUUID(), type: 'paragraph', text: `Canary procedure ${suffix}` };
  const embedded = { id: randomUUID(), type: 'diagram', diagramId: diagram.id };
  const notes = await create(request, '/api/pages', { title: `Shipping notes ${suffix}`, blocks: [body, embedded, { ...embedded, id: randomUUID() }] });
  await page.goto('/workspace');
  await page.getByRole('textbox', { name: 'Search pages' }).fill(body.text);
  await expect(page.getByRole('navigation', { name: 'Search results' }).getByText(body.text)).toBeVisible();
  await page.getByRole('link', { name: new RegExp(notes.title) }).click();
  await expect(page.locator(`#block-${body.id} textarea`)).toBeFocused();
  await page.goto(`/diagrams/${diagram.id}`);
  await page.getByRole('button', { name: 'Used in Workspace' }).click();
  const backlinks = page.getByRole('region', { name: 'Workspace references' });
  await expect(backlinks.getByRole('link')).toHaveCount(1);
  await expect(backlinks.getByRole('link')).toHaveAttribute('href', `/workspace/${notes.id}#block-${embedded.id}`);
  await backlinks.getByRole('link').click();
  await expect(page.locator(`#block-${embedded.id}`)).toBeInViewport();
});

test('renders editable Mermaid and prints a saved review with diagrams and missing assets', async ({ page, request }, info) => {
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  const id = randomUUID();
  const diagram = await create(request, '/api/diagrams', {
    title: 'Shipping overview', style: 'handwritten', edges: [],
    nodes: [
      { id: 'client', kind: 'api', label: 'Client', position: { x: 0, y: 0 }, width: 150, height: 80, size: 'medium' },
      { id: 'service', kind: 'application', label: 'Service', position: { x: 5200, y: 3100 }, width: 150, height: 80, size: 'medium' },
    ],
  });
  const title = `Review ${info.project.name} ${Date.now()}`;
  const notes = await create(request, '/api/pages', { title, blocks: [
    { id, type: 'mermaid', text: '' },
    { id: randomUUID(), type: 'diagram', diagramId: diagram.id },
    { id: randomUUID(), type: 'diagram', diagramId: randomUUID() },
    ...Array.from({ length: 28 }, (_, index) => ({
      id: randomUUID(), type: 'paragraph', text: `Review note ${index + 1}. ${'Describe the architecture and dependencies. '.repeat(7)}`,
    })),
  ] });
  await page.goto(`/workspace/${notes.id}`);
  const block = page.locator(`#block-${id}`);
  await block.getByRole('button', { name: 'Sequence example' }).click();
  await expect(block.getByRole('img', { name: 'Mermaid diagram' })).toBeVisible();
  const source = block.getByRole('textbox', { name: 'Mermaid source' });
  await source.fill('invalid Mermaid diagram');
  await expect(block.getByRole('alert')).toBeVisible();
  await source.fill('---\nconfig:\n  securityLevel: loose\n---\nflowchart LR\n    A --> B');
  await expect(block.getByRole('alert')).toContainText('configuration directives');
  await source.fill('flowchart LR\n    A --> B\n    click A "https://example.invalid/"');
  await expect(block.getByRole('img', { name: 'Mermaid diagram' })).toBeVisible();
  await expect(block.getByRole('link')).toHaveCount(0);
  await source.fill('');
  await block.getByRole('button', { name: 'Entity-relationship example' }).click();
  await expect(block.getByRole('img', { name: 'Mermaid diagram' })).toBeVisible();
  const pageMenu = page.getByRole('button', { name: 'Organize page', exact: true });
  await pageMenu.click();
  await page.getByRole('button', { name: 'Print review' }).click();
  await expect(page).toHaveURL(/view=print$/);
  await expect(page.getByRole('button', { name: 'Print / Save as PDF' })).toBeEnabled({ timeout: 35000 });
  await expect(page.getByRole('img', { name: 'Shipping overview' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Mermaid diagram' })).toBeVisible();
  await expect(page.getByText('Preview unavailable.', { exact: false })).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('button', { name: 'Print / Save as PDF' })).toBeHidden();
  const pdf = await page.pdf({ path: info.outputPath('architecture-review.pdf') });
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  expect((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length).toBeGreaterThan(1);
});

test('keeps the editor open when a revision conflict prevents printing', async ({ page, request }) => {
  const notes = await create(request, '/api/pages', {
    title: 'Review conflict', blocks: [{ id: randomUUID(), type: 'paragraph', text: 'Saved note' }],
  });
  await page.goto(`/workspace/${notes.id}`);
  const editor = page.getByRole('textbox', { name: 'Text block' });
  await expect(editor).toHaveValue('Saved note');
  const other = await request.put(`/api/pages/${notes.id}`, {
    data: { revision: notes.revision, title: notes.title, blocks: [{ ...notes.blocks[0], text: 'Newer saved note' }] },
  });
  expect(other.ok()).toBe(true);
  await editor.fill('Local draft');
  await page.getByRole('button', { name: 'Organize page', exact: true }).click();
  await page.getByRole('button', { name: 'Print review' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'before printing' })).toBeVisible();
  await expect(page).not.toHaveURL(/view=print/);
  await expect(editor).toHaveValue('Local draft');
});
