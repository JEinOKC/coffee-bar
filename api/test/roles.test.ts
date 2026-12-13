import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routes } from '../src/routes.js';
import { app } from './fixtures.js';

const sample = (path: string) => path.replace('{email}', 'guest@example.com').replace(/\{[^}]+\}/g, 'x');

test('a guest is refused every barista route with 403', async () => {
  const { call } = app();
  const baristaOnly = routes.filter((r) => r.access === 'barista' || r.access === 'claiming-barista');
  assert.ok(baristaOnly.length >= 15);
  for (const r of baristaOnly) {
    const res = await call(r.method, sample(r.path), 'guest', {});
    assert.equal(res.statusCode, 403, `${r.method} ${r.path}`);
    assert.match(res.json.error, /barista role/);
  }
});

test('a barista without the guest role is refused the guest routes with 403', async () => {
  const { call } = app();
  for (const r of routes.filter((r) => r.access === 'guest')) {
    const res = await call(r.method, sample(r.path), 'barista', {});
    assert.equal(res.statusCode, 403, `${r.method} ${r.path}`);
    assert.match(res.json.error, /guest role/);
  }
});

test('nobody off the People list gets past any route', async () => {
  const { call } = app();
  for (const r of routes) {
    assert.equal((await call(r.method, sample(r.path), 'stranger@example.com', {})).statusCode, 403, `${r.method} ${r.path}`);
  }
});

test('someone with both roles can order and work the queue, even their own order', async () => {
  const { call, order } = app();
  const id = await order('both');
  assert.equal((await call('GET', '/api/queue', 'both')).statusCode, 200);
  assert.equal((await call('POST', `/api/orders/${id}/claim`, 'both')).statusCode, 200);
  assert.equal((await call('POST', `/api/orders/${id}/ready`, 'both')).statusCode, 200);
});

test('a guest is refused claiming, marking ready and picking up a real order', async () => {
  const { call, order } = app();
  const id = await order('guest');
  for (const action of ['claim', 'step', 'ready', 'picked-up']) {
    assert.equal((await call('POST', `/api/orders/${id}/${action}`, 'guest', { item: 0, step: 1 })).statusCode, 403, action);
  }
  assert.equal((await call('GET', '/api/queue', 'guest')).statusCode, 403);
});

test('/api/me shows each person their own roles', async () => {
  const { call } = app();
  assert.deepEqual((await call('GET', '/api/me', 'both')).json, {
    email: 'both@example.com',
    name: 'Both Roles',
    roles: ['barista', 'guest'],
    features: { readyEmail: true, photos: true },
  });
});

test('/api/me says when the ready email and photo uploads are switched off', async () => {
  const { call } = app({ mailer: null, photos: null });
  assert.deepEqual((await call('GET', '/api/me', 'guest')).json.features, { readyEmail: false, photos: false });
});
