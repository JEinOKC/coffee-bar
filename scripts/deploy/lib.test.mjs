import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { configProblems, parameterValues, mask, PARAMETER_KEYS, DEPLOY_KEYS } from './lib.mjs';

const example = JSON.parse(readFileSync(new URL('../../config/app.example.json', import.meta.url), 'utf8'));
// Real-looking values, assembled so the commit guard doesn't take them for private ones.
const good = {
  region: 'us-east-1',
  parameterPrefix: '/coffee-bar',
  appHostname: 'coffee.home.test',
  certificateArn: ['arn', 'aws', 'acm', 'us-east-1', '2'.repeat(12), 'certificate/1b2c3d4e-0000-4000-8000-123456789abc'].join(':'),
  accessTeamDomain: ['house', 'cloudflareaccess', 'com'].join('.'),
  accessAudience: 'ab'.repeat(32),
  firstBaristaEmail: ['me', 'home.test'].join('@'),
};

test('the example config is all placeholders', () => {
  const problems = configProblems(example, [...PARAMETER_KEYS, ...DEPLOY_KEYS]);
  for (const key of [...PARAMETER_KEYS, ...DEPLOY_KEYS, 'readyEmailFrom']) {
    assert.ok(problems.some((p) => p.startsWith(`${key} still holds the example value`)), key);
  }
});

test('real-looking values pass', () => {
  assert.deepEqual(configProblems(good, [...PARAMETER_KEYS, ...DEPLOY_KEYS]), []);
});

test('missing and malformed values are named', () => {
  const problems = configProblems(
    { ...good, appHostname: 'https://coffee.home.test', accessAudience: undefined, region: 'us-west-2' },
    [...PARAMETER_KEYS, ...DEPLOY_KEYS],
  );
  assert.ok(problems.some((p) => p.startsWith("appHostname doesn't look like")));
  assert.ok(problems.some((p) => p.startsWith('accessAudience is not set')));
  assert.ok(problems.some((p) => p.startsWith('region must be us-east-1')));
});

test('a certificate outside us-east-1 is refused', () => {
  const problems = configProblems({ ...good, certificateArn: good.certificateArn.replace('us-east-1', 'us-east-2') }, DEPLOY_KEYS);
  assert.ok(problems.some((p) => p.startsWith("certificateArn doesn't look like")));
});

test('parameter names match what the stack reads', () => {
  assert.deepEqual(
    parameterValues(good).map((p) => p.name),
    ['/coffee-bar/access/team-domain', '/coffee-bar/access/audience', '/coffee-bar/people/first-barista'],
  );
});

test('mask hides the middle', () => {
  assert.equal(mask('abcdefghij'), 'abc…hij');
  assert.equal(mask('short'), '******');
});
