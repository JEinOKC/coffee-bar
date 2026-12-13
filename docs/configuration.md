# Configuration and private values

This repository is public. Nothing specific to the owner goes in a tracked file: no domain or hostname, Cloudflare Access team domain or audience tag, email address, person's name, AWS account ID or ARN. Use placeholders (`example.com`, `your-team.cloudflareaccess.com`, `123456789012`).

## Where real values live

| Value | Deployed (read by CloudFormation at deploy time) | Local work (git-ignored) |
| --- | --- | --- |
| Access team domain | SSM parameter `/coffee-bar/access/team-domain` | `config/app.local.json` |
| Access audience tag | SSM parameter `/coffee-bar/access/audience` | `config/app.local.json` |
| First barista's email | SSM parameter `/coffee-bar/people/first-barista` | `config/app.local.json` |
| App hostname and ACM certificate ARN | not needed by the app | `config/app.local.json`, read by `infra/bin/app.ts` at synth time |
| Ready email's from address (optional; an SES-verified address) | the API Lambda's `READY_EMAIL_FROM` | `config/app.local.json` (`readyEmailFrom`), read by `infra/bin/app.ts` at synth time. Leave it out to switch the email off. |
| AWS account | your AWS profile (`CDK_DEFAULT_ACCOUNT`) | never written down |

Copy [config/app.example.json](../config/app.example.json) to `config/app.local.json` and fill it in. `npm run params -- --apply` copies the three Parameter Store values from it, and `npm run deploy` refuses to run while any value is still an example. The full order is in [deploy.md](deploy.md). `infra/cdk.context.json` and `infra/cdk.out/` are git-ignored because CDK writes account IDs there.

## The commit guard

[scripts/check-private.mjs](../scripts/check-private.mjs) blocks a commit when a staged file, a file name or the commit message holds:

- any value listed in `.private-values` (git-ignored; copy [.private-values.example](../.private-values.example)), or in the `PRIVATE_VALUES` environment variable;
- a 12-digit number (AWS account ID), other than the placeholders;
- an AWS ARN, other than ones with the placeholder account or AWS-managed policies;
- an email address outside `example.com`, `example.org` and `example.net`;
- a `*.cloudflareaccess.com` team domain other than `your-team`;
- a 64-character hex string (Access audience tag) or an AWS access key ID.

It uses only Node built-ins, so it works before `npm install`.

- **Turn on the hooks** in a fresh clone: `git config core.hooksPath .githooks` (also run by `npm install` through the `prepare` script).
- **Scan everything:** `npm run guard`.
- **CI:** [.github/workflows/guard.yml](../.github/workflows/guard.yml) runs the guard's tests and scans every tracked file on each push and pull request. Add a repository secret named `PRIVATE_VALUES` (one value per line) to have CI block your own values too.
- **Tests:** `npm run test:guard`, which includes a real commit through the hook in a scratch repo.

The guard checks what you commit, not history. Run `npm run guard` before the first push, and check any branch you import from elsewhere.
