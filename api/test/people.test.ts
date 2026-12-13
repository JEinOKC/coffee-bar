import { test } from 'node:test';
import assert from 'node:assert/strict';
import { app } from './fixtures.js';

const enc = encodeURIComponent;

test('a barista sees the People list, sorted by name', async () => {
  const res = await app().call('GET', '/api/people', 'barista');
  assert.equal(res.statusCode, 200);
  assert.deepEqual(
    res.json.people.map((p: any) => p.name),
    ['Barista One', 'Barista Two', 'Both Roles', 'Guest One', 'Guest Two'],
  );
});

test('adding someone lets them in with the roles given; one person can hold both', async () => {
  const { call } = app();
  assert.equal((await call('GET', '/api/me', 'new@example.com')).statusCode, 403);
  const res = await call('PUT', `/api/people/${enc('New@Example.com')}`, 'barista', { name: 'New Person', roles: ['guest', 'barista'] });
  assert.equal(res.statusCode, 201);
  assert.deepEqual(res.json, { email: 'new@example.com', name: 'New Person', roles: ['barista', 'guest'] });
  assert.deepEqual((await call('GET', '/api/me', 'new@example.com')).json.roles, ['barista', 'guest']);
});

test('changing someone: a guest made a barista can work the queue', async () => {
  const { call } = app();
  assert.equal((await call('GET', '/api/queue', 'guest')).statusCode, 403);
  const res = await call('PUT', `/api/people/${enc('guest@example.com')}`, 'barista', { name: 'Guest One', roles: ['barista'] });
  assert.equal(res.statusCode, 200);
  assert.equal((await call('GET', '/api/queue', 'guest')).statusCode, 200);
  assert.equal((await call('POST', '/api/orders', 'guest', { items: [{ drinkId: 'latte' }] })).statusCode, 403);
});

test('people: names and roles are checked', async () => {
  const { call } = app();
  const put = (email: string, body: unknown) => call('PUT', `/api/people/${enc(email)}`, 'barista', body);
  assert.equal((await put('not-an-email', { name: 'X', roles: ['guest'] })).statusCode, 400);
  assert.equal((await put('x@example.com', { name: '', roles: ['guest'] })).statusCode, 400);
  assert.equal((await put('x@example.com', { name: 'X', roles: [] })).statusCode, 400);
  assert.equal((await put('x@example.com', { name: 'X', roles: ['adult'] })).statusCode, 400);
  assert.equal((await put('x@example.com', { name: 'X' })).statusCode, 400);
});

test('removing someone shuts them out', async () => {
  const { call } = app();
  assert.equal((await call('DELETE', `/api/people/${enc('guest2@example.com')}`, 'barista')).statusCode, 204);
  assert.equal((await call('GET', '/api/me', 'guest2@example.com')).statusCode, 403);
  assert.equal((await call('DELETE', `/api/people/${enc('guest2@example.com')}`, 'barista')).statusCode, 404);
});

test('the last barista can be neither removed nor made only a guest', async () => {
  const { call } = app();
  await call('DELETE', `/api/people/${enc('barista2@example.com')}`, 'barista');
  await call('PUT', `/api/people/${enc('both@example.com')}`, 'barista', { name: 'Both Roles', roles: ['guest'] });

  const remove = await call('DELETE', `/api/people/${enc('barista@example.com')}`, 'barista');
  assert.equal(remove.statusCode, 409);
  assert.match(remove.json.error, /at least one barista/);
  const demote = await call('PUT', `/api/people/${enc('barista@example.com')}`, 'barista', { name: 'Barista One', roles: ['guest'] });
  assert.equal(demote.statusCode, 409);

  // With a second barista, either can step down.
  await call('PUT', `/api/people/${enc('both@example.com')}`, 'barista', { name: 'Both Roles', roles: ['guest', 'barista'] });
  assert.equal((await call('DELETE', `/api/people/${enc('barista@example.com')}`, 'barista')).statusCode, 204);
});

test('the first barista fills an empty People list without locking themselves out', async () => {
  const { call } = app({ empty: true, firstBarista: 'first@example.com' });
  const res = await call('PUT', `/api/people/${enc('guest@example.com')}`, 'first@example.com', { name: 'Guest One', roles: ['guest'] });
  assert.equal(res.statusCode, 201);
  // They were put on the list first, so they still get in now it isn't empty.
  const me = await call('GET', '/api/me', 'first@example.com');
  assert.equal(me.statusCode, 200);
  assert.deepEqual(me.json.roles, ['barista', 'guest']);
  assert.equal((await call('GET', '/api/people', 'first@example.com')).json.people.length, 2);
});

test('the first barista cannot add themselves without the barista role', async () => {
  const { call } = app({ empty: true, firstBarista: 'first@example.com' });
  const res = await call('PUT', `/api/people/${enc('first@example.com')}`, 'first@example.com', { name: 'First', roles: ['guest'] });
  assert.equal(res.statusCode, 409);
});
