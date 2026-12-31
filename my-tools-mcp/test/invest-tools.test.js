import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../src/server.js';
import { createApiClient } from '../src/api-client.js';

const env = { MY_TOOLS_API_URL: 'http://localhost:8080', MY_TOOLS_TOKEN: 'test-token' };
const id = 'ae6ade44-e2fe-4e55-bdb3-3a442d01f654';

test('Invest Track exposes only scoped GET tools with bounded pages and validated identifiers', async t => {
  const calls = [];
  const server = createServer(createApiClient(env, async (url, options) => {
    calls.push({ url, options });
    if (url.pathname.endsWith('/preview')) return new Response(null, { status: 204 });
    if (url.pathname.endsWith('/snapshots')) return Response.json([{ id: 2 }, { id: 1 }]);
    return Response.json({ id });
  }));
  const client = new Client({ name: 'invest-test', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  await client.connect(a);
  t.after(() => client.close());
  const tools = (await client.listTools()).tools.filter(tool => /invest|budget|wallet/.test(tool.name));
  assert.equal(tools.length, 7);
  for (const { name, annotations } of tools) {
    assert.match(name, /^(get|list)_/);
    assert.equal(annotations.readOnlyHint, true);
    assert.equal(annotations.destructiveHint, false);
  }
  const call = (name, args) => client.callTool({ name, arguments: args });
  async function check(name, args, path) {
    const result = await call(name, args);
    assert.ok(!result.isError, result.content[0].text);
    const { url, options } = calls.at(-1);
    assert.equal(url.pathname, '/api/invest-track/' + path);
    assert.equal(options.method, 'GET');
    assert.equal(options.body, undefined);
    assert.equal(options.redirect, 'error');
    return JSON.parse(result.content[0].text);
  }
  for (const assetType of ['wallets', 'real-estate', 'vehicle', 'valuable']) {
    const args = { assetType, assetId: id };
    await check('list_invest_assets', { assetType, filter: 'name & category' }, assetType);
    assert.equal(calls.at(-1).url.searchParams.get('filter'), 'name & category');
    await check('get_invest_asset', args, assetType + '/' + id);
    await check('get_invest_asset_metrics', args, assetType + '/' + id + '/metrics');
    const page = await check('list_invest_asset_snapshots', { ...args, page: 1, size: 1 }, assetType + '/' + id + '/snapshots');
    assert.deepEqual(page.content, [{ id: 1 }]);
    assert.equal(page.totalElements, 2);
  }
  assert.equal(await check('get_wallet_snapshot_preview', { walletId: id }, 'wallets/' + id + '/auto-snapshot/preview'), null);
  await check('get_budget_entry', { entryId: id }, 'budget-entries/' + id);
  await check('list_budget_entries', {
    from: '2026-01-01', to: '2026-01-31', isRecurring: false, category: 'Food', entryType: 'Expense',
  }, 'budget-entries');
  assert.deepEqual(Object.fromEntries(calls.at(-1).url.searchParams), {
    page: '0', size: '20', entryDate_from: '2026-01-01', entryDate_to: '2026-01-31',
    category: 'Food', entryType: 'Expense', isRecurring: 'false',
  });
  const count = calls.length;
  for (const bad of [{ size: 101 }, { from: '2026-02-31' }, { from: '2026-02-01', to: '2026-01-31' }]) {
    assert.ok((await call('list_budget_entries', bad)).isError);
  }
  assert.ok((await call('get_budget_entry', { entryId: '../other' })).isError);
  assert.ok((await call('list_invest_assets', { assetType: 'wallets/../other' })).isError);
  assert.equal(calls.length, count);
});

test('HTTP client denies writes, request bodies and unlisted Invest Track routes before dispatch', async () => {
  let sent = 0;
  const api = createApiClient(env, async () => { sent++; return Response.json({}); });
  const scope = 'invest-track';
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    await assert.rejects(api('wallets', { scope, method }), /read-only/);
  }
  await assert.rejects(api('wallets', { scope, body: {} }), /read-only/);
  for (const path of ['wallets/../other', 'wallets/export', 'budget-entries/scan-receipt',
    'budget-entries/' + id + '/attachments', 'wallets/' + id + '/snapshots/export', 'vehicle/' + id + '/auto-snapshot/preview']) {
    await assert.rejects(api(path, { scope }), /read-only/);
  }
  assert.equal(sent, 0);
});
