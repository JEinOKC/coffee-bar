// Verifies the Cloudflare Access token that Cloudflare adds to every request
// as the Cf-Access-Jwt-Assertion header, and returns the signed-in email.
// Checks: signature against the team's published keys, issuer, audience tag, expiry.
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

export interface AccessConfig {
  /** Team domain, such as your-team.cloudflareaccess.com (from Parameter Store). */
  teamDomain: string;
  /** Audience (AUD) tag of the app's Cloudflare Access application. */
  audience: string;
}

export interface AccessIdentity {
  email: string;
}

let jwks: JWTVerifyGetKey | undefined;
let jwksDomain: string | undefined;

/** The team's published signing keys, fetched once and cached by jose. */
function remoteKeys(teamDomain: string): JWTVerifyGetKey {
  if (!jwks || jwksDomain !== teamDomain) {
    jwks = createRemoteJWKSet(new URL(`https://${teamDomain}/cdn-cgi/access/certs`));
    jwksDomain = teamDomain;
  }
  return jwks;
}

/**
 * @param keys Where the signing keys come from. Defaults to the team's published
 *   keys; tests pass a local key set instead.
 */
export async function verifyAccessToken(
  token: string,
  cfg: AccessConfig,
  keys: JWTVerifyGetKey = remoteKeys(cfg.teamDomain),
): Promise<AccessIdentity> {
  const { payload } = await jwtVerify(token, keys, {
    issuer: `https://${cfg.teamDomain}`,
    audience: cfg.audience,
  });
  const email = payload.email;
  if (typeof email !== 'string' || !email.includes('@')) {
    throw new Error('Access token has no email claim');
  }
  return { email: email.toLowerCase() };
}
