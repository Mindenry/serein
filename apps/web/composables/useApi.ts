export class ApiRequestError extends Error {
  status: number;
  code: string;
  details?: Array<{ path: string; message: string }>;

  constructor(status: number, code: string, message: string, details?: Array<{ path: string; message: string }>) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: Record<string, unknown>;
  headers?: Record<string, string>;
  skipRefresh?: boolean;
}

function normalizeError(error: unknown): ApiRequestError {
  if (error instanceof ApiRequestError) return error;
  const source = error as { status?: number; statusCode?: number; data?: Record<string, unknown>; message?: string };
  const status = Number(source?.status ?? source?.statusCode ?? 0);
  const payload = source?.data ?? {};
  const code = typeof payload.code === 'string' ? payload.code : status === 0 ? 'NETWORK_ERROR' : 'REQUEST_FAILED';
  const message =
    typeof payload.message === 'string'
      ? payload.message
      : status === 0
        ? 'We could not reach the server. Check your connection and try again.'
        : 'Something went wrong. Please try again.';
  const details = Array.isArray(payload.details) ? (payload.details as Array<{ path: string; message: string }>) : undefined;
  return new ApiRequestError(status, code, message, details);
}

function readCsrfCookie(): string | null {
  if (import.meta.client) {
    const match = document.cookie.match(/(?:^|; )serein_csrf=([^;]+)/);
    return match?.[1] ? decodeURIComponent(match[1]) : null;
  }
  return useCookie<string | null>('serein_csrf').value ?? null;
}

/**
 * Shared API client. Goes through the same-origin Nuxt proxy, adds the CSRF
 * header on mutations, and refreshes an expired access session once on 401.
 */
export function useApi() {
  const config = useRuntimeConfig();
  const base = String(config.public.apiBase ?? '/api/v1');
  const requestFetch = useRequestFetch();

  async function refresh(): Promise<boolean> {
    const csrf = readCsrfCookie();
    if (!csrf) return false;
    try {
      await requestFetch(`${base}/auth/refresh`, {
        method: 'POST',
        headers: { 'x-csrf-token': csrf },
      });
      return true;
    } catch {
      return false;
    }
  }

  async function request<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
    const method = (options.method ?? 'GET').toUpperCase();
    const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(method);
    const send = async () => {
      const headers: Record<string, string> = { ...(options.headers ?? {}) };
      if (isMutation) {
        const csrf = readCsrfCookie();
        if (csrf) headers['x-csrf-token'] = csrf;
      }
      if (options.body !== undefined && !(options.body instanceof FormData) && !headers['content-type']) {
        headers['content-type'] = 'application/json';
      }
      return requestFetch<T>(`${base}${path}`, {
        method: options.method ?? 'GET',
        body: options.body as BodyInit | Record<string, unknown> | undefined,
        query: options.query,
        headers,
      });
    };
    try {
      return await send();
    } catch (error) {
      const normalized = normalizeError(error);
      const isAuthEndpoint = path.startsWith('/auth/');
      if (normalized.status === 401 && isMutation && options.method === 'POST') {
        // fallthrough to error below
      }
      if (normalized.status === 401 && !options.skipRefresh && !isAuthEndpoint) {
        const refreshed = await refresh();
        if (refreshed) {
          try {
            return await send();
          } catch (retryError) {
            throw normalizeError(retryError);
          }
        }
      }
      throw normalized;
    }
  }

  return {
    request,
    refresh,
    get: <T>(path: string, query?: Record<string, unknown>) => request<T>(path, { method: 'GET', query }),
    post: <T>(path: string, body?: unknown, options: Omit<ApiRequestOptions, 'method' | 'body'> = {}) =>
      request<T>(path, { ...options, method: 'POST', body }),
    patch: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body }),
    put: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PUT', body }),
    del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
  };
}
