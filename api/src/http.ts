// Small helpers for building Lambda responses and reading requests.
import type { APIGatewayProxyResultV2 } from 'aws-lambda';
import { createHash } from 'node:crypto';
import type { Person } from './types.js';

export type Result = Exclude<APIGatewayProxyResultV2, string>;

export interface Request {
  method: string;
  path: string;
  params: Record<string, string>;
  headers: Record<string, string | undefined>;
  body: unknown;
  caller: Person;
}

const baseHeaders = { 'content-type': 'application/json', 'cache-control': 'no-store' };

export const json = (statusCode: number, body: unknown, headers: Record<string, string> = {}): Result => ({
  statusCode,
  headers: { ...baseHeaders, ...headers },
  body: JSON.stringify(body),
});

export const error = (statusCode: number, message: string, extra: Record<string, unknown> = {}) =>
  json(statusCode, { error: message, ...extra });

/** Thrown by handlers to answer with an error without more plumbing. */
export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** Answers 304 when the caller already has this version, otherwise 200 with an ETag. */
export function withETag(req: Request, etag: string, body: unknown): Result {
  if (req.headers['if-none-match'] === etag) {
    return { statusCode: 304, headers: { 'cache-control': 'no-store', etag }, body: '' };
  }
  return json(200, body, { etag });
}

export const etagOf = (parts: string[]) =>
  `"${createHash('sha256').update(parts.join('|')).digest('base64url').slice(0, 22)}"`;

/** Parses a JSON body; anything that isn't a JSON object is a 400. */
export function parseBody(raw: string | undefined, isBase64: boolean | undefined): unknown {
  if (raw === undefined || raw === '') return undefined;
  const text = isBase64 ? Buffer.from(raw, 'base64').toString('utf8') : raw;
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'body is not valid JSON');
  }
}

export function lowerHeaders(h: Record<string, string | undefined> | undefined) {
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(h ?? {})) out[k.toLowerCase()] = v;
  return out;
}
