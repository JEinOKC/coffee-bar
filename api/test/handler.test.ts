import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findRoute, handlers } from '../src/app.js';
import { routes } from '../src/routes.js';
import { app } from './fixtures.js';

test('a request with no signed-in email gets 401', async () => {
  const { call } = app();
  assert.equal((await call('GET', '/api/me', null)).statusCode, 401);
  assert.equal((await call('GET', '/api/me', '')).statusCode, 401);
});

test('an unknown path, or a known path with the wrong method, gets 404', async () => {
  const { call } = app();
  assert.equal((await call('GET', '/api/nope', 'guest')).statusCode, 404);
  assert.equal((await call('PATCH', '/api/me', 'guest')).statusCode, 404);
  assert.equal((await call('GET', '/api/drinks/abc/extra', 'guest')).statusCode, 404);
});

test('literal paths win over {param} routes, and params are decoded', () => {
  assert.equal(findRoute('GET', '/api/orders/mine')?.route.path, '/api/orders/mine');
  assert.deepEqual(findRoute('GET', '/api/orders/o-123')?.params, { orderId: 'o-123' });
  assert.deepEqual(findRoute('PUT', '/api/people/guest%40example.com')?.params, { email: 'guest@example.com' });
});

test('someone signed in to Cloudflare but not on the People list gets 403', async () => {
  const res = await app().call('GET', '/api/me', 'stranger@example.com');
  assert.equal(res.statusCode, 403);
  assert.match(res.json.error, /People list/);
});

test('the first barista is let in as barista and guest while the People list is empty', async () => {
  const { call } = app({ empty: true, firstBarista: 'First@Example.com' });
  const res = await call('GET', '/api/me', 'first@example.com');
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json.roles, ['barista', 'guest']);
  assert.equal((await call('GET', '/api/me', 'someone@example.com')).statusCode, 403);
});

test('the first-barista setting stops counting once anyone is on the People list', async () => {
  const { call } = app({ firstBarista: 'first@example.com' });
  assert.equal((await call('GET', '/api/me', 'first@example.com')).statusCode, 403);
});

test('emails are matched case-insensitively', async () => {
  const res = await app().call('GET', '/api/me', 'Guest@Example.COM');
  assert.equal(res.statusCode, 200);
  assert.equal(res.json.email, 'guest@example.com');
});

test('every route in routes.ts has a handler, and every handler a route', () => {
  const listed = routes.map((r) => `${r.method} ${r.path}`).sort();
  assert.deepEqual(Object.keys(handlers).sort(), listed);
  assert.equal(listed.length, 27);
});

test('answers are never cached', async () => {
  const res = await app().call('GET', '/api/shelf', 'barista');
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
});

test('a body that is not JSON gets 400', async () => {
  const res = await app().call('POST', '/api/orders', 'guest', '{not json');
  assert.equal(res.statusCode, 400);
});

test('a failure in the data layer gets 500 without details', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { store, call } = app();
  store.listQueue = async () => {
    throw new Error('table is on fire');
  };
  const res = await call('GET', '/api/queue', 'barista');
  assert.equal(res.statusCode, 500);
  assert.doesNotMatch(res.body, /fire/);
});
