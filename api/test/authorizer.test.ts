import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { APIGatewayRequestAuthorizerEventV2 } from 'aws-lambda';
import { authorize } from '../src/auth/authorizer.js';
import { verifyAccessToken } from '../src/auth/verifyAccess.js';
import { cfg, makeSigner } from './keys.js';

const signer = await makeSigner();
const verify = (token: string, c: typeof cfg) => verifyAccessToken(token, c, signer.keys);

const event = (headers: Record<string, string> = {}) =>
  ({ headers }) as unknown as APIGatewayRequestAuthorizerEventV2;

const denied = { isAuthorized: false, context: { email: '' } };

test('no Access header is denied without checking anything', async () => {
  let called = false;
  const result = await authorize(event(), cfg, async () => {
    called = true;
    return { email: 'x@example.com' };
  });
  assert.deepEqual(result, denied);
  assert.equal(called, false);
});

test('missing team domain or audience settings deny every request', async () => {
  const token = await signer.sign({ email: 'guest@example.com' });
  assert.deepEqual(await authorize(event({ 'cf-access-jwt-assertion': token }), { ...cfg, teamDomain: '' }, verify), denied);
  assert.deepEqual(await authorize(event({ 'cf-access-jwt-assertion': token }), { ...cfg, audience: '' }, verify), denied);
});

test('a valid token is let through with the email', async () => {
  const token = await signer.sign({ email: 'Guest@Example.com' });
  assert.deepEqual(await authorize(event({ 'cf-access-jwt-assertion': token }), cfg, verify), {
    isAuthorized: true,
    context: { email: 'guest@example.com' },
  });
});

test('a token that fails verification is denied', async () => {
  const token = await signer.sign({ email: 'guest@example.com' }, { audience: 'some-other-app' });
  assert.deepEqual(await authorize(event({ 'cf-access-jwt-assertion': token }), cfg, verify), denied);
});

test('a garbage token is denied', async () => {
  assert.deepEqual(await authorize(event({ 'cf-access-jwt-assertion': 'not.a.jwt' }), cfg, verify), denied);
});
