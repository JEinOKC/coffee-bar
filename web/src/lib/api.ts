// Every call goes to /api on the same hostname. In production Cloudflare Access
// adds the sign-in token, so there is nothing to send but the request itself.

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: Record<string, unknown> = {},
  ) {
    super(typeof body.error === 'string' ? body.error : `the server answered ${status}`);
  }
}

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  const text = await res.text();
  let data: unknown = undefined;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: `the server answered ${res.status}` };
    }
  }
  if (!res.ok) throw new ApiError(res.status, (data as Record<string, unknown>) ?? {});
  return data as T;
}

export const get = <T>(path: string) => api<T>('GET', path);
export const post = <T>(path: string, body?: unknown) => api<T>('POST', path, body ?? {});

/** A GET that sends the last ETag; answers undefined when nothing changed (304). */
export async function getIfChanged<T>(path: string, etag: string | undefined): Promise<{ data: T; etag?: string } | undefined> {
  const res = await fetch(path, {
    headers: { accept: 'application/json', ...(etag ? { 'if-none-match': etag } : {}) },
    credentials: 'same-origin',
  });
  if (res.status === 304) return undefined;
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) throw new ApiError(res.status, data);
  return { data: data as T, etag: res.headers.get('etag') ?? undefined };
}

/** A short line for the person, from any error. */
export function say(err: unknown): string {
  if (err instanceof ApiError) {
    const out = err.body.out;
    if (Array.isArray(out) && out.length) return `Sorry, this just ran out: ${out.join(', ')}.`;
    const unknown = err.body.unknownItems;
    if (Array.isArray(unknown) && unknown.length) return `These aren't on the shelf: ${unknown.join(', ')}.`;
    const drinks = err.body.drinks;
    if (Array.isArray(drinks) && drinks.length) return `${capital(err.message)}: ${drinks.join(', ')}.`;
    return capital(err.message) + '.';
  }
  return 'Something went wrong. Check the connection and try again.';
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
