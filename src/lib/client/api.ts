/**
 * Browser-side JSON API helper for CampusDrive's REST endpoints.
 * Unwraps the { data } / { error } envelope and throws typed errors so every
 * UI surface can show real server messages (never fake success).
 */
export class ApiClientError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function apiFetch<T>(
  path: string,
  options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? 'GET',
      headers: options.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
      cache: 'no-store',
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiClientError(0, 'network_error', 'Network error. Check your connection and try again.');
  }

  let json: unknown = null;
  try {
    json = await response.json();
  } catch {
    json = null;
  }
  const payload = (json ?? {}) as { data?: T; error?: { code?: string; message?: string; details?: unknown } };

  if (!response.ok) {
    throw new ApiClientError(
      response.status,
      payload.error?.code ?? 'request_failed',
      payload.error?.message ?? `The request failed (${response.status}). Please try again.`,
      payload.error?.details,
    );
  }
  return payload.data as T;
}

export function clientErrorMessage(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (error instanceof ApiClientError || error instanceof Error) {
    return error.message || fallback;
  }
  return fallback;
}
