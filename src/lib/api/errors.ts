/**
 * Structured API errors. Route handlers throw ApiError and the shared
 * handleRouteError() converts it into the consistent JSON error envelope:
 *   { "error": { "code": "...", "message": "...", "details": ... } }
 */
export type ApiErrorBody = {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  readonly headers?: Record<string, string>;

  constructor(status: number, code: string, message: string, details?: unknown, headers?: Record<string, string>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.headers = headers;
  }
}

export const apiErrors = {
  badRequest(message: string, code = 'bad_request', details?: unknown): ApiError {
    return new ApiError(400, code, message, details);
  },
  validation(message = 'Please check the submitted data.', details?: unknown): ApiError {
    return new ApiError(400, 'validation_error', message, details);
  },
  unauthorized(message = 'You need to sign in to continue.'): ApiError {
    return new ApiError(401, 'unauthorized', message);
  },
  forbidden(message = 'You do not have permission to perform this action.'): ApiError {
    return new ApiError(403, 'forbidden', message);
  },
  notFound(message = 'The requested resource was not found.'): ApiError {
    return new ApiError(404, 'not_found', message);
  },
  conflict(code: string, message: string, details?: unknown): ApiError {
    return new ApiError(409, code, message, details);
  },
  quotaExceeded(message: string, details: Record<string, unknown>): ApiError {
    return new ApiError(413, 'quota_exceeded', message, details);
  },
  unsupportedFile(message: string): ApiError {
    return new ApiError(415, 'unsupported_file_type', message);
  },
  payloadTooLarge(message: string, code = 'file_too_large'): ApiError {
    return new ApiError(413, code, message);
  },
  rateLimited(message: string, retryAfterSeconds: number): ApiError {
    return new ApiError(429, 'rate_limited', message, undefined, { 'Retry-After': String(retryAfterSeconds) });
  },
  storage(message = 'Cloud storage is temporarily unavailable. Please try again.'): ApiError {
    return new ApiError(502, 'storage_unavailable', message);
  },
  databaseUnavailable(message = 'The database is temporarily unavailable. Please try again.'): ApiError {
    return new ApiError(503, 'database_unavailable', message);
  },
  serviceUnavailable(message = 'The service is temporarily unavailable. Please try again.'): ApiError {
    return new ApiError(503, 'service_unavailable', message);
  },
  internal(): ApiError {
    return new ApiError(500, 'internal_error', 'Something went wrong on our side. Please try again.');
  },
};

/** True for PostgreSQL errors that mean "database unreachable / restarting". */
export function isDatabaseUnavailableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: string; message?: string };
  if (err.code && /^(08|57P|53)/.test(err.code)) return true;
  if (err.code === 'ECONNREFUSED' || err.code === 'ETIMEDOUT' || err.code === 'ENOTFOUND') return true;
  const message = err.message ?? '';
  return /ECONNREFUSED|Connection terminated|timeout exceeded when trying to connect|the database system is starting up/i.test(message);
}
