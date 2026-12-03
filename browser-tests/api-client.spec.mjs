import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { expect, test } from '@playwright/test';

let fixture;
let api;
test.beforeAll(async () => {
  fixture = createServer(async (request, response) => {
    if (request.url === '/slow') return;
    const data = [];
    for await (const chunk of request) data.push(chunk);
    const path = new URL(request.url, 'http://localhost').pathname;
    response.setHeader('X-API-Fixture', 'system-notebook');
    if (path === '/xml') {
      response.setHeader('Content-Type', 'application/xml');
      response.end('<root><name>value</name></root>');
      return;
    }
    if (path === '/markup') {
      response.setHeader('Content-Type', 'text/html');
      response.end('<button id="unsafe-preview">Markup</button>');
      return;
    }
    if (path === '/long') {
      response.setHeader('Content-Type', 'text/plain');
      response.end('content'.repeat(520));
      return;
    }
    if (path.startsWith('/environment/')) {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({ route: request.url, authorization: request.headers.authorization,
        trace: request.headers['x-trace'], input: Buffer.concat(data).toString() }));
      return;
    }
    response.statusCode = Number(path.slice(1)) || 200;
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify({
      input: Buffer.concat(data).toString(), hasAuth: Boolean(request.headers.authorization), route: request.url,
    }));
  });
  fixture.listen(0, '127.0.0.1');
  await once(fixture, 'listening');
  api = `http://127.0.0.1:${fixture.address().port}`;
});
test.afterAll(async () => {
  fixture.closeAllConnections();
  await new Promise(resolve => fixture.close(resolve));
});

const requestUrl = page => page.getByRole('textbox', { name: 'Request URL' });
const send = page => page.getByRole('button', { name: 'Send', exact: true });
const currentStatus = page => page.locator('.api-status');
const bodyEditor = page => page.locator('.cm-content[aria-label="Request body"]');
const responseEditor = page => page.locator('.cm-content[aria-label="Response body"]');
const theme = page => page.getByRole('combobox', { name: 'Appearance' });

test('builds, formats, saves and reuses a REST request', async ({ page, request }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /API Client/ }).click();
  await expect(page).toHaveURL(/\/api-client$/);
  await expect(page.getByRole('heading', { name: 'API Client' })).toBeVisible();
  await theme(page).selectOption('light');
  const name = `API checks ${randomUUID()}`;
  await page.getByRole('button', { name: 'New collection' }).click();
  await page.getByRole('textbox', { name: 'Collection name' }).fill(name);
  await page.getByRole('button', { name: 'Create collection' }).click();
  await page.getByRole('button', { name: `New request in ${name}` }).click();
  await page.getByRole('textbox', { name: 'Request name' }).fill('Echo JSON');
  await page.getByRole('combobox', { name: 'HTTP method' }).selectOption('POST');
  await requestUrl(page).fill(api + '/201');
  await page.getByRole('button', { name: 'Add parameter' }).click();
  await page.getByRole('textbox', { name: 'Name of parameter 1' }).fill('sample');
  await page.getByRole('textbox', { name: 'Value of parameter 1' }).fill('one two');
  await page.getByRole('tab', { name: 'Headers' }).click();
  await page.getByRole('button', { name: 'Add header' }).click();
  await page.getByRole('textbox', { name: 'Name of header 1' }).fill('X-Trace');
  await page.getByRole('textbox', { name: 'Value of header 1' }).fill('private-trace');
  await page.getByRole('checkbox', { name: 'Keep header 1 private' }).check();
  await page.getByRole('tab', { name: 'Authorization' }).click();
  await page.getByRole('combobox', { name: 'Type', exact: true }).selectOption('bearer');
  await page.getByLabel('Token', { exact: true }).fill('session-test-token');
  await page.getByRole('tab', { name: 'Body' }).click();
  await page.getByLabel('Body type').selectOption('json');
  await bodyEditor(page).fill('{bad}');
  await page.getByRole('button', { name: 'Format body' }).click();
  await expect(page.getByRole('alert')).toHaveText(/Could not format this JSON/);
  await expect(bodyEditor(page)).toHaveText('{bad}');
  await bodyEditor(page).fill('{"input":1}');
  await page.getByRole('button', { name: 'Format body' }).click();
  await expect(bodyEditor(page)).toContainText('"input": 1');
  await send(page).click();
  await expect(currentStatus(page)).toHaveText('201 Created');
  await expect(responseEditor(page)).toContainText('"hasAuth": true');
  await expect(responseEditor(page)).toContainText('sample=one+two');
  await theme(page).selectOption('dark');
  await expect(currentStatus(page)).toHaveCSS('color', 'rgb(160, 230, 184)');
  await page.getByRole('tab', { name: 'Headers', exact: true }).last().click();
  await expect(page.getByRole('tabpanel', { name: 'Headers' })).toContainText('x-api-fixture');
  await page.getByRole('tab', { name: 'Raw' }).click();
  await expect(page.getByLabel('Raw response')).toContainText('"hasAuth":true');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Request saved.')).toBeVisible();
  const saved = page.getByRole('button', { name: 'POST Echo JSON' });
  await expect(saved).toBeVisible();

  await page.getByRole('button', { name: 'New request', exact: true }).click();
  await saved.click();
  await page.getByRole('tab', { name: 'Authorization' }).click();
  await expect(page.getByLabel('Token', { exact: true })).toHaveValue('session-test-token');
  const [download] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', { name: `Export ${name} collection` }).click(),
  ]);
  const path = await download.path();
  const exported = await readFile(path, 'utf8');
  expect(exported).toContain('Echo JSON');
  expect(exported).not.toMatch(/session-test-token|private-trace/);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import collection' }).click();
  await (await chooser).setFiles(path);
  await expect(page.getByText('Collection imported.')).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: new RegExp(name) }).first().click();
  await saved.click();
  await page.getByRole('tab', { name: 'Authorization' }).click();
  await expect(page.getByLabel('Token', { exact: true })).toHaveValue('');
  await requestUrl(page).fill(api + '/404');
  await page.getByRole('button', { name: 'New request', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Discard unsaved edits?' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(requestUrl(page)).toHaveValue(api + '/404');

  const list = await (await request.get('/api/api-client/collections')).json();
  const original = list.collections.find(item => item.name === name);
  const updated = await request.put(`/api/api-client/collections/${original.id}`, { data: { ...original, name: `${name} updated` } });
  expect(updated.ok()).toBeTruthy();
  // The two copies share a name, so advance both revisions before testing conflict recovery.
  for (const copy of list.collections.filter(item => item.name === name && item.id !== original.id)) {
    expect((await request.put(`/api/api-client/collections/${copy.id}`, { data: copy })).ok()).toBeTruthy();
  }
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('newer version');
  await expect(requestUrl(page)).toHaveValue(api + '/404');
  await page.getByRole('button', { name: 'Save a copy' }).click();
  await page.getByRole('dialog', { name: 'Save a copy' }).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Copy saved.')).toBeVisible();
  await page.getByRole('button', { name: 'Delete request' }).click();
  await page.getByRole('dialog', { name: 'Delete request' }).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Request name' })).toHaveValue('Untitled request');

  const remaining = await (await request.get('/api/api-client/collections')).json();
  for (const collection of remaining.collections.filter(item => item.name.startsWith(name))) {
    await request.delete(`/api/api-client/collections/${collection.id}`, { data: { revision: collection.revision } });
  }
});

test('uses accessible status colors and keeps long responses inside a narrow client', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/api-client');
  await expect(theme(page)).toHaveValue('system');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('#api-collections')).toBeHidden();
  await page.getByRole('button', { name: 'Collections', exact: true }).click();
  await expect(page.locator('#api-collections')).toBeVisible();
  await page.getByRole('button', { name: 'Collections', exact: true }).click();
  await requestUrl(page).press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(requestUrl(page)).toBeFocused();
  await expect(requestUrl(page)).toHaveCSS('outline-style', 'solid');

  const statuses = [[200, 'rgb(160, 230, 184)', 'rgb(21, 100, 59)'], [302, 'rgb(177, 214, 255)', 'rgb(25, 90, 153)'],
    [404, 'rgb(255, 218, 156)', 'rgb(128, 80, 20)'], [500, 'rgb(255, 184, 195)', 'rgb(150, 43, 58)']];
  for (const [code, dark, light] of statuses) {
    await theme(page).selectOption('dark');
    await requestUrl(page).fill(`${api}/${code}`);
    await send(page).click();
    await expect(currentStatus(page)).toHaveText(new RegExp(`^${code} `));
    await expect(currentStatus(page)).toHaveCSS('color', dark);
    await theme(page).selectOption('light');
    await expect(currentStatus(page)).toHaveCSS('color', light);
  }
  await theme(page).selectOption('system');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await requestUrl(page).fill(api + '/long?data=' + 'a'.repeat(1500));
  await send(page).click();
  await expect(responseEditor(page)).toContainText('contentcontent');
  expect(await page.locator('html').evaluate(element => element.scrollWidth)).toBe(320);
  await page.getByRole('tab', { name: 'Raw' }).click();
  expect(await page.locator('html').evaluate(element => element.scrollWidth)).toBe(320);
  await requestUrl(page).fill(api + '/markup');
  await send(page).click();
  await expect(responseEditor(page)).toContainText('<button id="unsafe-preview">');
  await expect(page.locator('#unsafe-preview')).toHaveCount(0);

  await page.getByRole('combobox', { name: 'HTTP method' }).selectOption('POST');
  await page.getByRole('tab', { name: 'Body' }).click();
  await page.getByLabel('Body type').selectOption('xml');
  await bodyEditor(page).fill('<x></y>');
  await page.getByRole('button', { name: 'Format body' }).click();
  await expect(page.getByRole('alert')).toContainText('Could not format this XML');
  await expect(bodyEditor(page)).toHaveText('<x></y>');
  await bodyEditor(page).fill('<x><y /></x>');
  await page.getByRole('button', { name: 'Format body' }).click();
  await expect(page.getByRole('button', { name: 'Format body' })).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await requestUrl(page).fill(api + '/xml');
  await send(page).click();
  await expect(responseEditor(page)).toContainText('<name>value</name>');
  await requestUrl(page).fill(api + '/slow');
  await send(page).click();
  await expect(page.getByText('Waiting for the API…')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByText('Request canceled.')).toBeVisible();
});

test('switches environments for a saved request and keeps private values in the open page', async ({ page, request }) => {
  const collectionName = `Environment checks ${randomUUID()}`;
  const collectionsPath = '/api/api-client/collections';
  const created = await request.post(collectionsPath, { data: { name: collectionName, requests: [] } });
  expect(created.ok()).toBeTruthy();
  const collectionPath = `${collectionsPath}/${(await created.json()).id}`;
  await page.goto('/api-client');
  const environment = page.getByRole('combobox', { name: 'Environment', exact: true });
  const manage = page.getByRole('button', { name: 'Manage environments' });
  const dialog = page.getByRole('dialog', { name: 'Manage environments' });
  async function addEnvironment(name, suffix) {
    await dialog.getByRole('button', { name: 'New environment' }).click();
    await dialog.getByLabel('Environment name').fill(name);
    const variables = [['baseUrl', `${api}/environment/${suffix}`], ['tenant', `${suffix} tenant`], ['token', `${suffix}-private`]];
    for (const [index, [key, value]] of variables.entries()) {
      await dialog.getByRole('button', { name: 'Add variable' }).click();
      await dialog.getByLabel(`Name of variable ${index + 1}`).fill(key);
      if (key === 'token') await dialog.getByRole('checkbox', { name: `Keep variable ${index + 1} private` }).check();
      await dialog.getByLabel(`Value of variable ${index + 1}`).fill(value);
    }
    await dialog.getByRole('button', { name: 'Save environment' }).click();
  }
  await expect(environment.locator('option:checked')).toHaveText('No environment');
  await manage.click();
  await addEnvironment('Development', 'dev');
  await addEnvironment('Production', 'prod');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(environment.locator('option:checked')).toHaveText('Development');

  await page.getByRole('textbox', { name: 'Request name' }).fill('Environment echo');
  await page.getByRole('combobox', { name: 'HTTP method' }).selectOption('POST');
  await requestUrl(page).fill('{{baseUrl}}');
  await page.getByRole('button', { name: 'Add parameter' }).click();
  await page.getByLabel('Name of parameter 1').fill('tenant');
  await page.getByLabel('Value of parameter 1').fill('{{tenant}}');
  await page.getByRole('button', { name: 'Add parameter' }).click();
  await page.getByLabel('Name of parameter 2').fill('ignored');
  await page.getByLabel('Value of parameter 2').fill('{{missing}}');
  await page.getByRole('checkbox', { name: 'Enable parameter 2' }).uncheck();
  await page.getByRole('tab', { name: 'Headers', exact: true }).click();
  await page.getByRole('button', { name: 'Add header' }).click();
  await page.getByLabel('Name of header 1').fill('Authorization');
  await page.getByLabel('Value of header 1').fill('Bearer {{token}}');
  await page.getByRole('button', { name: 'Add header' }).click();
  await page.getByLabel('Name of header 2').fill('X-Trace');
  await page.getByLabel('Value of header 2').fill('{{tenant}}');
  await page.getByRole('tab', { name: 'Body' }).click();
  await page.getByLabel('Body type').selectOption('json');
  await bodyEditor(page).fill('{"tenant":"{{tenant}}"}');

  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const saveDialog = page.getByRole('dialog', { name: 'Save request' });
  await saveDialog.getByRole('combobox', { name: 'Collection', exact: true }).selectOption({ label: collectionName });
  await saveDialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Request saved.')).toBeVisible();

  const exported = await (await request.get(`${collectionPath}/export`)).json();
  expect(exported.requests[0].headers[0].value).toBe('Bearer {{token}}');
  expect(JSON.stringify(exported)).not.toMatch(/dev-private|prod-private|prod tenant|dev tenant/);

  await page.getByRole('button', { name: 'New request', exact: true }).click();
  const saved = page.getByRole('button', { name: 'POST Environment echo' });
  await saved.click();
  for (const [label, suffix] of [['Development', 'dev'], ['Production', 'prod']]) {
    await environment.selectOption({ label });
    await send(page).click();
    await expect(responseEditor(page)).toContainText(`/environment/${suffix}?tenant=${suffix}+tenant`);
    await expect(responseEditor(page)).toContainText(`"authorization": "Bearer ${suffix}-private"`);
    await expect(responseEditor(page)).toContainText(`"trace": "${suffix} tenant"`);
    await expect(responseEditor(page)).toContainText(JSON.stringify(JSON.stringify({ tenant: `${suffix} tenant` })));
    await expect(requestUrl(page)).toHaveValue('{{baseUrl}}');
  }

  await page.reload();
  await expect(environment.locator('option:checked')).toHaveText('Production');
  await page.getByRole('button', { name: new RegExp(collectionName) }).click();
  await saved.click();
  let sent = 0;
  page.on('request', outgoing => { if (outgoing.url().endsWith('/api/api-client/send')) sent += 1; });
  await send(page).click();
  await expect(page.getByRole('alert')).toContainText('Enter a value for private variable {{token}}');
  expect(sent).toBe(0);
  await page.setViewportSize({ width: 320, height: 740 });
  await manage.click();
  await dialog.getByRole('button', { name: 'Edit Production environment' }).click();
  await expect(dialog.getByLabel('Value of variable 2')).toHaveValue('prod tenant');
  await expect(dialog.getByLabel('Value of variable 3')).toHaveAttribute('type', 'password');
  await expect(dialog.getByLabel('Value of variable 3')).toHaveValue('');
  expect(await dialog.evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(320);
  await dialog.getByLabel('Environment name').fill('Staging');
  await dialog.getByRole('button', { name: 'Remove variable 3' }).click();
  await dialog.getByRole('button', { name: 'Save environment' }).click();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await send(page).click();
  await expect(page.getByRole('alert')).toContainText('Variable {{token}} is missing');
  expect(sent).toBe(0);
  await manage.click();
  await dialog.getByRole('button', { name: 'Delete Staging environment' }).click();
  await expect(dialog).toContainText('Delete “Staging” and all its variables?');
  await dialog.getByRole('button', { name: 'Delete environment', exact: true }).click();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(environment.locator('option:checked')).toHaveText('No environment');
  await send(page).click();
  await expect(page.getByRole('alert')).toContainText('Select an environment to resolve {{baseUrl}}');
  expect(sent).toBe(0);
  await request.delete(collectionPath, { data: { revision: 2 } });
});
