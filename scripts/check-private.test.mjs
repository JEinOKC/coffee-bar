// Tests for the commit guard. Run with: node --test scripts/
// Every value that the guard should block is built at runtime, so this file
// itself passes the guard.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, copyFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanText, buildRules } from './check-private.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..');
const fakeAccount = '2109' + '8765' + '4321';
const fakeEmail = 'someone' + '@' + 'private-mail' + '.test';
const fakeDomain = 'my-house' + '.lan' + 'd';
const fakeTeam = 'quiet-river-12' + '.cloudflare' + 'access.com';

function rulesFrom(values) {
  return buildRules('/nonexistent', { PRIVATE_VALUES: values.join('\n') });
}

test('placeholders pass', () => {
  const text = [
    'account 123456789012',
    'arn:aws:iam::123456789012:role/example',
    'arn:aws:iam::aws:policy/AWSLambdaBasicExecutionRole',
    'barista@example.com',
    'your-team.cloudflareaccess.com',
    '"jose": "^5.9.6"',
  ].join('\n');
  assert.deepEqual(scanText('t', text, rulesFrom([])), []);
});

test('generic rules block real-looking values', () => {
  const text = [
    `account ${fakeAccount}`,
    'arn' + `:aws:dynamodb:us-east-1:${fakeAccount}:table/x`,
    fakeEmail,
    fakeTeam,
  ].join('\n');
  const rules = scanText('t', text, rulesFrom([])).map((f) => f.rule);
  assert.ok(rules.includes('AWS account ID (12 digits)'));
  assert.ok(rules.includes('AWS ARN'));
  assert.ok(rules.includes('email address'));
  assert.ok(rules.includes('Cloudflare Access team domain'));
});

test('private values match: words whole and case-insensitive, others anywhere', () => {
  const rules = rulesFrom(['Robin', fakeDomain]);
  assert.equal(scanText('t', 'made by ROBIN', rules).length, 1);
  assert.equal(scanText('t', 'robinhood', rules).length, 0);
  assert.equal(scanText('t', `https://coffee.${fakeDomain.toUpperCase()}/`, rules).length, 1);
});

test('the pre-commit hook refuses a staged file with a blocked value', () => {
  const dir = mkdtempSync(join(tmpdir(), 'guard-'));
  try {
    const run = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' });
    run('init', '-q');
    run('config', 'user.name', 'Test');
    run('config', 'user.email', 'test@example.com');
    mkdirSync(join(dir, 'scripts'));
    mkdirSync(join(dir, '.githooks'));
    copyFileSync(join(repo, 'scripts', 'check-private.mjs'), join(dir, 'scripts', 'check-private.mjs'));
    for (const h of ['pre-commit', 'commit-msg']) {
      copyFileSync(join(repo, '.githooks', h), join(dir, '.githooks', h));
      chmodSync(join(dir, '.githooks', h), 0o755);
    }
    run('config', 'core.hooksPath', '.githooks');
    writeFileSync(join(dir, '.private-values'), `Robin\n${fakeDomain}\n`);
    writeFileSync(join(dir, '.gitignore'), '.private-values\n');

    writeFileSync(join(dir, 'ok.txt'), 'hosted at app.example.com\n');
    run('add', '.');
    assert.equal(spawnSync('git', ['commit', '-qm', 'clean commit'], { cwd: dir }).status, 0);

    writeFileSync(join(dir, 'leak.txt'), `hosted at coffee.${fakeDomain}\n`);
    run('add', 'leak.txt');
    const blocked = spawnSync('git', ['commit', '-qm', 'leaky commit'], { cwd: dir });
    assert.notEqual(blocked.status, 0);
    assert.match(blocked.stderr.toString(), /leak\.txt:1 {2}private value/);

    run('reset', '-q', 'leak.txt');
    writeFileSync(join(dir, 'ok2.txt'), 'fine\n');
    run('add', 'ok2.txt');
    const badMsg = spawnSync('git', ['commit', '-qm', 'thanks Robin'], { cwd: dir });
    assert.notEqual(badMsg.status, 0);
    assert.match(badMsg.stderr.toString(), /commit message:1/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
