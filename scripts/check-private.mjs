#!/usr/bin/env node
// Commit guard: blocks private values from reaching this public repository.
//
//   node scripts/check-private.mjs --staged          files staged for commit (pre-commit hook)
//   node scripts/check-private.mjs --message <file>  a commit message (commit-msg hook)
//   node scripts/check-private.mjs --all             every tracked file (CI)
//   node scripts/check-private.mjs <file> ...        the given files
//
// Private values come from .private-values at the repo root (git-ignored, one per
// line) and from the PRIVATE_VALUES environment variable (newline-separated, for CI).
// Generic rules (AWS account IDs, ARNs, emails, Access team domains, access keys)
// run whether or not any private values are configured.
// Uses Node built-ins only, so it runs before `npm install`.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLACEHOLDER_ACCOUNT_IDS = new Set(['123456789012', '000000000000', '111111111111']);
const ALLOWED_EMAILS = new Set(['noreply@anthropic.com']); // Co-Authored-By trailer
const ALLOWED_EMAIL_DOMAIN = /(^|\.)example\.(com|org|net)$/i;
const ALLOWED_TEAM_DOMAINS = new Set(['your-team.cloudflareaccess.com']);

const GENERIC_RULES = [
  {
    name: 'AWS account ID (12 digits)',
    re: /(?<![\w.])\d{12}(?![\w])/g,
    allow: (m) => PLACEHOLDER_ACCOUNT_IDS.has(m),
  },
  {
    name: 'AWS ARN',
    re: /arn:aws[\w-]*:[^\s"'`,)]*/g,
    // Allow ARNs that only hold the placeholder account or are AWS-managed.
    allow: (m) => /:123456789012:/.test(m) || /^arn:aws[\w-]*:iam::aws:/.test(m),
  },
  {
    name: 'email address',
    re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g,
    allow: (m) => ALLOWED_EMAILS.has(m.toLowerCase()) || ALLOWED_EMAIL_DOMAIN.test(m.split('@')[1]),
  },
  {
    name: 'Cloudflare Access team domain',
    re: /[a-z0-9-]+\.cloudflareaccess\.com/gi,
    allow: (m) => ALLOWED_TEAM_DOMAINS.has(m.toLowerCase()),
  },
  {
    name: 'Cloudflare Access audience tag (64 hex)',
    re: /(?<![\w])[a-f0-9]{64}(?![\w])/gi,
    allow: (m) => /^0+$/.test(m),
  },
  {
    name: 'AWS access key ID',
    re: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
    allow: () => false,
  },
];

function git(args, opts = {}) {
  return execFileSync('git', args, { maxBuffer: 64 * 1024 * 1024, ...opts });
}

function repoRoot() {
  try {
    return git(['rev-parse', '--show-toplevel']).toString().trim();
  } catch {
    return process.cwd();
  }
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function loadPrivateRules(root, env = process.env) {
  const lines = [];
  const file = join(root, '.private-values');
  if (existsSync(file)) lines.push(...readFileSync(file, 'utf8').split(/\r?\n/));
  if (env.PRIVATE_VALUES) lines.push(...env.PRIVATE_VALUES.split(/\r?\n/));
  const values = [...new Set(lines.map((l) => l.trim()).filter((l) => l && !l.startsWith('#')))];
  return values
    .filter((v) => {
      if (v.length < 3) {
        console.error(`check-private: skipping a value shorter than 3 characters`);
        return false;
      }
      return true;
    })
    .map((v) => ({
      name: 'private value from .private-values',
      re: /^\w+$/.test(v) ? new RegExp(`\\b${escapeRe(v)}\\b`, 'gi') : new RegExp(escapeRe(v), 'gi'),
      allow: () => false,
      secret: true,
    }));
}

export function buildRules(root, env = process.env) {
  return [...GENERIC_RULES, ...loadPrivateRules(root, env)];
}

function mask(s) {
  return s.length <= 4 ? '****' : `${s.slice(0, 2)}${'*'.repeat(Math.min(s.length - 2, 12))}`;
}

export function scanText(label, text, rules) {
  const findings = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    for (const rule of rules) {
      rule.re.lastIndex = 0;
      for (const m of line.matchAll(rule.re)) {
        if (rule.allow(m[0])) continue;
        findings.push({ where: `${label}:${i + 1}`, rule: rule.name, match: mask(m[0]) });
      }
    }
  });
  return findings;
}

function isBinary(buf) {
  return buf.subarray(0, 8000).includes(0);
}

function stagedFiles() {
  const out = git(['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR']).toString();
  return out.split('\0').filter(Boolean);
}

function trackedFiles() {
  return git(['ls-files', '-z']).toString().split('\0').filter(Boolean);
}

function main(argv) {
  const root = repoRoot();
  const rules = buildRules(root);
  const privateCount = rules.filter((r) => r.secret).length;
  const findings = [];
  const skipped = [];

  const scanBuffer = (label, buf) => {
    if (isBinary(buf)) {
      skipped.push(label);
      return;
    }
    findings.push(...scanText(label, buf.toString('utf8'), rules));
  };

  if (argv[0] === '--message') {
    scanBuffer('commit message', readFileSync(argv[1]));
  } else if (argv[0] === '--staged') {
    for (const f of stagedFiles()) {
      findings.push(...scanText(`${f} (path)`, f, rules));
      scanBuffer(f, git(['show', `:${f}`], { cwd: root }));
    }
  } else if (argv[0] === '--all') {
    for (const f of trackedFiles()) {
      findings.push(...scanText(`${f} (path)`, f, rules));
      scanBuffer(f, readFileSync(join(root, f)));
    }
  } else if (argv.length) {
    for (const f of argv) scanBuffer(f, readFileSync(f));
  } else {
    console.error('usage: check-private.mjs --staged | --all | --message <file> | <file>...');
    return 2;
  }

  for (const s of skipped) console.error(`check-private: skipped binary file ${s}`);
  if (privateCount === 0) {
    console.error('check-private: no private values loaded (add them to .private-values); generic rules still ran');
  }
  if (findings.length) {
    console.error('check-private: blocked. These look private and must not go in this public repo:');
    for (const f of findings) console.error(`  ${f.where}  ${f.rule}  (${f.match})`);
    console.error('Use a placeholder (example.com, 123456789012, your-team.cloudflareaccess.com) and keep the real value in Parameter Store or config/*.local.json.');
    return 1;
  }
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.argv.slice(2));
}
