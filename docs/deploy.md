# Deploying

How to put the app on your own AWS account behind your own Cloudflare domain. Everything here runs on your machine; nothing in this repo deploys by itself.

The order matters: the certificate and the Access app come before the deploy, and the DNS record that makes the hostname live comes last, so the hostname never answers without sign-in.

## What you need

- Node.js 22 and `npm install` done in this repo.
- AWS CLI v2, signed in to the account you want to use. Pick the profile with `export AWS_PROFILE=<profile>` before running the commands below.
- A domain on Cloudflare, and Cloudflare Zero Trust (the free plan covers up to 50 people).
- A hostname for the app on that domain, like `coffee.example.com`.

## 1. Fill in your settings

```sh
cp config/app.example.json config/app.local.json      # git-ignored
cp .private-values.example .private-values            # git-ignored
```

In `config/app.local.json`, set `appHostname` and `firstBaristaEmail` (the email of the person who starts out as barista; they add everyone else in the People screen). Delete the `readyEmailFrom` line unless you'll set up the ready email in step 5. Leave the rest for the steps below.

In `.private-values`, list your domain, your Access team domain, both people's emails, first names and your AWS account ID, one per line. The commit guard then blocks them from ever being committed. If you want CI to block them too, add the same lines as a GitHub repository secret named `PRIVATE_VALUES`.

## 2. Get the certificate

CloudFront needs an ACM certificate for the hostname, and it must be in us-east-1.

```sh
npm run cert -- request
```

It prints a CNAME record. Add it in Cloudflare under DNS > Records with the proxy **off** (grey cloud, "DNS only"), and leave it there: ACM uses it to renew the certificate. Then:

```sh
npm run cert -- status      # repeat until it says ISSUED, usually a few minutes
```

Put the ARN it prints into `config/app.local.json` as `certificateArn`.

## 3. Create the Cloudflare Access app

In the Cloudflare Zero Trust dashboard:

1. Under Settings > Authentication, make sure **One-time PIN** is turned on as a login method.
2. Under Access > Applications, add a **Self-hosted** application:
   - Name: anything, such as "Coffee bar".
   - Application domain: your app hostname.
   - Session duration: how long a phone stays signed in. A long one (a week or a month) means fewer emailed codes.
   - Login method: One-time PIN.
3. Add a policy with the action **Allow** and an **Include** rule of **Emails**, listing each person who should get in (yours and the other barista's or guest's).
4. Save, then open the application's overview and copy its **Application Audience (AUD) Tag** into `config/app.local.json` as `accessAudience`.
5. Copy your team domain (`<your-team>.cloudflareaccess.com`, shown under Settings > Custom Pages or Settings > General) into `accessTeamDomain`.

Who can get in is decided here, in Cloudflare. Who is a barista or a guest is decided in the app's People screen.

## 4. Load the settings into Parameter Store

The stack reads the team domain, the audience tag and the first barista's email from Parameter Store at deploy time, so they never sit in the template or the repo.

```sh
npm run params              # shows what it would write; changes nothing
npm run params -- --apply   # writes the three String parameters
```

Run it again whenever one of those three values changes, then deploy again.

## 5. Optional: the "drink is ready" email

Skip this to leave the email off; the app then hides the option. To turn it on:

1. In the SES console, in us-east-1, create a **domain** identity for the domain you'll send from, with Easy DKIM. Add the three CNAME records it shows in Cloudflare with the proxy off, and wait for it to show as verified.
2. New SES accounts are in the sandbox, which only delivers to verified addresses. For a household that's fine: add each person's email as an **email address** identity and have them click the link SES sends. Or request production access in SES.
3. Set `readyEmailFrom` in `config/app.local.json` to the sending address, such as `coffee@<your domain>`. The API is only allowed to send from that one address.

## 6. Set up CDK in the account (once)

```sh
npm run cdk -- bootstrap
```

This creates the small CDK toolkit stack that holds deploy files in us-east-1. It's needed once per account and region.

## 7. Deploy

```sh
npm run deploy -- --diff-only   # checks settings, runs the tests, builds, shows what would change
npm run deploy                  # the same, then asks before deploying
```

The deploy script checks that your settings aren't the examples, that the AWS CLI is signed in (and shows which account), that CDK is set up and that the three parameters exist. Then it runs the tests, builds the screens, shows `cdk diff`, and waits for you to type `deploy`. It prints the CloudFront address at the end, like `d1234abcd.cloudfront.net`. The first deploy takes several minutes, most of it CloudFront.

## 8. Point the hostname at CloudFront

In Cloudflare under DNS > Records, add:

- Type `CNAME`, name: your app hostname, target: the CloudFront address from step 7, proxy **on** (orange cloud).

CloudFront has a real certificate for the hostname, so Cloudflare should talk to it over checked HTTPS. If your zone's SSL/TLS mode is Flexible, phones will get a redirect loop. Rather than changing the whole zone, add a Configuration Rule for this hostname that sets SSL to **Full (strict)**.

## 9. Check it

1. Open `https://<app hostname>` on a phone. Cloudflare asks for an email, sends a code, and the app opens.
2. Signed in as the first barista, the barista screens show. Add the other people in the People screen.
3. Opening `https://<CloudFront address>/api/me` directly, without Cloudflare, should be refused. The CloudFront and API Gateway default addresses can be reached without Cloudflare, so the API checks the Access token on every call. The screens themselves hold no data, and their code is this public repo.

## Later deploys

```sh
npm run deploy
```

It uploads the new screens, keeps old hashed files so phones mid-session don't break, and clears CloudFront's cache.

## If something goes wrong

- **Every API call is refused after sign-in:** the audience tag or team domain in Parameter Store doesn't match the Access app. Fix `config/app.local.json`, run `npm run params -- --apply` and deploy again. The API remembers a sign-in check for up to 5 minutes.
- **Redirect loop:** the SSL mode, see step 8.
- **Deploy fails on the certificate:** it must be ISSUED, in us-east-1, and for exactly the app hostname.

## Taking it down

`npm run cdk -- destroy` removes the stack but keeps the table and both buckets, so no orders, drinks or photos are lost by accident. Delete those by hand in the AWS console if you really want them gone, and remove the two Cloudflare DNS records and the Access app.

## Cost

Unchanged from the [decision record](decisions/0001-serverless-aws.md#hosting-and-cost): well under $1 a month at household use. The deploy adds a short Lambda run each time you deploy, and one CloudFront cache clear, which is within the free allowance of 1,000 paths a month. CloudFront uses only North American and European edge locations, its cheapest class.
