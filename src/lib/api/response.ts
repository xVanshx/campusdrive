import { NextResponse } from 'next/server';
import { ZodError, type ZodTypeAny, type z } from 'zod';
import { ApiError, apiErrors, isDatabaseUnavailableError } from './errors';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

/** Validate a path id. Malformed ids are treated as "not found" so the API
 * never reveals whether a resource exists under some other identifier. */
export function parseId(value: string, resource = 'resource'): string {
  if (!isUuid(value)) {
    throw apiErrors.notFound(`The requested ${resource} was not found.`);
  }
  return value;
}

/** 200/201 JSON envelope: { "data": ... } */
export function ok<T>(data: T, status = 200, headers?: Record<string, string>): NextResponse {
  return NextResponse.json({ data }, { status, headers });
}

export function errorResponse(error: ApiError): NextResponse {
  const body = {
    error: {
      code: error.code,
      message: error.message,
      ...(error.details !== undefined ? { details: error.details } : {}),
    },
  };
  return NextResponse.json(body, { status: error.status, headers: error.headers });
}

/** Convert any thrown value into a safe, consistent JSON error response. */
export function handleRouteError(error: unknown): NextResponse {
  if (error instanceof ApiError) {
    return errorResponse(error);
  }
  if (error instanceof ZodError) {
    return errorResponse(
      apiErrors.validation(
        'Please check the submitted data.',
        error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
      ),
    );
  }
  if (error instanceof Error && error.name === 'StorageError') {
    console.error('[api] storage error:', error.message);
    return errorResponse(apiErrors.storage());
  }
  if (isDatabaseUnavailableError(error)) {
    console.error('[api] database unavailable:', error instanceof Error ? error.message : error);
    return errorResponse(apiErrors.databaseUnavailable());
  }
  console.error('[api] unexpected error:', error instanceof Error ? error.stack ?? error.message : error);
  return errorResponse(apiErrors.internal());
}

/** Parse and validate a JSON request body with Zod. */
export async function parseJson<T extends ZodTypeAny>(request: Request, schema: T): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw apiErrors.badRequest('Request body must be valid JSON.', 'invalid_json');
  }
  return schema.parse(raw);
}

/** Validate query string parameters with Zod (first value wins for duplicates). */
export function parseQuery<T extends ZodTypeAny>(request: Request, schema: T): z.infer<T> {
  const url = new URL(request.url);
  const query: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    if (!(key in query)) query[key] = value;
  });
  return schema.parse(query);
}

/** Validate FormData with Zod. */
export function parseForm<T extends ZodTypeAny>(form: FormData, schema: T): z.infer<T> {
  const values: Record<string, unknown> = {};
  form.forEach((value, key) => {
    if (!(key in values)) values[key] = value;
  });
  return schema.parse(values);
}

/** Extract a human-readable message from an unknown client-side error. */
export function getErrorMessage(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (error && typeof error === 'object' && 'message' in error && typeof (error as { message: unknown }).message === 'string') {
    return (error as { message: string }).message;
  }
  return fallback;
}

/** Only allow same-origin relative redirect targets such as "/app/files". */
export function safeNextPath(next: string | null | undefined, fallback = '/app'): string {
  if (!next) return fallback;
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return fallback;
  return next;
}
