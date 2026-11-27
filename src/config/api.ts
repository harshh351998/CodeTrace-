function normalizeApiBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }

  const lower = trimmed.toLowerCase();
  if (
    lower.includes('your-cloud-run-url') ||
    lower.includes('my_app_url') ||
    lower.includes('example.com') ||
    lower.includes('placeholder') ||
    trimmed.startsWith('/')
  ) {
    return '';
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    if (
      typeof window !== 'undefined' &&
      window.location.protocol === 'https:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return '';
    }
    return parsed.origin;
  } catch {
    return '';
  }
}

const RAW_API_BASE = normalizeApiBaseUrl(import.meta.env.VITE_API_BASE_URL ?? '');

export const API_BASE_URL = RAW_API_BASE;
const DEFAULT_REQUEST_TIMEOUT_MS = 25000;

export function buildApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return API_BASE_URL ? `${API_BASE_URL}${normalizedPath}` : normalizedPath;
}

export class ApiRequestError extends Error {
  readonly errorType: string;
  readonly statusCode: number;

  constructor(message: string, errorType = 'ExecutionError', statusCode = 0) {
    super(message);
    this.name = 'ApiRequestError';
    this.errorType = errorType;
    this.statusCode = statusCode;
  }
}

export async function apiPostJson<TResponse>(
  path: string,
  payload: unknown,
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS
): Promise<TResponse> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(buildApiUrl(path), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (err) {
    window.clearTimeout(timer);
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiRequestError(
        'The request took too long to complete. Please try again.',
        'TimeoutError',
        408
      );
    }
    throw new ApiRequestError(
      'Unable to reach the CodeTrace execution server. Please check your connection and try again.',
      'NetworkError',
      0
    );
  } finally {
    window.clearTimeout(timer);
  }

  const contentType = response.headers.get('content-type') ?? '';
  const isJson = contentType.includes('application/json');

  let body: unknown = null;
  if (isJson) {
    try {
      body = await response.json();
    } catch {
      throw new ApiRequestError(
        'Received an invalid response from the execution server.',
        'InvalidResponseError',
        response.status
      );
    }
  }

  if (!response.ok) {
    const errObj =
      body && typeof body === 'object'
        ? (body as { error?: unknown; errorType?: unknown })
        : null;
    const message =
      errObj && typeof errObj.error === 'string' && errObj.error.trim()
        ? errObj.error
        : `Request failed with status ${response.status}.`;
    const errorType =
      errObj && typeof errObj.errorType === 'string' && errObj.errorType.trim()
        ? errObj.errorType
        : response.status >= 500
        ? 'ServerError'
        : 'RequestError';
    throw new ApiRequestError(message, errorType, response.status);
  }

  if (!body || typeof body !== 'object') {
    throw new ApiRequestError(
      'Received an unexpected empty response from the execution server.',
      'InvalidResponseError',
      response.status
    );
  }

  return body as TResponse;
}
