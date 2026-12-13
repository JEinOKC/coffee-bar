// The API Lambda's request handling, with its data layer and clock passed in so
// tests can run it without AWS. index.ts wires it to DynamoDB.
import type { APIGatewayProxyEventV2WithLambdaAuthorizer } from 'aws-lambda';
import { loadCaller, routeAllows } from './access.js';
import * as menuRoutes from './handlers/menu.js';
import * as orderRoutes from './handlers/orders.js';
import { error, HttpError, lowerHeaders, parseBody, type Request, type Result } from './http.js';
import { ulid } from './ids.js';
import { routes, type Route } from './routes.js';
import type { Store } from './store.js';

export type Event = APIGatewayProxyEventV2WithLambdaAuthorizer<{ email: string }>;

export interface Deps {
  store: Store;
  /** The email let in as barista while the People list is empty. */
  firstBarista?: string;
  now?: () => Date;
  newId?: (now: Date) => string;
}

type Handler = (req: Request, deps: Required<Pick<Deps, 'store' | 'now' | 'newId'>>) => Promise<Result>;

/** Handlers by "METHOD path". Routes without one answer 501 until they are built. */
const handlers: Record<string, Handler> = {
  'GET /api/me': (req) => menuRoutes.me(req),
  'GET /api/menu': (req, d) => menuRoutes.menu(req, d.store),
  'GET /api/drinks/{drinkId}': (req, d) => menuRoutes.drink(req, d.store),

  'POST /api/orders': orderRoutes.placeOrder,
  'GET /api/orders/mine': orderRoutes.myOrders,
  'GET /api/orders/{orderId}': orderRoutes.getOrder,
  'POST /api/orders/{orderId}/cancel': orderRoutes.cancel,
  'GET /api/queue': orderRoutes.queue,
  'POST /api/orders/{orderId}/claim': orderRoutes.claim,
  'POST /api/orders/{orderId}/step': orderRoutes.step,
  'POST /api/orders/{orderId}/ready': orderRoutes.ready,
  'POST /api/orders/{orderId}/picked-up': orderRoutes.pickedUp,
};

/** Matches "/api/drinks/{drinkId}" against "/api/drinks/abc" and returns { drinkId: 'abc' }. */
function match(pattern: string, path: string): Record<string, string> | undefined {
  const names: string[] = [];
  const re = new RegExp('^' + pattern.replace(/\{([^}]+)\}/g, (_, n) => (names.push(n), '([^/]+)')) + '$');
  const m = re.exec(path);
  if (!m) return undefined;
  return Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(m[i + 1])]));
}

/** The first matching route; literal paths win because routes.ts lists them first. */
export function findRoute(method: string, path: string): { route: Route; params: Record<string, string> } | undefined {
  for (const route of routes) {
    if (route.method !== method) continue;
    const params = match(route.path, path);
    if (params) return { route, params };
  }
  return undefined;
}

export function createHandler(deps: Deps) {
  const full = { store: deps.store, now: deps.now ?? (() => new Date()), newId: deps.newId ?? ((d: Date) => ulid(d.getTime())) };

  return async function handler(event: Event): Promise<Result> {
    try {
      const email = event.requestContext.authorizer?.lambda?.email;
      if (!email) return error(401, 'not signed in');

      const found = findRoute(event.requestContext.http.method, event.rawPath);
      if (!found) return error(404, 'no such route');
      const { route, params } = found;

      const caller = await loadCaller(full.store, email, deps.firstBarista);
      if (!caller) return error(403, 'you are not on the People list');
      if (!routeAllows(route.access, caller)) {
        return error(403, route.access === 'guest' ? 'this needs the guest role' : 'this needs the barista role');
      }

      const key = `${route.method} ${route.path}`;
      const run = handlers[key];
      if (!run) return error(501, 'not built yet', { route: key });

      const req: Request = {
        method: route.method,
        path: event.rawPath,
        params,
        headers: lowerHeaders(event.headers),
        body: parseBody(event.body, event.isBase64Encoded),
        caller,
      };
      return await run(req, full);
    } catch (err) {
      if (err instanceof HttpError) return error(err.statusCode, err.message, err.extra);
      console.error(err);
      return error(500, 'something went wrong');
    }
  };
}
