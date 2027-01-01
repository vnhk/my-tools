import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../src/server.js';
import { createApiClient } from '../src/api-client.js';

const env = { MY_TOOLS_API_URL: 'http://localhost:8080', MY_TOOLS_TOKEN: 'test-token' };
const goalId = 'ae6ade44-e2fe-4e55-bdb3-3a442d01f654';
const exerciseId = '675d2504-5c2b-4af4-89fa-43d287ae7712';
const dates = { startDate: '2027-01-01', targetDate: '2027-12-31' };
const weight = { ...dates, direction: 'MAINTAIN', baselineKg: 77, targetKg: 75, upperKg: 79, status: 'PAUSED' };
const reps = { ...dates, exerciseId, metric: 'REPS', targetValue: 50, archived: true };

async function setup(t, respond) {
  const calls = [];
  const server = createServer(createApiClient(env, async (url, options) => {
    const call = { url, ...options, body: options.body && JSON.parse(options.body) };
    calls.push(call);
    return respond(call);
  }));
  const client = new Client({ name: 'goal-test', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  await client.connect(a);
  t.after(() => client.close());
  async function call(name, args, expectedError) {
    const result = await client.callTool({ name, arguments: args });
    const text = result.content[0].text;
    if (expectedError) {
      assert.equal(result.isError, true);
      assert.match(text, expectedError);
      return;
    }
    assert.ok(!result.isError, text);
    return JSON.parse(text);
  }
  return { calls, client, call };
}

test('discovery, separate goal pages and limited exercise lookup', async t => {
  const { call, calls, client } = await setup(t, () => Response.json({
    totalElements: 1, content: [{ id: exerciseId, name: 'Push-up', mode: 'REPS', notes: 'private' }],
  }));
  const tools = (await client.listTools()).tools.filter(tool => tool.name.includes('_health_'));
  assert.equal(tools.length, 6);
  for (const { name, annotations } of tools) {
    const read = /^(get|list)_/.test(name);
    assert.equal(annotations.readOnlyHint, read);
    assert.equal(annotations.destructiveHint, !read);
  }
  const pages = await call('list_health_goals', { page: 1, size: 5 });
  assert.deepEqual(Object.keys(pages), ['weight', 'performance']);
  assert.deepEqual(calls.map(c => c.url.pathname + c.url.search), [
    '/api/cook-book/health-goals?page=1&size=5', '/api/cook-book/performance-goals?page=1&size=5',
  ]);
  assert.deepEqual(Object.keys(await call('list_health_goals', { kind: 'weight' })), ['weight']);
  const exercises = await call('list_health_exercises', { filter: 'Push' });
  assert.deepEqual(exercises.content, [{ id: exerciseId, name: 'Push-up', mode: 'REPS' }]);
  assert.equal(calls.at(-1).url.pathname, '/api/cook-book/exercises');
  assert.equal(calls.at(-1).url.searchParams.get('filter'), 'Push');
  await call('list_health_goals', { size: 101 }, /size/);
  await call('get_health_goal', { kind: 'performance', goalId: '../other' }, /goalId/);
  assert.equal(calls.length, 4);
});

for (const [kind, path, fields] of [['weight', 'health-goals', weight], ['performance', 'performance-goals', reps]]) {
  test(kind + ' goal supports repeatable create, read, partial edit, clear and soft delete', async t => {
    let saved;
    const { call, calls } = await setup(t, ({ method, body }) => {
      if (method === 'DELETE') return new Response(null, { status: 204 });
      if (method === 'GET') return Response.json({ ...saved, owners: ['internal'] });
      saved = body;
      return Response.json(saved);
    });
    const create = { idempotencyKey: goalId, goal: { kind, ...fields } };
    const created = await call('create_health_goal', create);
    assert.deepEqual(created, { ...fields, id: goalId, operationId: goalId });
    assert.deepEqual(await call('create_health_goal', create), created);
    assert.equal(calls[0].url.pathname, '/api/cook-book/' + path);
    const ref = { goalId, kind };
    const { operationId } = await call('get_health_goal', ref);
    const updated = await call('update_health_goal', { ...ref, changes: { targetDate: null }, previousOperationId: operationId });
    assert.notEqual(updated.operationId, operationId);
    assert.deepEqual(updated, { ...created, operationId: updated.operationId, targetDate: null });
    assert.equal(calls.at(-1).headers['X-Previous-Operation'], operationId);
    assert.deepEqual(await call('delete_health_goal', { ...ref, previousOperationId: updated.operationId }), { success: true });
    assert.equal(calls.at(-1).headers['X-Previous-Operation'], updated.operationId);
    assert.equal(calls.at(-1).body, undefined);
    assert.deepEqual(calls.map(c => c.method), ['POST', 'POST', 'GET', 'GET', 'PUT', 'DELETE']);
    for (const c of calls.slice(2)) assert.equal(c.url.pathname, '/api/cook-book/' + path + '/' + goalId);
  });
}

test('measurement names, unassisted targets, timed distances and recurring totals', async t => {
  const { call } = await setup(t, ({ body }) => Response.json(body));
  for (const fields of [
    { metric: 'INCREASE', measurement: 'Custom circumference', targetValue: 30.5 },
    { metric: 'WORKOUT_TIME', cadence: 'YEAR', targetValue: 720000 },
    { metric: 'SPEED', exerciseId, targetValue: 30.5 },
    { metric: 'PACE', exerciseId, targetValue: 300 },
    { metric: 'DISTANCE', exerciseId, maxSeconds: 21600, targetValue: 100 },
    { metric: 'ASSISTANCE', exerciseId, repetitions: 4, targetValue: 0 },
    { metric: 'TOTAL_REPS', exerciseId, cadence: 'MONTH', targetValue: 250 },
    { metric: 'WORKOUTS', cadence: 'WEEK', targetValue: 3 },
    { metric: 'TRAINING_DAYS', cadence: 'WEEK', targetValue: 3 },
    { metric: 'TRAINING_DAYS', cadence: 'MONTH', targetValue: 31 },
    { metric: 'TRAINING_DAYS', cadence: 'YEAR', targetValue: 366 },
  ]) {
    const result = await call('create_health_goal', { idempotencyKey: goalId, goal: { kind: 'performance', ...dates, ...fields } });
    assert.deepEqual(result, { id: goalId, operationId: goalId, ...dates, ...fields, archived: false });
  }
});

test('rejects invalid goals, wrong fields, stale edits and missing versions without writing', async t => {
  const { call, calls } = await setup(t, () => Response.json({ ...reps, id: goalId, operationId: goalId }));
  for (const bad of [{ exerciseId: null }, { targetValue: 0 }, { targetValue: 1.1 }, { id: exerciseId },
    { metric: 'TRAINING_DAYS', exerciseId: null, targetValue: 3 },
    { metric: 'TRAINING_DAYS', cadence: 'WEEK', targetValue: 3 },
    { metric: 'TRAINING_DAYS', cadence: 'WEEK', exerciseId: null, targetValue: 8 },
    { metric: 'TRAINING_DAYS', cadence: 'MONTH', exerciseId: null, targetValue: 2.5 },
    { metric: 'TRAINING_DAYS', cadence: 'YEAR', exerciseId: null, targetValue: 367 },
    { metric: 'WORKOUT_TIME', exerciseId: null }, { metric: 'WORKOUT_TIME', cadence: 'WEEK' },
    { metric: 'WORKOUT_TIME', exerciseId: null, targetValue: 1.5, cadence: 'MONTH' },
    { metric: 'SPEED', exerciseId: null }, { metric: 'PACE', targetValue: 299.5 }, { metric: 'PACE', cadence: 'MONTH' },
    { metric: 'LOAD' }, { cadence: 'WEEK' }, { metric: 'TOTAL_REPS' }, { maxSeconds: 30 },
    { startDate: '2027-02-29' }, { targetDate: '2026-01-01' }, { measurement: 'Waist' }]) {
    await call('create_health_goal', { idempotencyKey: goalId, goal: { kind: 'performance', ...reps, ...bad } }, /./);
  }
  await call('create_health_goal', { idempotencyKey: goalId, goal: { ...weight, kind: 'weight', upperKg: 70 } }, /range/);
  const ref = { goalId, kind: 'performance' };
  await call('delete_health_goal', ref, /previousOperationId/);
  for (const changes of [{}, { owners: [] }, { operationId: exerciseId }, { baselineKg: 75 }, { exerciseId: null }]) {
    await call('update_health_goal', { ...ref, previousOperationId: goalId, changes }, /./);
  }
  await call('update_health_goal', { ...ref, previousOperationId: exerciseId, changes: { targetValue: 55 } }, /changed/);
  assert.ok(calls.every(c => c.method === 'GET'));
});

test('do not retry conflicts or accept an unexpected write receipt', async t => {
  const { call, calls } = await setup(t, ({ method }) => {
    if (method === 'GET') return Response.json({ ...reps, id: goalId, operationId: goalId });
    if (method === 'POST') return Response.json({ id: exerciseId, operationId: goalId });
    return new Response('private', { status: 409 });
  });
  const ref = { goalId, kind: 'performance', previousOperationId: goalId };
  await call('update_health_goal', { ...ref, changes: { targetValue: 51 } }, /HTTP 409/);
  await call('delete_health_goal', ref, /HTTP 409/);
  await call('create_health_goal', { idempotencyKey: goalId, goal: { ...reps, kind: 'performance' } }, /receipt/);
  assert.deepEqual(calls.map(c => c.method), ['GET', 'PUT', 'DELETE', 'POST']);
});

test('HTTP scope blocks unrelated data, exercise mutations, batch deletion and unsafe versions', async () => {
  let sent = 0;
  const api = createApiClient(env, async () => { sent++; return Response.json({}); });
  const path = 'performance-goals/' + goalId;
  const body = { id: goalId, operationId: goalId };
  for (const [resource, method, data, previousOperationId] of [
    ['workouts', 'GET'], ['health-goals/../other', 'GET'], ['exercises/starters', 'POST', body],
    ['exercises', 'POST', body], ['exercises/' + goalId, 'DELETE', undefined, goalId],
    ['health-goals', 'DELETE', undefined, goalId], [path, 'DELETE'], [path, 'DELETE', body, goalId],
    [path, 'PUT', body, goalId], [path, 'PUT', { ...body, id: exerciseId }, exerciseId], [path, 'PATCH', body, exerciseId],
  ]) {
    await assert.rejects(api(resource, { scope: 'cook-book', method, body: data, previousOperationId }), /approved goal/);
  }
  assert.equal(sent, 0);
});
