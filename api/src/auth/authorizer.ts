// API Gateway HTTP API Lambda authorizer (simple responses).
// Lets a request through only with a valid Cloudflare Access token and passes
// the email on to the API handler, which looks up roles in the People list.
import type {
  APIGatewayRequestAuthorizerEventV2,
  APIGatewaySimpleAuthorizerWithContextResult,
} from 'aws-lambda';
import { verifyAccessToken, type AccessConfig, type AccessIdentity } from './verifyAccess.js';

type Result = APIGatewaySimpleAuthorizerWithContextResult<{ email: string }>;
type Verify = (token: string, cfg: AccessConfig) => Promise<AccessIdentity>;

const deny: Result = { isAuthorized: false, context: { email: '' } };

/** The authorizer's decision, with config and verification passed in so tests can supply their own. */
export async function authorize(
  event: APIGatewayRequestAuthorizerEventV2,
  cfg: AccessConfig,
  verify: Verify = verifyAccessToken,
): Promise<Result> {
  const token = event.headers?.['cf-access-jwt-assertion'];
  if (!token || !cfg.teamDomain || !cfg.audience) return deny;
  try {
    const { email } = await verify(token, cfg);
    return { isAuthorized: true, context: { email } };
  } catch {
    return deny;
  }
}

const cfg: AccessConfig = {
  teamDomain: process.env.ACCESS_TEAM_DOMAIN ?? '',
  audience: process.env.ACCESS_AUDIENCE ?? '',
};

export async function handler(event: APIGatewayRequestAuthorizerEventV2): Promise<Result> {
  return authorize(event, cfg);
}
