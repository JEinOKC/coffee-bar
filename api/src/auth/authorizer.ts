// API Gateway HTTP API Lambda authorizer (simple responses).
// Lets a request through only with a valid Cloudflare Access token and passes
// the email on to the API handler, which looks up roles in the People list.
import type {
  APIGatewayRequestAuthorizerEventV2,
  APIGatewaySimpleAuthorizerWithContextResult,
} from 'aws-lambda';
import { verifyAccessToken } from './verifyAccess.js';

const cfg = {
  teamDomain: process.env.ACCESS_TEAM_DOMAIN ?? '',
  audience: process.env.ACCESS_AUDIENCE ?? '',
};

export async function handler(
  event: APIGatewayRequestAuthorizerEventV2,
): Promise<APIGatewaySimpleAuthorizerWithContextResult<{ email: string }>> {
  const token = event.headers?.['cf-access-jwt-assertion'];
  if (!token || !cfg.teamDomain || !cfg.audience) {
    return { isAuthorized: false, context: { email: '' } };
  }
  try {
    const { email } = await verifyAccessToken(token, cfg);
    return { isAuthorized: true, context: { email } };
  } catch {
    return { isAuthorized: false, context: { email: '' } };
  }
}
