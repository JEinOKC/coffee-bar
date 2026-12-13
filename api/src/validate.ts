// Small checks for request bodies. Each throws a 400 that names the field.
import { HttpError } from './http.js';

export function object(body: unknown, what: string): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, `send ${what} as a JSON object`);
  return body as Record<string, unknown>;
}

/** Optional text, trimmed; empty text counts as missing. */
export function text(v: unknown, field: string, max: number): string | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') throw new HttpError(400, `${field} must be text`);
  const t = v.trim();
  if (t.length > max) throw new HttpError(400, `${field} is longer than ${max} characters`);
  return t || undefined;
}

export function requiredText(v: unknown, field: string, max: number): string {
  const t = text(v, field, max);
  if (!t) throw new HttpError(400, `${field} is required`);
  return t;
}

export function oneOf<T extends string>(v: unknown, field: string, allowed: readonly T[]): T | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string' || !allowed.includes(v as T)) {
    throw new HttpError(400, `${field} must be one of: ${allowed.join(', ')}`);
  }
  return v as T;
}

export function number(v: unknown, field: string, opts: { min?: number; max?: number; whole?: boolean } = {}): number | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'number' || !Number.isFinite(v) || (opts.whole && !Number.isInteger(v))) {
    throw new HttpError(400, `${field} must be a ${opts.whole ? 'whole ' : ''}number`);
  }
  if (opts.min !== undefined && v < opts.min) throw new HttpError(400, `${field} must be at least ${opts.min}`);
  if (opts.max !== undefined && v > opts.max) throw new HttpError(400, `${field} must be at most ${opts.max}`);
  return v;
}

export function list(v: unknown, field: string, max: number): unknown[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new HttpError(400, `${field} must be a list`);
  if (v.length > max) throw new HttpError(400, `${field} can have at most ${max} entries`);
  return v;
}

export function bool(v: unknown, field: string): boolean | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'boolean') throw new HttpError(400, `${field} must be true or false`);
  return v;
}
