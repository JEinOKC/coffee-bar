// DynamoStore against a stand-in client: checks the commands it sends, with no AWS account.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DeleteCommand, GetCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { DynamoStore, type DocClient } from '../src/dynamoStore.js';
import type { Drink, Order } from '../src/types.js';

function fake(answers: (cmd: any) => any = () => ({})) {
  const sent: any[] = [];
  const client: DocClient = {
    async send(cmd) {
      sent.push(cmd);
      const a = answers(cmd);
      if (a instanceof Error) throw a;
      return a;
    },
  };
  return { sent, store: new DynamoStore('test-table', client) };
}

const order: Order = {
  orderId: '01ORDER',
  placedBy: 'guest@example.com',
  placedByName: 'Guest',
  forName: 'Guest',
  items: [],
  status: 'ordered',
  createdAt: '2026-12-13T09:00:00.000Z',
  version: 1,
};

test('a new order is written with its queue and per-person keys, never over an existing one', async () => {
  const { sent, store } = fake();
  await store.createOrder(order);
  assert.ok(sent[0] instanceof PutCommand);
  const cmd = sent[0] as any;
  assert.equal(cmd.input.TableName, 'test-table');
  assert.equal(cmd.input.ConditionExpression, 'attribute_not_exists(PK)');
  assert.deepEqual(
    [cmd.input.Item.PK, cmd.input.Item.SK, cmd.input.Item.GSI1PK, cmd.input.Item.GSI1SK, cmd.input.Item.GSI2PK, cmd.input.Item.GSI2SK],
    ['ORDER#01ORDER', 'META', 'QUEUE', '2026-12-13T09:00:00.000Z#01ORDER', 'ORDERS#guest@example.com', '2026-12-13T09:00:00.000Z'],
  );
});

test('a claim is guarded on status and on nobody having claimed it, and bumps the version', async () => {
  const { sent, store } = fake(() => ({ Attributes: { PK: 'ORDER#01ORDER', SK: 'META', ...order, status: 'claimed', version: 2 } }));
  const result = await store.changeOrder('01ORDER', {
    from: ['ordered'],
    claimedBy: 'nobody',
    set: { status: 'claimed', claimedBy: 'barista@example.com' },
  });
  assert.ok(sent[0] instanceof UpdateCommand);
  const cmd = sent[0] as any;
  assert.deepEqual(cmd.input.Key, { PK: 'ORDER#01ORDER', SK: 'META' });
  assert.equal(cmd.input.ConditionExpression, 'attribute_exists(PK) AND #status IN (:from0) AND attribute_not_exists(claimedBy)');
  assert.match(cmd.input.UpdateExpression, /^SET #version = #version \+ :one, #s0 = :s0, #s1 = :s1$/);
  assert.equal(cmd.input.ExpressionAttributeValues[':from0'], 'ordered');
  assert.equal(result?.status, 'claimed');
  assert.equal((result as any).PK, undefined, 'keys are stripped');
});

test('a change by the claiming barista is guarded on claimedBy, and leaving the queue removes the index keys', async () => {
  const { sent, store } = fake(() => ({ Attributes: { ...order } }));
  await store.changeOrder('01ORDER', { from: ['ready'], claimedBy: 'barista@example.com', set: { status: 'picked_up' }, leaveQueue: true });
  const { input } = sent[0];
  assert.match(input.ConditionExpression, /claimedBy = :me$/);
  assert.equal(input.ExpressionAttributeValues[':me'], 'barista@example.com');
  assert.match(input.UpdateExpression, / REMOVE GSI1PK, GSI1SK$/);
});

test('a failed guard comes back as undefined; other errors are thrown', async () => {
  const lost = fake(() => Object.assign(new Error('nope'), { name: 'ConditionalCheckFailedException' }));
  assert.equal(await lost.store.changeOrder('01ORDER', { from: ['ordered'], set: {} }), undefined);
  const broken = fake(() => new Error('throttled'));
  await assert.rejects(broken.store.changeOrder('01ORDER', { from: ['ordered'], set: {} }), /throttled/);
});

test('a person\'s roles come back as a list even when stored as a set', async () => {
  const { store } = fake(() => ({ Item: { PK: 'PERSON#a@example.com', SK: 'PROFILE', email: 'a@example.com', name: 'A', roles: new Set(['barista', 'guest']) } }));
  assert.deepEqual(await store.getPerson('A@example.com'), { email: 'a@example.com', name: 'A', roles: ['barista', 'guest'] });
});

test('the queue is one Query on the queue index, oldest first, following pages', async () => {
  let page = 0;
  const { sent, store } = fake(() =>
    page++ === 0
      ? { Items: [{ ...order, orderId: 'a', GSI1PK: 'QUEUE' }], LastEvaluatedKey: { PK: 'x' } }
      : { Items: [{ ...order, orderId: 'b' }] },
  );
  const q = await store.listQueue();
  assert.deepEqual(q.map((o) => o.orderId), ['a', 'b']);
  assert.ok(sent[0] instanceof QueryCommand);
  assert.equal(sent[0].input.IndexName, 'GSI1');
  assert.equal(sent[0].input.ScanIndexForward, true);
  assert.deepEqual(sent[1].input.ExclusiveStartKey, { PK: 'x' });
});

test('my orders read the per-person index newest first, up to the limit', async () => {
  const { sent, store } = fake(() => ({ Items: [{ ...order }, { ...order }, { ...order }] }));
  assert.equal((await store.listOrdersBy('Guest@example.com', 2)).length, 2);
  assert.equal(sent[0].input.IndexName, 'GSI2');
  assert.equal(sent[0].input.ExpressionAttributeValues[':o'], 'ORDERS#guest@example.com');
  assert.equal(sent[0].input.ScanIndexForward, false);
});

test('one drink is one Query, split into steps, ingredients and choices in order', async () => {
  const { store } = fake(() => ({
    Items: [
      { PK: 'DRINK#d', SK: 'STEP#002', action: 'second' },
      { PK: 'DRINK#d', SK: 'META', name: 'D', category: 'hot', needs: [] },
      { PK: 'DRINK#d', SK: 'STEP#001', action: 'first' },
      { PK: 'DRINK#d', SK: 'ING#001', itemId: 'beans' },
      { PK: 'DRINK#d', SK: 'CHOICE#milk', group: 'milk', options: [] },
    ],
  }));
  const d = await store.getDrink('d');
  assert.equal(d?.drinkId, 'd');
  assert.deepEqual(d?.steps.map((s) => s.action), ['first', 'second']);
  assert.equal(d?.ingredients.length, 1);
  assert.equal(d?.choices[0].group, 'milk');
});

test('an order that is not there comes back undefined', async () => {
  const { sent, store } = fake(() => ({}));
  assert.equal(await store.getOrder('nope'), undefined);
  assert.ok(sent[0] instanceof GetCommand);
});

const drink: Drink = {
  drinkId: 'd',
  name: 'Mocha',
  category: 'espresso',
  needs: ['beans'],
  ingredients: [{ itemId: 'beans', amount: 18, units: 'g' }],
  steps: [{ action: 'first' }, { action: 'second' }],
  choices: [{ group: 'milk', options: [{ label: 'Oat', itemId: 'oat' }] }],
};

test('a new drink is one transaction: META guarded on not existing, then each row in order', async () => {
  const { sent, store } = fake(() => ({}));
  assert.equal(await store.saveDrink(drink, 'create'), true);
  assert.ok(sent[0] instanceof TransactWriteCommand);
  const items: any[] = (sent[0] as any).input.TransactItems;
  assert.equal(items[0].Put.ConditionExpression, 'attribute_not_exists(PK)');
  assert.deepEqual([items[0].Put.Item.GSI1PK, items[0].Put.Item.GSI1SK], ['DRINKS', 'espresso#mocha']);
  assert.equal(items[0].Put.Item.ingredients, undefined, 'rows are kept apart from META');
  assert.deepEqual(items.slice(1).map((i: any) => i.Put.Item.SK), ['ING#001', 'STEP#001', 'STEP#002', 'CHOICE#milk']);
});

test('replacing a drink deletes the rows it no longer has, in the same transaction', async () => {
  const { sent, store } = fake((cmd) =>
    cmd instanceof QueryCommand
      ? { Items: ['META', 'ING#001', 'ING#002', 'STEP#001', 'STEP#002', 'STEP#003', 'CHOICE#size'].map((SK) => ({ SK })) }
      : {},
  );
  assert.equal(await store.saveDrink(drink, 'replace'), true);
  const items = sent[1].input.TransactItems;
  assert.equal(items[0].Put.ConditionExpression, 'attribute_exists(PK)');
  assert.deepEqual(
    items.filter((i: any) => i.Delete).map((i: any) => i.Delete.Key.SK),
    ['ING#002', 'STEP#003', 'CHOICE#size'],
  );
});

test('a drink save that loses its condition comes back false', async () => {
  const { store } = fake(() =>
    Object.assign(new Error('cancelled'), { name: 'TransactionCanceledException', CancellationReasons: [{ Code: 'ConditionalCheckFailed' }] }),
  );
  assert.equal(await store.saveDrink(drink, 'create'), false);
});

test('deleting a drink removes every row it has, and is false when it is not there', async () => {
  const { sent, store } = fake((cmd) => (cmd instanceof QueryCommand ? { Items: [{ SK: 'META' }, { SK: 'STEP#001' }] } : {}));
  assert.equal(await store.deleteDrink('d'), true);
  assert.deepEqual(sent[1].input.TransactItems.map((i: any) => i.Delete.Key), [
    { PK: 'DRINK#d', SK: 'META' },
    { PK: 'DRINK#d', SK: 'STEP#001' },
  ]);
  const gone = fake(() => ({ Items: [] }));
  assert.equal(await gone.store.deleteDrink('d'), false);
  assert.equal(gone.sent.length, 1);
});

test('a shelf level change is one guarded update that returns the item', async () => {
  const { sent, store } = fake(() => ({ Attributes: { PK: 'SHELF', SK: 'ITEM#beans', name: 'Beans', kind: 'supply', level: 'low' } }));
  const item = await store.updateShelfItem('beans', { level: 'low', updatedBy: 'Barista One' });
  assert.deepEqual(sent[0].input.Key, { PK: 'SHELF', SK: 'ITEM#beans' });
  assert.equal(sent[0].input.ConditionExpression, 'attribute_exists(PK)');
  assert.equal(sent[0].input.UpdateExpression, 'SET #s0 = :s0, #s1 = :s1');
  assert.deepEqual(item, { name: 'Beans', kind: 'supply', level: 'low', itemId: 'beans' });
  const missing = fake(() => Object.assign(new Error('x'), { name: 'ConditionalCheckFailedException' }));
  assert.equal(await missing.store.updateShelfItem('nope', { level: 'out' }), undefined);
});

test('a new shelf item never overwrites one with the same id', async () => {
  const { sent, store } = fake(() => ({}));
  assert.equal(await store.createShelfItem({ itemId: 'i1', name: 'Cocoa', kind: 'supply', level: 'plenty' }), true);
  assert.deepEqual([sent[0].input.Item.PK, sent[0].input.Item.SK], ['SHELF', 'ITEM#i1']);
  assert.equal(sent[0].input.ConditionExpression, 'attribute_not_exists(PK)');
});

test('people are written with a set of roles and the name index, and deleted only if there', async () => {
  const { sent, store } = fake(() => ({}));
  await store.putPerson({ email: 'New@Example.com', name: 'New Person', roles: ['barista', 'guest'] });
  const item = sent[0].input.Item;
  assert.deepEqual([item.PK, item.SK, item.GSI1PK, item.GSI1SK, item.email], ['PERSON#new@example.com', 'PROFILE', 'PEOPLE', 'new person', 'new@example.com']);
  assert.deepEqual(item.roles, new Set(['barista', 'guest']));

  await store.deletePerson('new@example.com');
  assert.ok(sent[1] instanceof DeleteCommand);
  assert.equal(sent[1].input.ConditionExpression, 'attribute_exists(PK)');
  const gone = fake(() => Object.assign(new Error('x'), { name: 'ConditionalCheckFailedException' }));
  assert.equal(await gone.store.deletePerson('x@example.com'), false);
});

test('the People list is one Query on the name index', async () => {
  const { sent, store } = fake(() => ({ Items: [{ PK: 'PERSON#a@example.com', email: 'a@example.com', name: 'A', roles: new Set(['guest']) }] }));
  assert.deepEqual(await store.listPeople(), [{ email: 'a@example.com', name: 'A', roles: ['guest'] }]);
  assert.equal(sent[0].input.IndexName, 'GSI1');
  assert.equal(sent[0].input.ExpressionAttributeValues[':p'], 'PEOPLE');
});
