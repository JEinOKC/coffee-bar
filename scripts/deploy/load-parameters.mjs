#!/usr/bin/env node
// Copies the Access settings and the first barista's email from
// config/app.local.json (git-ignored) into Parameter Store, where the stack
// reads them at deploy time. Runs on your machine with the AWS CLI and
// whichever AWS profile you have selected (AWS_PROFILE).
//
//   npm run params              shows what it would write, nothing changes
//   npm run params -- --apply   writes the three parameters (overwrites)
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { readLocalConfig, configProblems, parameterValues, mask, PARAMETER_KEYS } from './lib.mjs';

const apply = process.argv.includes('--apply');
const root = fileURLToPath(new URL('../..', import.meta.url));

try {
  const cfg = readLocalConfig(root);
  const problems = configProblems(cfg, PARAMETER_KEYS).filter((p) => PARAMETER_KEYS.some((k) => p.startsWith(`${k} `)));
  if (problems.length) {
    console.error('Fix these in config/app.local.json first:');
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  const params = parameterValues(cfg);
  console.log(`${apply ? 'Writing' : 'Would write'} these String parameters in ${cfg.region}:`);
  for (const p of params) console.log(`  ${p.name} = ${mask(p.value)}   (from ${p.from})`);
  if (!apply) {
    console.log('\nNothing was written. Run `npm run params -- --apply` to write them.');
    process.exit(0);
  }
  for (const p of params) {
    execFileSync(
      'aws',
      ['ssm', 'put-parameter', '--region', cfg.region, '--name', p.name, '--value', p.value, '--type', 'String', '--overwrite'],
      { stdio: ['ignore', 'ignore', 'inherit'] },
    );
    console.log(`  wrote ${p.name}`);
  }
  console.log('\nDone. The next deploy picks these up.');
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
