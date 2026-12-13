import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyAccessToken } from '../src/auth/verifyAccess.js';
import { cfg, makeSigner } from './keys.js';

const signer = await makeSigner();
const other = await makeSigner(); // a different key with the same key id

test('a valid token gives the email, lower-cased', async () => {
  const token = await signer.sign({ email: 'Barista@Example.com' });
  assert.deepEqual(await verifyAccessToken(token, cfg, signer.keys), { email: 'barista@example.com' });
});

test('a token for another Access app is refused', async () => {
  const token = await signer.sign({ email: 'guest@example.com' }, { audience: 'some-other-app' });
  await assert.rejects(verifyAccessToken(token, cfg, signer.keys));
});

test('a token from another team is refused', async () => {
  const token = await signer.sign({ email: 'guest@example.com' }, { issuer: 'https://other-team.example.com' });
  await assert.rejects(verifyAccessToken(token, cfg, signer.keys));
});

test('an expired token is refused', async () => {
  const token = await signer.sign({ email: 'guest@example.com' }, { expiresIn: Math.floor(Date.now() / 1000) - 60 });
  await assert.rejects(verifyAccessToken(token, cfg, signer.keys));
});

test('a token signed with someone else\'s key is refused', async () => {
  const token = await other.sign({ email: 'guest@example.com' });
  await assert.rejects(verifyAccessToken(token, cfg, signer.keys));
});

test('a tampered token is refused', async () => {
  const token = await signer.sign({ email: 'guest@example.com' });
  const [h, , s] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ email: 'barista@example.com' })).toString('base64url');
  await assert.rejects(verifyAccessToken(`${h}.${forged}.${s}`, cfg, signer.keys));
});

test('a token with no email is refused', async () => {
  const token = await signer.sign({ sub: 'service-token' });
  await assert.rejects(verifyAccessToken(token, cfg, signer.keys), /no email claim/);
});

test('a token whose email is not an address is refused', async () => {
  const token = await signer.sign({ email: 'not-an-address' });
  await assert.rejects(verifyAccessToken(token, cfg, signer.keys), /no email claim/);
});
