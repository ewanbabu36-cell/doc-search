const API_BASE_URL = ((import.meta as any)?.env?.VITE_API_URL as string) || '';

export class ApiError extends Error {
  code: string;
  statusCode?: number;

  constructor(message: string, code = 'API_ERROR', statusCode?: number) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    if (statusCode !== undefined) {
      this.statusCode = statusCode;
    }
  }
}

export function getCsrfTokenFromCookie(): string {
  if (typeof document === 'undefined' || typeof document.cookie !== 'string') return '';
  for (const part of document.cookie.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    if (part.slice(0, eqIdx).trim() === 'docsearch_csrf_token') {
      try {
        return decodeURIComponent(part.slice(eqIdx + 1).trim());
      } catch {
        return part.slice(eqIdx + 1).trim();
      }
    }
  }
  return '';
}

export function getAuthToken(): string {
  if (typeof window === 'undefined') return '';
  const token = (
    window.localStorage?.getItem('docsearch_company_token') ||
    window.localStorage?.getItem('docsearch_auth_token') ||
    window.localStorage?.getItem('docsearch_partner_token') ||
    window.localStorage?.getItem('docsearch_sso_master_token') ||
    window.localStorage?.getItem('auth_token') ||
    window.localStorage?.getItem('token') ||
    window.sessionStorage?.getItem('docsearch_company_token') ||
    window.sessionStorage?.getItem('docsearch_auth_token') ||
    window.sessionStorage?.getItem('docsearch_partner_token') ||
    window.sessionStorage?.getItem('token') ||
    ''
  ).trim();

  if (!token || token === 'null' || token === 'undefined' || token === '[object Object]') {
    return '';
  }

  return token;
}

export function isMockFallbackAllowed(): boolean {
  return false;
}

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<{ success: boolean; data?: T; error?: { code: string; message: string } }> {
  try {
    const token = getAuthToken();
    const method = String(options.method || 'GET').toUpperCase();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string> || {})
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && !headers['x-csrf-token'] && !headers['X-CSRF-Token']) {
      const csrfToken = getCsrfTokenFromCookie();
      if (csrfToken) {
        headers['x-csrf-token'] = csrfToken;
      }
    }

    const res = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...options,
      credentials: options.credentials || 'include',
      headers
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return {
        success: false,
        error: err.error || { code: 'HTTP_ERROR', message: err.message || res.statusText }
      };
    }

    const json = await res.json();
    if (json && typeof json === 'object' && 'success' in json && typeof (json as any).success === 'boolean') {
      return json;
    }
    return { success: true, data: json as T };
  } catch (err: unknown) {
    return {
      success: false,
      error: { code: 'NETWORK_ERROR', message: err instanceof Error ? err.message : 'Network error' }
    };
  }
}

function isInternalApiUrl(input: RequestInfo | URL): boolean {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  if (raw.startsWith('/')) return true;
  if (API_BASE_URL && raw.startsWith(API_BASE_URL)) return true;
  try {
    if (typeof window !== 'undefined') {
      const target = new URL(raw, window.location.origin);
      if (target.origin === window.location.origin) return true;
      if (target.hostname === window.location.hostname && target.port === '4000') return true;
    }
  } catch {
    return false;
  }
  return false;
}

export async function secureFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  if (!isInternalApiUrl(input)) {
    return fetch(input, init);
  }
  const method = String(init.method || 'GET').toUpperCase();
  const headers = new Headers(init.headers);
  if (!headers.has('Authorization')) {
    const token = getAuthToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && !headers.has('x-csrf-token')) {
    const csrfToken = getCsrfTokenFromCookie();
    if (csrfToken) {
      headers.set('x-csrf-token', csrfToken);
    }
  }
  return fetch(input, {
    ...init,
    credentials: init.credentials || 'include',
    headers
  });
}

export async function apiCall<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const res = await apiRequest<T>(endpoint, options);
  if (!res.success || res.data === undefined) {
    const message = res.error?.message || 'API request failed';
    const code = res.error?.code || 'API_ERROR';
    throw new ApiError(message, code);
  }
  return res.data;
}
