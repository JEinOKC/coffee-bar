// Verifies the Cloudflare Access token that Cloudflare adds to every request
// as the Cf-Access-Jwt-Assertion header, and returns the signed-in email.
// Checks: signature against the team's published keys, issuer, audience tag, expiry.
import { createRemoteJWKSet, jwtVerify } from 'jose';

export interface AccessConfig {
  /** Team domain, such as your-team.cloudflareaccess.com (from Parameter Store). */
  teamDomain: string;
  /** Audience (AUD) tag of the app's Cloudflare Access application. */
  audience: string;
}

export interface AccessIdentity {
  email: string;
}

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;
let jwksDomain: string | undefined;

export async function verifyAccessToken(token: string, cfg: AccessConfig): Promise<AccessIdentity> {
  if (!jwks || jwksDomain !== cfg.teamDomain) {
    jwks = createRemoteJWKSet(new URL(`https://${cfg.teamDomain}/cdn-cgi/access/certs`));
    jwksDomain = cfg.teamDomain;
  }
  const { payload } = await jwtVerify(token, jwks, {
    issuer: `https://${cfg.teamDomain}`,
    audience: cfg.audience,
  });
  const email = payload.email;
  if (typeof email !== 'string' || !email.includes('@')) {
    throw new Error('Access token has no email claim');
  }
  return { email: email.toLowerCase() };
}
