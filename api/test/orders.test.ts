import { test } from 'node:test';
import assert from 'node:assert/strict';
import { app } from './fixtures.js';

const latte = (choices: Record<string, string> = { milk: 'Oat' }) => ({ drinkId: 'latte', choices });

test('the whole loop: order, queue, claim, steps, ready, picked up', async () => {
  const { call } = app();

  const placed = await call('POST', '/api/orders', 'guest', { items: [latte({ milk: 'Oat', syrup: 'Vanilla' })], forName: 'Sam', note: 'extra hot' });
  assert.equal(placed.statusCode, 201);
  const id = placed.json.orderId;
  assert.equal(placed.headers.location, `/api/orders/${id}`);
  assert.equal(placed.json.status, 'ordered');
  assert.equal(placed.json.forName, 'Sam');
  assert.deepEqual(placed.json.items, [{ drinkId: 'latte', drinkName: 'Vanilla oat latte', choices: { milk: 'Oat', syrup: 'Vanilla' }, stepCount: 3 }]);

  const queue = await call('GET', '/api/queue', 'barista');
  assert.deepEqual(queue.json.orders.map((o: any) => o.orderId), [id]);

  const claimed = await call('POST', `/api/orders/${id}/claim`, 'barista');
  assert.equal(claimed.statusCode, 200);
  assert.equal(claimed.json.status, 'claimed');
  assert.equal(claimed.json.claimedByName, 'Barista One');
  assert.equal(claimed.json.claimedByMe, true);
  assert.deepEqual(claimed.json.currentStep, { item: 0, step: 0 });

  // The make view: the barista gets the recipe's steps with the order.
  const make = await call('GET', `/api/orders/${id}`, 'barista');
  assert.equal(make.json.recipes[0].steps[0].action, 'Grind the beans fine and tamp them level.');

  for (const step of [1, 2, 3]) {
    const res = await call('POST', `/api/orders/${id}/step`, 'barista', { item: 0, step });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json.currentStep, { item: 0, step });
  }

  // The guest follows along and sees who is making it and where they are.
  const status = await call('GET', `/api/orders/${id}`, 'guest');
  assert.equal(status.json.status, 'claimed');
  assert.equal(status.json.claimedByName, 'Barista One');
  assert.equal(status.json.recipes, undefined);

  assert.equal((await call('POST', `/api/orders/${id}/ready`, 'barista')).json.status, 'ready');
  assert.equal((await call('GET', '/api/orders/mine', 'guest')).json.orders[0].status, 'ready');

  const done = await call('POST', `/api/orders/${id}/picked-up`, 'barista');
  assert.equal(done.json.status, 'picked_up');
  assert.ok(done.json.readyAt && done.json.pickedUpAt && done.json.claimedAt);
  assert.deepEqual((await call('GET', '/api/queue', 'barista')).json.orders, []);
  assert.equal((await call('GET', '/api/orders/mine', 'guest')).json.orders[0].status, 'picked_up');
});

test('responses never carry email addresses', async () => {
  const { call, order } = app();
  const id = await order();
  await call('POST', `/api/orders/${id}/claim`, 'barista');
  for (const res of [await call('GET', `/api/orders/${id}`, 'guest'), await call('GET', '/api/queue', 'barista')]) {
    assert.doesNotMatch(res.body, /@example\.com/);
  }
});

test('placing: the name defaults to the person ordering, and unpicked choices use the in-stock default', async () => {
  const res = await app().call('POST', '/api/orders', 'guest', { items: [{ drinkId: 'latte' }] });
  assert.equal(res.statusCode, 201);
  assert.equal(res.json.forName, 'Guest One');
  assert.equal(res.json.placedByName, 'Guest One');
  // Whole milk is the drink's default but it is out, so the order gets oat.
  assert.deepEqual(res.json.items[0].choices, { milk: 'Oat', syrup: 'None' });
});

test('placing: a drink whose machine is out is refused with 409 naming it', async () => {
  const res = await app().call('POST', '/api/orders', 'guest', { items: [{ drinkId: 'drip' }] });
  assert.equal(res.statusCode, 409);
  assert.deepEqual(res.json.out, ['Drip coffee maker']);
});

test('placing: a choice that is out is refused with 409 naming it', async () => {
  const res = await app().call('POST', '/api/orders', 'guest', { items: [latte({ milk: 'Whole' })] });
  assert.equal(res.statusCode, 409);
  assert.deepEqual(res.json.out, ['Whole milk']);
});

test('placing: a group with nothing in stock is refused when not picked', async () => {
  const { store, call } = app();
  store.shelf.get('oat')!.level = 'out';
  const res = await call('POST', '/api/orders', 'guest', { items: [{ drinkId: 'latte' }] });
  assert.equal(res.statusCode, 409);
  assert.deepEqual(res.json.out, ['any milk for Vanilla oat latte']);
});

test('placing: several drinks in one order, and nothing is saved when one is out', async () => {
  const { store, call } = app();
  const ok = await call('POST', '/api/orders', 'guest', { items: [latte(), latte({ milk: 'Oat', syrup: 'Vanilla' })] });
  assert.equal(ok.json.items.length, 2);
  const bad = await call('POST', '/api/orders', 'guest', { items: [latte(), { drinkId: 'drip' }] });
  assert.equal(bad.statusCode, 409);
  assert.equal(store.orders.size, 1);
});

test('placing: bad requests get 400', async () => {
  const { call } = app();
  const bad = async (body: unknown) => (await call('POST', '/api/orders', 'guest', body)).statusCode;
  assert.equal(await bad(undefined), 400);
  assert.equal(await bad({}), 400);
  assert.equal(await bad({ items: [] }), 400);
  assert.equal(await bad({ items: Array(11).fill(latte()) }), 400);
  assert.equal(await bad({ items: [{}] }), 400);
  assert.equal(await bad({ items: [{ drinkId: 'nope' }] }), 400);
  assert.equal(await bad({ items: [latte({ size: 'Large' })] }), 400);
  assert.equal(await bad({ items: [latte({ milk: 'Goat' })] }), 400);
  assert.equal(await bad({ items: [{ drinkId: 'latte', choices: ['Oat'] }] }), 400);
  assert.equal(await bad({ items: [latte()], note: 'x'.repeat(281) }), 400);
  assert.equal(await bad({ items: [latte()], forName: 42 }), 400);
});

test('my orders: newest first, and only mine', async () => {
  const { call, order } = app();
  const first = await order('guest');
  await order('guest2');
  const second = await order('guest');
  const mine = await call('GET', '/api/orders/mine', 'guest');
  assert.deepEqual(mine.json.orders.map((o: any) => o.orderId), [second, first]);
  assert.ok(mine.json.orders.every((o: any) => o.mine));
});

test('one order: another guest gets 404, as if it did not exist', async () => {
  const { call, order } = app();
  const id = await order('guest');
  assert.equal((await call('GET', `/api/orders/${id}`, 'guest2')).statusCode, 404);
  assert.equal((await call('GET', '/api/orders/nope', 'guest')).statusCode, 404);
  assert.equal((await call('GET', `/api/orders/${id}`, 'guest')).statusCode, 200);
  assert.equal((await call('GET', `/api/orders/${id}`, 'barista2')).statusCode, 200);
});

test('polling: the queue and one order answer 304 until something changes', async () => {
  const { call, order } = app();
  const id = await order();
  const q1 = await call('GET', '/api/queue', 'barista');
  const etag = q1.headers.etag;
  assert.ok(etag);
  assert.equal((await call('GET', '/api/queue', 'barista', undefined, { 'If-None-Match': etag })).statusCode, 304);

  const o1 = await call('GET', `/api/orders/${id}`, 'guest');
  assert.equal((await call('GET', `/api/orders/${id}`, 'guest', undefined, { 'if-none-match': o1.headers.etag })).statusCode, 304);

  await call('POST', `/api/orders/${id}/claim`, 'barista');
  const q2 = await call('GET', '/api/queue', 'barista', undefined, { 'if-none-match': etag });
  assert.equal(q2.statusCode, 200);
  assert.notEqual(q2.headers.etag, etag);
  assert.equal((await call('GET', `/api/orders/${id}`, 'guest', undefined, { 'if-none-match': o1.headers.etag })).statusCode, 200);
});

test('the queue is oldest first', async () => {
  const { call, order } = app();
  const a = await order('guest');
  const b = await order('guest2');
  const c = await order('both');
  assert.deepEqual((await call('GET', '/api/queue', 'barista')).json.orders.map((o: any) => o.orderId), [a, b, c]);
});

test('claim: only the first claim wins; the second barista gets 409 with who has it', async () => {
  const { call, order } = app();
  const id = await order();
  const [one, two] = await Promise.all([
    call('POST', `/api/orders/${id}/claim`, 'barista'),
    call('POST', `/api/orders/${id}/claim`, 'barista2'),
  ]);
  assert.equal(one.statusCode, 200);
  assert.equal(two.statusCode, 409);
  assert.equal(two.json.claimedByName, 'Barista One');
  assert.equal((await call('POST', `/api/orders/${id}/claim`, 'barista')).statusCode, 409);
});

test('claim: a missing order is 404 and a cancelled one is 409', async () => {
  const { call, order } = app();
  assert.equal((await call('POST', '/api/orders/nope/claim', 'barista')).statusCode, 404);
  const id = await order();
  await call('POST', `/api/orders/${id}/cancel`, 'guest');
  const res = await call('POST', `/api/orders/${id}/claim`, 'barista');
  assert.equal(res.statusCode, 409);
  assert.equal(res.json.status, 'cancelled');
});

test('ready and picked up: only the barista who claimed it', async () => {
  const { call, order } = app();
  const id = await order();
  // Not claimed yet.
  assert.equal((await call('POST', `/api/orders/${id}/ready`, 'barista')).statusCode, 409);
  await call('POST', `/api/orders/${id}/claim`, 'barista');

  const other = await call('POST', `/api/orders/${id}/ready`, 'barista2');
  assert.equal(other.statusCode, 403);
  assert.equal(other.json.claimedByName, 'Barista One');
  assert.equal((await call('POST', `/api/orders/${id}/step`, 'barista2', { item: 0, step: 1 })).statusCode, 403);

  // Picked up must come after ready.
  assert.equal((await call('POST', `/api/orders/${id}/picked-up`, 'barista')).statusCode, 409);
  assert.equal((await call('POST', `/api/orders/${id}/ready`, 'barista')).statusCode, 200);
  assert.equal((await call('POST', `/api/orders/${id}/picked-up`, 'barista2')).statusCode, 403);
  assert.equal((await call('POST', `/api/orders/${id}/picked-up`, 'barista')).statusCode, 200);
  assert.equal((await call('POST', `/api/orders/${id}/picked-up`, 'barista')).statusCode, 409);
});

test('steps: out-of-range or malformed steps get 400, and steps stop once ready', async () => {
  const { call, order } = app();
  const id = await order();
  await call('POST', `/api/orders/${id}/claim`, 'barista');
  const step = async (body: unknown) => (await call('POST', `/api/orders/${id}/step`, 'barista', body)).statusCode;
  assert.equal(await step({ item: 0, step: 4 }), 400);
  assert.equal(await step({ item: 1, step: 0 }), 400);
  assert.equal(await step({ item: 0, step: -1 }), 400);
  assert.equal(await step({ item: 0, step: 'two' }), 400);
  assert.equal(await step({ step: 2 }), 200);
  await call('POST', `/api/orders/${id}/ready`, 'barista');
  assert.equal(await step({ item: 0, step: 3 }), 409);
});

test('cancel: whoever placed it or any barista, only before anyone claims it', async () => {
  const { call, order } = app();

  const mine = await order('guest');
  assert.equal((await call('POST', `/api/orders/${mine}/cancel`, 'guest2')).statusCode, 404);
  const cancelled = await call('POST', `/api/orders/${mine}/cancel`, 'guest');
  assert.equal(cancelled.statusCode, 200);
  assert.equal(cancelled.json.status, 'cancelled');
  assert.deepEqual((await call('GET', '/api/queue', 'barista')).json.orders, []);
  assert.equal((await call('POST', `/api/orders/${mine}/cancel`, 'guest')).statusCode, 409);

  const byBarista = await order('guest');
  assert.equal((await call('POST', `/api/orders/${byBarista}/cancel`, 'barista')).statusCode, 200);

  const claimed = await order('guest');
  await call('POST', `/api/orders/${claimed}/claim`, 'barista');
  const late = await call('POST', `/api/orders/${claimed}/cancel`, 'guest');
  assert.equal(late.statusCode, 409);
  assert.equal(late.json.claimedByName, 'Barista One');
});

test('every change bumps the version', async () => {
  const { store, call, order } = app();
  const id = await order();
  assert.equal(store.orders.get(id)!.version, 1);
  await call('POST', `/api/orders/${id}/claim`, 'barista');
  await call('POST', `/api/orders/${id}/step`, 'barista', { item: 0, step: 1 });
  assert.equal(store.orders.get(id)!.version, 3);
});
