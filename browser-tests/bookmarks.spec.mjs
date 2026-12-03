import { expect, test } from '@playwright/test';

test('opens from System Workbench and manages bookmarks using its appearance and dialogs', async ({ page }, testInfo) => {
  const folderName = `References ${testInfo.project.name}`;
  const bookmarkTitle = `Example ${testInfo.project.name}`;
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Appearance' }).selectOption('dark');
  await page.getByRole('link', { name: /Bookmarks/ }).click();
  await expect(page).toHaveURL(/\/bookmarks$/);
  await expect(page.getByRole('banner')).toContainText('System Workbench Bookmarks');
  await expect(page.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('banner')).toHaveCSS('background-color', 'rgb(24, 38, 45)');

  await page.getByRole('button', { name: 'New folder' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Folder name')).toBeFocused();
  await dialog.getByLabel('Folder name').fill(folderName);
  await dialog.getByLabel('Folder color').selectOption('teal');
  await dialog.getByRole('button', { name: 'Save folder' }).click();
  const folder = page.getByRole('button', { name: folderName, exact: true });
  await folder.click();
  await expect(folder.locator('svg')).toHaveAttribute('data-color', 'teal');

  await page.getByRole('button', { name: 'Add bookmark' }).click();
  await expect(dialog.getByLabel('Folder', { exact: true }).locator('option:checked')).toHaveText(folderName);
  await dialog.getByLabel('Bookmark title').fill(bookmarkTitle);
  await dialog.getByLabel('Web address').fill('https://example.com/bookmarks?view=notes#details');
  await dialog.getByRole('button', { name: 'Save bookmark' }).click();
  const preview = page.getByRole('button', { name: `Preview ${bookmarkTitle}` });
  await expect(preview).toBeVisible();
  const search = page.getByRole('searchbox', { name: 'Search bookmarks' });
  await search.fill('view=notes');
  await expect(preview).toBeVisible();
  await search.fill('no matches');
  await expect(page.getByText('No matching bookmarks.')).toBeVisible();
  await search.clear();

  let lookups = 0;
  await page.route('**/api/bookmarks/*/preview', route => {
    lookups++;
    return route.fulfill({ json: { title: 'Example page', description: 'A page summary.', image: null } });
  });
  await preview.press('Enter');
  await expect(dialog.getByText('https://example.com/bookmarks?view=notes#details')).toBeVisible();
  expect(lookups).toBe(0);
  await dialog.getByRole('button', { name: 'Load page summary' }).click();
  await expect(dialog.getByText('A page summary.')).toBeVisible();
  expect(lookups).toBe(1);
  await page.keyboard.press('Escape');
  await expect(preview).toBeFocused();

  await page.getByRole('button', { name: `Edit folder ${folderName}` }).click();
  await dialog.getByRole('button', { name: 'Delete folder' }).click();
  await expect(dialog.getByText('Bookmarks in this folder will move to Unfiled.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Delete folder' }).click();
  await page.getByRole('button', { name: 'Unfiled', exact: true }).click();
  await expect(preview).toBeVisible();

  await page.setViewportSize({ width: 320, height: 760 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await preview.click();
  await expect(dialog.getByText('A page summary.')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: `Delete ${bookmarkTitle}` }).click();
  await dialog.getByRole('button', { name: 'Delete bookmark' }).click();
  await expect(preview).toHaveCount(0);
});
