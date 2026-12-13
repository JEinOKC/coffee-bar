import { test } from 'node:test';
import assert from 'node:assert/strict';
import { app } from './fixtures.js';

test('the same again: a new order with the same drinks, choices, name and note', async () => {
  const { call, order } = app();
  const first = await order('guest', {
    items: [{ drinkId: 'latte', choices: { milk: 'Oat', syrup: 'Vanilla' } }],
    forName: 'Sam',
    note: 'extra hot',
  });
  const again = await call('POST', `/api/orders/${first}/reorder`, 'guest');
  assert.equal(again.statusCode, 201);
  assert.notEqual(again.json.orderId, first);
  assert.equal(again.json.status, 'ordered');
  assert.equal(again.json.forName, 'Sam');
  assert.equal(again.json.note, 'extra hot');
  assert.deepEqual(again.json.items[0].choices, { milk: 'Oat', syrup: 'Vanilla' });
  assert.equal((await call('GET', '/api/queue', 'barista')).json.orders.length, 2);
});

test('the same again is checked against what is in stock now', async () => {
  const { call, order } = app();
  const first = await order('guest', { items: [{ drinkId: 'latte', choices: { milk: 'Oat', syrup: 'Vanilla' } }] });
  await call('PATCH', '/api/shelf/vanilla', 'barista', { level: 'out' });
  const res = await call('POST', `/api/orders/${first}/reorder`, 'guest');
  assert.equal(res.statusCode, 409);
  assert.deepEqual(res.json.out, ['Vanilla syrup']);
});

test('only the person who placed an order can order it again; to others it does not exist', async () => {
  const { call, order } = app();
  const first = await order('guest');
  assert.equal((await call('POST', `/api/orders/${first}/reorder`, 'guest2')).statusCode, 404);
  assert.equal((await call('POST', `/api/orders/${first}/reorder`, 'both')).statusCode, 404);
  assert.equal((await call('POST', '/api/orders/nope/reorder', 'guest')).statusCode, 404);
});

test('the same again keeps the ready email choice, and can turn it off', async () => {
  const { call, order } = app();
  const first = await order('guest', { items: [{ drinkId: 'latte' }], emailWhenReady: true });
  assert.equal((await call('POST', `/api/orders/${first}/reorder`, 'guest')).json.emailWhenReady, true);
  assert.equal((await call('POST', `/api/orders/${first}/reorder`, 'guest', { emailWhenReady: false })).json.emailWhenReady, undefined);
});
