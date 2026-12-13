// Shared helpers for the deploy scripts. Node built-ins only, and nothing here
// talks to AWS or Cloudflare: the scripts that do call the AWS CLI on your machine.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const CONFIG_PATH = join('config', 'app.local.json');

/** Reads config/app.local.json (git-ignored) under the repo root. */
export function readLocalConfig(root) {
  const file = join(root, CONFIG_PATH);
  if (!existsSync(file)) {
    throw new Error(`${CONFIG_PATH} is missing. Copy config/app.example.json to it and fill in your values (docs/deploy.md, step 2).`);
  }
  const cfg = JSON.parse(readFileSync(file, 'utf8'));
  return { region: 'us-east-1', parameterPrefix: '/coffee-bar', ...cfg };
}

const isPlaceholder = (v) =>
  typeof v === 'string' &&
  (/(^|[.@])example\.(com|org|net)$/i.test(v) ||
    /^your-team\./i.test(v) ||
    /^0+$/.test(v) ||
    v.includes(':123456789012:') ||
    v.includes('00000000-0000-0000-0000-000000000000'));

// An ACM certificate ARN in us-east-1, checked by its parts.
const ACM_US_EAST_1 = {
  test: (v) => {
    const [arn, partition, service, region, account, resource] = v.split(':');
    return arn === 'arn' && partition === 'aws' && service === 'acm' && region === 'us-east-1' &&
      /^\d{12}$/.test(account) && /^certificate\/[0-9a-f-]+$/.test(resource ?? '');
  },
};
const HOSTNAME = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const CHECKS = {
  appHostname: [HOSTNAME, 'a hostname such as coffee.example.com, with no https://'],
  certificateArn: [ACM_US_EAST_1, 'an ACM certificate ARN in us-east-1'],
  accessTeamDomain: [/^[a-z0-9-]+\.cloudflareaccess\.com$/i, 'your Access team domain, like your-team.cloudflareaccess.com'],
  accessAudience: [/^[a-f0-9]{64}$/i, "the Access application's 64-character audience (AUD) tag"],
  firstBaristaEmail: [EMAIL, 'an email address'],
  readyEmailFrom: [EMAIL, 'an email address'],
};

/**
 * Problems with the given settings, as readable lines. `required` lists the
 * keys that must be set; any other key in CHECKS is checked only when present.
 */
export function configProblems(cfg, required) {
  const problems = [];
  for (const [key, [re, what]] of Object.entries(CHECKS)) {
    const v = cfg[key];
    if (v === undefined || v === '') {
      if (required.includes(key)) problems.push(`${key} is not set (${what}).`);
      continue;
    }
    if (isPlaceholder(v)) problems.push(`${key} still holds the example value.`);
    else if (typeof v !== 'string' || !re.test(v)) problems.push(`${key} doesn't look like ${what}.`);
  }
  if (cfg.region !== 'us-east-1') problems.push('region must be us-east-1 (CloudFront certificates live there).');
  if (!/^\/[\w./-]+$/.test(cfg.parameterPrefix) || cfg.parameterPrefix.endsWith('/')) {
    problems.push('parameterPrefix must look like /coffee-bar.');
  }
  return problems;
}

/** The Parameter Store values the stack reads at deploy time. */
export function parameterValues(cfg) {
  const p = cfg.parameterPrefix;
  return [
    { name: `${p}/access/team-domain`, value: cfg.accessTeamDomain, from: 'accessTeamDomain' },
    { name: `${p}/access/audience`, value: cfg.accessAudience, from: 'accessAudience' },
    { name: `${p}/people/first-barista`, value: cfg.firstBaristaEmail, from: 'firstBaristaEmail' },
  ];
}

export const PARAMETER_KEYS = ['accessTeamDomain', 'accessAudience', 'firstBaristaEmail'];
export const DEPLOY_KEYS = ['appHostname', 'certificateArn'];

/** Shows enough of a value to recognise it without printing all of it. */
export function mask(value) {
  const s = String(value);
  return s.length <= 6 ? '******' : `${s.slice(0, 3)}…${s.slice(-3)}`;
}
