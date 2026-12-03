import { expect, test } from '@playwright/test';

test('cleans JSON without altering strings or numbers, formats it, and escapes text', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Text Editor' }).click();
  await expect(page).toHaveURL(/\/text-editor$/);
  const source = page.getByRole('textbox', { name: 'Source text' });
  const input = '{"label":"comma,] and \\"quote\\"","ids":[9007199254740993,],}';
  const cleaned = '{"label":"comma,] and \\"quote\\"","ids":[9007199254740993]}';
  await source.fill(input);
  await page.getByRole('button', { name: 'Remove trailing commas' }).click();
  await expect(source).toHaveText(cleaned);
  await expect(page.getByRole('status')).toHaveText('Removed 2 trailing commas.');
  await source.press('ControlOrMeta+z');
  await expect(source).toHaveText(input);

  await source.fill('{"name":"Architech","tools":[1,2]}');
  await page.getByRole('button', { name: 'Format code' }).click();
  await expect(page.getByRole('status')).toHaveText('Code formatted.');
  await expect(source.locator('.cm-line').first()).toHaveText('{ "name": "Architech", "tools": [1, 2] }');

  const quoted = 'She said "hello".\nC:\\tools';
  await source.fill(quoted);
  await page.getByRole('button', { name: 'Escape string' }).click();
  await expect(source).toHaveText(JSON.stringify(quoted));

  await source.fill('[,]');
  await page.getByRole('button', { name: 'Remove trailing commas' }).click();
  await expect(page.getByRole('alert')).toContainText('Check the JSON syntax');
  await expect(source).toHaveText('[,]');
});

test('compares insertions and removals and keeps both texts when switching modes', async ({ page }) => {
  await page.goto('/text-editor');
  const source = page.getByRole('textbox', { name: 'Source text' });
  const revised = page.getByRole('textbox', { name: 'Revised text' });
  await source.fill('first\nold\nshared\nlast');
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await revised.fill('first\nnew\nshared\nextra\nlast');
  const compare = page.getByRole('button', { name: 'Compare texts' });
  await compare.click();
  await expect(page.getByRole('status')).toContainText('+2 added');
  await expect(page.getByRole('status')).toContainText('−1 removed');
  const table = page.getByRole('table', { name: 'Line-by-line differences' });
  await expect(table.locator('td.text-removed code')).toHaveText(['old']);
  await expect(table.locator('td.text-added code')).toHaveText(['new', 'extra']);

  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(revised.locator('.cm-line')).toHaveText(['first', 'new', 'shared', 'extra', 'last']);
  await revised.fill('first\nold\nshared\nlast');
  await expect(table).toHaveCount(0);
  await compare.click();
  await expect(page.getByRole('status')).toHaveText('The texts match');
});
