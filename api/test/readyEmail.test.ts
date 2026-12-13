import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SendEmailCommand } from '@aws-sdk/client-sesv2';
import { readyEmail, SesMailer } from '../src/mailer.js';
import type { Order } from '../src/types.js';
import { app, FakeMailer } from './fixtures.js';

const latte = { drinkId: 'latte', choices: { milk: 'Oat' } };

async function claimAndReady(call: ReturnType<typeof app>['call'], id: string) {
  await call('POST', `/api/orders/${id}/claim`, 'barista');
  return call('POST', `/api/orders/${id}/ready`, 'barista');
}

test('the ready email goes to the person who ordered, once, when they asked for it', async () => {
  const { call, order, mailer } = app();
  const id = await order('guest', { items: [latte], forName: 'Sam', emailWhenReady: true });
  assert.equal(mailer!.sent.length, 0, 'nothing is sent when the order is placed');

  const res = await claimAndReady(call, id);
  assert.equal(res.statusCode, 200);
  assert.equal(res.json.status, 'ready');
  assert.equal(res.json.readyEmail, 'sent');
  assert.deepEqual(mailer!.sent.map((m) => m.to), ['guest@example.com']);
  assert.equal(mailer!.sent[0].subject, "Sam's Vanilla oat latte is ready");
  assert.match(mailer!.sent[0].text, /Barista One made it/);
  assert.doesNotMatch(res.body, /@example\.com/, 'the answer still carries no email address');

  // Marking ready again is refused and sends nothing more.
  assert.equal((await call('POST', `/api/orders/${id}/ready`, 'barista')).statusCode, 409);
  assert.equal(mailer!.sent.length, 1);
});

test('no email unless the person asked for one', async () => {
  const { call, order, mailer } = app();
  const res = await claimAndReady(call, await order());
  assert.equal(res.json.readyEmail, undefined);
  assert.equal(mailer!.sent.length, 0);
});

test('when the email fails the order is still ready, and the answer says the email failed', async (t) => {
  t.mock.method(console, 'error', () => {});
  const mailer = new FakeMailer();
  const { call, order } = app({ mailer });
  const id = await order('guest', { items: [latte], emailWhenReady: true });
  mailer.fail = true;
  const res = await claimAndReady(call, id);
  assert.equal(res.statusCode, 200);
  assert.equal(res.json.status, 'ready');
  assert.equal(res.json.readyEmail, 'failed');
});

test('asking for the email when it is switched off is refused', async () => {
  const res = await app({ mailer: null }).call('POST', '/api/orders', 'guest', { items: [latte], emailWhenReady: true });
  assert.equal(res.statusCode, 400);
  assert.match(res.json.error, /not set up/);
  const bad = await app().call('POST', '/api/orders', 'guest', { items: [latte], emailWhenReady: 'yes' });
  assert.equal(bad.statusCode, 400);
});

test('the email wording: own order, someone else\'s, and several drinks', () => {
  const base: Order = {
    orderId: 'o1',
    placedBy: 'guest@example.com',
    placedByName: 'Guest One',
    forName: 'Guest One',
    items: [{ drinkId: 'latte', drinkName: 'Latte', choices: {}, stepCount: 1 }],
    status: 'ready',
    createdAt: '2026-12-13T09:00:00Z',
    version: 3,
  };
  assert.equal(readyEmail(base).subject, 'Your Latte is ready');
  assert.equal(readyEmail({ ...base, forName: 'Sam' }).subject, "Sam's Latte is ready");
  const two = readyEmail({ ...base, items: [...base.items, { ...base.items[0], drinkName: 'Mocha' }] });
  assert.equal(two.subject, 'Your 2 drinks are ready');
  assert.match(two.text, /Latte, Mocha/);
});

test('SesMailer sends one plain-text message from the set address', async () => {
  const sent: any[] = [];
  const mailer = new SesMailer('coffee@example.com', { send: async (c) => void sent.push(c) });
  await mailer.send({ to: 'guest@example.com', subject: 'Ready', text: 'Come get it' });
  assert.ok(sent[0] instanceof SendEmailCommand);
  const input = (sent[0] as any).input;
  assert.equal(input.FromEmailAddress, 'coffee@example.com');
  assert.deepEqual(input.Destination, { ToAddresses: ['guest@example.com'] });
  assert.equal(input.Content.Simple.Body.Text.Data, 'Come get it');
});
