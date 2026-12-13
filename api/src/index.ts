// Single Lambda behind the HTTP API. The authorizer has already checked the
// Cloudflare Access token; this looks up the caller's roles and routes.
// Skeleton only: every route answers 501 until it is built.
import type { APIGatewayProxyEventV2WithLambdaAuthorizer, APIGatewayProxyResultV2 } from 'aws-lambda';
import { routes } from './routes.js';

type Event = APIGatewayProxyEventV2WithLambdaAuthorizer<{ email: string }>;

const json = (statusCode: number, body: unknown): APIGatewayProxyResultV2 => ({
  statusCode,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  body: JSON.stringify(body),
});

// "/api/drinks/{drinkId}" matches "/api/drinks/abc"; literal segments win
// because routes.ts lists /api/orders/mine before /api/orders/{orderId}.
function matches(pattern: string, path: string): boolean {
  const re = new RegExp('^' + pattern.replace(/\{[^}]+\}/g, '[^/]+') + '$');
  return re.test(path);
}

export async function handler(event: Event): Promise<APIGatewayProxyResultV2> {
  const email = event.requestContext.authorizer?.lambda?.email;
  if (!email) return json(401, { error: 'not signed in' });

  // The HTTP API sends every /api/* call here, so match method and path ourselves.
  const method = event.requestContext.http.method;
  const path = event.rawPath;
  const route = routes.find((r) => r.method === method && matches(r.path, path));
  if (!route) return json(404, { error: 'no such route' });

  // TODO: load the caller from the People list (keys.person) and check route.access.
  return json(501, { error: 'not built yet', route: `${route.method} ${route.path}` });
}
