// Test helpers: a local signing key standing in for Cloudflare's published keys.
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose';
import type { AccessConfig } from '../src/auth/verifyAccess.js';

export const cfg: AccessConfig = {
  teamDomain: 'your-team.cloudflareaccess.com',
  audience: 'test-audience',
};

export async function makeSigner(kid = 'test-key') {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid, alg: 'RS256' };
  const keys = createLocalJWKSet({ keys: [jwk] });

  async function sign(
    claims: JWTPayload,
    opts: { issuer?: string; audience?: string; expiresIn?: string | number } = {},
  ) {
    return new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid })
      .setIssuedAt()
      .setIssuer(opts.issuer ?? `https://${cfg.teamDomain}`)
      .setAudience(opts.audience ?? cfg.audience)
      .setExpirationTime(opts.expiresIn ?? '5m')
      .sign(privateKey);
  }

  return { keys, sign };
}
