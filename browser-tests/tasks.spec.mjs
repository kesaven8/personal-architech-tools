import { expect, test } from '@playwright/test';

test('creates, finds, reschedules, and completes a task using Workspace styles', async ({ page, request }, info) => {
  const title = `Task note ${info.project.name}`;
  const text = `Renew the certificate (${info.project.name})`;
  const response = await request.post('/api/pages', { data: { title, blocks: [] } });
  expect(response.status()).toBe(201);
  const { id } = await response.json();
  await page.goto(`/workspace/${id}`);
  const paragraph = page.getByRole('textbox', { name: 'Write a paragraph' });
  await paragraph.pressSequentially('/task');
  await page.keyboard.press('Enter');
  const task = page.getByRole('textbox', { name: 'Task', exact: true });
  const deadline = page.getByLabel('Deadline', { exact: true });
  await expect(task).toBeFocused();
  await task.fill(text);
  await expect(task).toHaveCSS('font-family', /Inter Variable/);
  await expect(deadline).toHaveCSS('font-family', /Inter Variable/);

  const today = page.getByRole('link', { name: 'Today', exact: true });
  await today.click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  const entry = page.getByRole('link').filter({ hasText: text });
  await expect(entry).toHaveCount(0);
  const record = await request.get(`/api/pages/${id}`);
  const block = (await record.json()).blocks[0];
  expect(block.dueDate).toBeNull();

  await page.goto(`/workspace/${id}`);
  await deadline.fill('2000-01-01');
  await today.click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(entry).toContainText(title);
  await expect(entry).toContainText('Overdue');
  await expect(entry).toHaveCSS('font-family', /Inter Variable/);
  await expect(entry).toHaveAttribute('href', `/workspace/${id}#block-${block.id}`);
  await entry.click();
  await expect(task).toBeFocused();
  await expect(deadline).toHaveValue('2000-01-01');

  await deadline.fill('9999-12-31');
  await today.click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(entry).toHaveCount(0);
  await page.goto(`/workspace/${id}`);
  await page.setViewportSize({ width: 390, height: 844 });
  await deadline.fill('2000-01-01');
  await page.getByRole('checkbox', { name: `Complete ${text}` }).check();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await today.click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(entry).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.goto(`/workspace/${id}`);
  await page.getByRole('checkbox', { name: `Complete ${text}` }).uncheck();
  await today.click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(entry).toBeVisible();
  await page.getByRole('link', { name: 'Home' }).click();
  const todayCard = page.getByRole('link', { name: /^Today / });
  await expect(todayCard).toHaveCSS('font-family', /Inter Variable/);
  await todayCard.click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(entry).toBeVisible();
  const latest = await (await request.get(`/api/pages/${id}`)).json();
  const completed = await request.put(`/api/pages/${id}`, { data: {
    title, revision: latest.revision, blocks: [{ ...latest.blocks[0], completed: true }],
  } });
  expect(completed.status()).toBe(200);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(entry).toHaveCount(0);
});
