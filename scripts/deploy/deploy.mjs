#!/usr/bin/env node
// Builds, tests and deploys the whole app to your AWS account. Runs on your
// machine with the AWS CLI and your AWS profile (AWS_PROFILE).
//
//   npm run deploy                 checks, tests, builds, shows the diff, asks, deploys
//   npm run deploy -- --diff-only  stops after showing what would change
//
// Before the first deploy, follow docs/deploy.md: the certificate, the Access
// app, `npm run params -- --apply` and `npm run cdk -- bootstrap`.
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { readLocalConfig, configProblems, parameterValues, PARAMETER_KEYS, DEPLOY_KEYS } from './lib.mjs';

const diffOnly = process.argv.includes('--diff-only');
const root = fileURLToPath(new URL('../..', import.meta.url));
const infra = join(root, 'infra');
const outputsFile = join(infra, 'cdk.out', 'outputs.json'); // cdk.out is git-ignored

function step(title) {
  console.log(`\n== ${title}`);
}

function run(cmd, args, cwd = root) {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`\`${cmd} ${args.join(' ')}\` failed.`);
}

function awsJson(args, region) {
  return JSON.parse(execFileSync('aws', [...args, '--region', region, '--output', 'json'], { stdio: ['ignore', 'pipe', 'pipe'] }).toString());
}

async function main() {
  step('Checking config/app.local.json');
  const cfg = readLocalConfig(root);
  const problems = configProblems(cfg, [...PARAMETER_KEYS, ...DEPLOY_KEYS]);
  if (problems.length) {
    for (const p of problems) console.error(`  - ${p}`);
    throw new Error('Fix config/app.local.json and run this again.');
  }
  console.log(`  hostname ${cfg.appHostname}, region ${cfg.region}`);

  step('Checking the AWS account');
  let identity;
  try {
    identity = awsJson(['sts', 'get-caller-identity'], cfg.region);
  } catch {
    throw new Error('The AWS CLI could not sign in. Check that it is installed and AWS_PROFILE names the right profile.');
  }
  console.log(`  account ${identity.Account}${process.env.AWS_PROFILE ? ` (profile ${process.env.AWS_PROFILE})` : ''}`);
  try {
    awsJson(['cloudformation', 'describe-stacks', '--stack-name', 'CDKToolkit'], cfg.region);
  } catch {
    throw new Error(`CDK isn't set up in this account and region yet. Run \`npm run cdk -- bootstrap\` once, then run this again.`);
  }
  const names = parameterValues(cfg).map((p) => p.name);
  const { InvalidParameters } = awsJson(['ssm', 'get-parameters', '--names', ...names], cfg.region);
  if (InvalidParameters.length) {
    throw new Error(`Parameter Store is missing ${InvalidParameters.join(', ')}. Run \`npm run params -- --apply\` first.`);
  }
  console.log('  CDK is set up and all three parameters are in Parameter Store.');

  step('Running the tests');
  run('npm', ['test']);

  step('Building the screens');
  run('npm', ['run', 'build', '-w', 'web']);
  if (!existsSync(join(root, 'web', 'dist', 'index.html'))) throw new Error('The screens build left no web/dist/index.html.');

  step('What would change in AWS');
  run('npx', ['cdk', 'diff'], infra);
  if (diffOnly) {
    console.log('\nStopped after the diff (--diff-only). Nothing was deployed.');
    return;
  }

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question(`\nDeploy this to account ${identity.Account}? Type "deploy" to go on: `)).trim();
  rl.close();
  if (answer !== 'deploy') {
    console.log('Not deployed.');
    return;
  }

  step('Deploying');
  run('npx', ['cdk', 'deploy', '--require-approval', 'broadening', '--outputs-file', outputsFile], infra);

  const outputs = JSON.parse(readFileSync(outputsFile, 'utf8')).CoffeeBar ?? {};
  console.log('\nDeployed.');
  console.log(`  CloudFront address: ${outputs.DistributionDomain}`);
  console.log(`\nIf this is the first deploy, point ${cfg.appHostname} at that address with a proxied CNAME in Cloudflare (docs/deploy.md, step 7).`);
}

main().catch((err) => {
  console.error(`\n${err.message}`);
  process.exit(1);
});
