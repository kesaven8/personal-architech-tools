import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

const appearance = page => page.getByRole('combobox', { name: 'Appearance' });
const storageKey = 'system-notebook.appearance';

async function expectTheme(page, theme) {
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect(page.locator('html')).toHaveCSS('color-scheme', theme);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', theme === 'dark' ? '#111b20' : '#ffffff');
}

for (const theme of ['light', 'dark']) {
  test(`applies the ${theme} system theme before React loads`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.route('**/assets/*.js', route => route.abort());
    await page.goto('/');
    await expectTheme(page, theme);
    await expect(appearance(page)).toHaveCount(0);
  });
}

test('persists overrides across routes and tabs and follows live system changes', async ({ page, context }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await expect(appearance(page)).toHaveValue('system');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectTheme(page, 'dark');

  await appearance(page).selectOption('light');
  await expectTheme(page, 'light');
  await page.reload();
  await expect(appearance(page)).toHaveValue('light');
  await expectTheme(page, 'light');

  const other = await context.newPage();
  await other.emulateMedia({ colorScheme: 'light' });
  await other.goto('/workspace');
  await expect(appearance(other)).toHaveValue('light');
  await appearance(other).selectOption('dark');
  await expect(appearance(page)).toHaveValue('dark');
  await expectTheme(page, 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/diagrams');
  await expect(appearance(page)).toHaveValue('dark');
  await expectTheme(page, 'dark');

  await other.evaluate(key => localStorage.setItem(key, 'invalid'), storageKey);
  await expect(appearance(page)).toHaveValue('system');
  await expectTheme(page, 'light');
  await other.reload();
  await expect(appearance(other)).toHaveValue('system');
  await appearance(other).selectOption('dark');
  await expectTheme(page, 'dark');
  await appearance(other).selectOption('system');
  await expectTheme(page, 'light');
});

test('allows a page-local override when storage is unavailable', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Storage disabled', 'SecurityError'); } });
  });
  await page.goto('/');
  await expect(appearance(page)).toHaveValue('system');
  await appearance(page).selectOption('dark');
  await expectTheme(page, 'dark');
  await page.reload();
  await expect(appearance(page)).toHaveValue('system');
  await expectTheme(page, 'light');
});

test('themes narrow headers, menus, dialogs, and the live code editor', async ({ page, request }) => {
  const snippet = 'const answer = 42;';
  const created = await request.post('/api/pages', { data: {
    title: 'Appearance check', blocks: [{ id: randomUUID(), type: 'code', text: snippet, language: 'JavaScript' }],
  } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  const diagram = await request.post('/api/diagrams', { data: { title: 'Appearance diagram', style: 'clean', nodes: [], edges: [] } });
  expect(diagram.status()).toBe(201);
  const { id: diagramId } = await diagram.json();
  await page.setViewportSize({ width: 320, height: 760 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await expect(page).toHaveTitle('System Workbench');
  await expect(page.getByRole('heading', { name: 'System Workbench', exact: true })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(appearance(page)).toBeFocused();
  await expect(appearance(page)).toHaveCSS('outline-style', 'solid');
  await appearance(page).press('End');
  await expectTheme(page, 'dark');
  await expect(page.locator('.topbar')).toHaveCSS('background-color', 'rgb(24, 38, 45)');

  await page.goto(`/diagrams/${diagramId}`);
  await expect(page.getByRole('banner')).toContainText('System Workbench Diagrams');
  await expect(page.getByRole('button', { name: 'Appearance diagram' })).toBeVisible();
  await expect(appearance(page)).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: 'Diagrams', exact: true }).press('Enter');
  await expect(page.locator('.library-menu')).toHaveCSS('background-color', 'rgb(24, 38, 45)');
  await page.locator('.library-menu').getByRole('button', { name: 'New diagram' }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New diagram' });
  await expect(dialog).toHaveCSS('background-color', 'rgb(24, 38, 45)');
  await page.keyboard.press('Escape');

  await page.goto(`/workspace/${id}`);
  await expect(page.getByRole('banner')).toContainText('System Workbench Workspace');
  await expect(appearance(page)).toBeInViewport({ ratio: 1 });
  expect(await page.locator('html').evaluate(element => element.scrollWidth)).toBe(320);
  await expect(page.locator('.code-surface')).toHaveCSS('background-color', 'rgb(17, 27, 32)');
  await expect(page.locator('.cm-gutters')).toHaveCSS('background-color', 'rgb(24, 38, 45)');
  const editor = page.getByRole('textbox', { name: 'Code snippet' });
  const keyword = editor.locator('.cm-line span').filter({ hasText: /^const$/ });
  await expect(keyword).toHaveCSS('color', 'rgb(220, 178, 241)');
  await editor.press('End');
  await page.keyboard.insertText(' //');
  await expect(editor).toHaveText(`${snippet} //`);
  await appearance(page).selectOption('light');
  await expect(keyword).toHaveCSS('color', 'rgb(117, 66, 147)');
  await expect(editor).toHaveText(`${snippet} //`);
  await editor.press('Control+z');
  await expect(editor).toHaveText(snippet);
  await editor.press('!');
  await expect(editor).toHaveText(`${snippet}!`);
});
