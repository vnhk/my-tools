import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fileURLToPath } from 'node:url';
import { createServer } from '../src/server.js';

test('MCP discovers tools, validates input and maps task discussion and status operations', async () => {
  const calls = [];
  const server = createServer(async (path, options) => {
    calls.push({ path, options });
    return { id: 'saved-task', ...options?.body };
  });
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  try {
    assert.equal((await client.listTools()).tools.length, 14);
    const taskId = 'ae6ade44-e2fe-4e55-bdb3-3a442d01f654';
    const idempotencyKey = '675d2504-5c2b-4af4-89fa-43d287ae7712';
    const created = await client.callTool({ name: 'create_task', arguments: { projectId: taskId, name: 'Test task' } });
    assert.equal(created.isError, undefined);
    assert.equal(calls[0].path, 'tasks');
    assert.equal(calls[0].options.method, 'POST');
    assert.equal(calls[0].options.body.status, 'Open');
    await client.callTool({ name: 'set_task_status', arguments: {
      taskId, status: 'Testing', reason: 'Implementation is ready for verification.',
      idempotencyKey: '18b12d59-e95b-4a1a-9631-fb15f4ac8810',
    } });
    assert.deepEqual(calls[1], { path: `tasks/${taskId}/status`, options: {
      method: 'POST', body: {
        status: 'Testing', reason: 'Implementation is ready for verification.',
        idempotencyKey: '18b12d59-e95b-4a1a-9631-fb15f4ac8810',
      },
    } });
    await client.callTool({ name: 'set_task_status', arguments: {
      taskId, status: 'Done', reason: 'Acceptance criteria verified.', idempotencyKey,
    } });
    assert.deepEqual(calls[2], { path: `tasks/${taskId}/status`, options: {
      method: 'POST', body: { status: 'Done', reason: 'Acceptance criteria verified.', idempotencyKey },
    } });
    await client.callTool({ name: 'add_task_comment', arguments: {
      taskId, body: 'Reviewed the release.', idempotencyKey,
    } });
    assert.deepEqual(calls[3], { path: `tasks/${taskId}/comments`, options: {
      method: 'POST', body: { body: 'Reviewed the release.', idempotencyKey },
    } });
    await client.callTool({ name: 'list_task_comments', arguments: { taskId } });
    assert.deepEqual(calls[4], { path: `tasks/${taskId}/comments`, options: undefined });
    const invalid = await client.callTool({ name: 'set_task_status', arguments: {
      taskId, status: 'Invalid', idempotencyKey,
    } });
    assert.equal(invalid.isError, true);
    const empty = await client.callTool({ name: 'update_task', arguments: { taskId, changes: {} } });
    assert.equal(empty.isError, true);
    const statusBypass = await client.callTool({ name: 'update_task', arguments: { taskId, changes: { status: 'Open' } } });
    assert.equal(statusBypass.isError, true);
    assert.equal(calls.length, 5);
    await client.callTool({ name: 'list_logs', arguments: {
      applicationName: ['frontend'], logLevel: ['WARN', 'ERROR'],
      timestamp_from: '2026-11-23T10:00:00', message: 'playback', className: 'Player',
    } });
    assert.deepEqual(calls[5], { path: '', options: { scope: 'logs', query: {
      page: 0, size: 20, sort: 'timestamp', direction: 'desc',
      applicationName: ['frontend'], logLevel: ['WARN', 'ERROR'],
      timestamp_from: '2026-11-23T10:00:00', message: 'playback', className: 'Player',
    } } });
    await client.callTool({ name: 'get_log_filter_values', arguments: { field: 'moduleName' } });
    assert.deepEqual(calls[6], { path: 'module-names', options: { scope: 'logs', query: {} } });
    await client.callTool({ name: 'list_log_trackers', arguments: { appName: 'backend', methodName: 'save' } });
    assert.equal(calls[7].path, 'trackers');
    assert.equal(calls[7].options.query.methodName, 'save');
    for (const args of [
      { size: 101 }, { logLevel: ['INVALID'] }, { timestamp_from: 'yesterday' },
      { timestamp_from: '2026-11-23T12:00:00', timestamp_to: '2026-11-23T10:00:00' },
    ]) {
      const result = await client.callTool({ name: 'list_logs', arguments: args });
      assert.equal(result.isError, true);
    }
    assert.equal(calls.length, 8);
  } finally {
    await client.close();
    await server.close();
  }
});

test('starts over stdio and advertises tools without contacting the backend', async () => {
  const client = new Client({ name: 'stdio-test', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL('../src/index.js', import.meta.url))],
    env: { MY_TOOLS_TOKEN: 'test-only-token', MY_TOOLS_API_URL: 'http://localhost:8080' },
    stderr: 'pipe',
  });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.ok(tools.some((tool) => tool.name === 'create_task'));
    assert.ok(tools.some((tool) => tool.name === 'create_project'));
    assert.ok(tools.some((tool) => tool.name === 'set_task_status'));
    assert.ok(tools.some((tool) => tool.name === 'add_task_comment'));
    assert.ok(tools.some((tool) => tool.name === 'list_task_comments'));
  } finally {
    await client.close();
  }
});

test('creates projects through MCP with validated codes and backend-compatible defaults', async () => {
  const calls = [];
  const server = createServer(async (path, options) => {
    calls.push({ path, options });
    return { id: 'project-id', ...options.body };
  });
  const client = new Client({ name: 'project-test', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  try {
    const invalid = await client.callTool({ name: 'create_project', arguments: { name: 'Test project' } });
    assert.equal(invalid.isError, true);
    const taskOnlyStatus = await client.callTool({ name: 'create_project', arguments: {
      name: 'Test project', number: 'TEST', status: 'Testing',
    } });
    assert.equal(taskOnlyStatus.isError, true);
    assert.equal(calls.length, 0);
    const created = await client.callTool({ name: 'create_project', arguments: { name: 'Test project', number: 'TEST' } });
    assert.equal(created.isError, undefined);
    assert.deepEqual(calls, [{ path: 'projects', options: { method: 'POST', body: {
      name: 'Test project', number: 'TEST', status: 'Open', priority: 'Medium',
    } } }]);
  } finally {
    await client.close();
    await server.close();
  }
});
