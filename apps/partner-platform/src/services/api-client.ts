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

export function isTokenExpired(token: string): boolean {
  if (!token || !token.includes('.') || token.startsWith('offline.')) return true;
  try {
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[1]) return true;
    const base64Url = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64Url)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    const payload = JSON.parse(jsonPayload);
    if (!payload.exp) return false;
    return Date.now() >= (payload.exp * 1000) - 30000; // 30-second buffer
  } catch {
    return false;
  }
}

export function clearAllAuthTokens(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('docsearch:auth_logout'));
  } catch {}
  try {
    window.localStorage?.removeItem('docsearch_auth_token');
    window.localStorage?.removeItem('docsearch_partner_token');
    window.localStorage?.removeItem('auth_token');
    window.localStorage?.removeItem('token');
    window.localStorage?.removeItem('docsearch_auth_session');
    window.localStorage?.removeItem('docsearch_partner_session');
    window.sessionStorage?.removeItem('docsearch_auth_token');
    window.sessionStorage?.removeItem('docsearch_partner_token');
    window.sessionStorage?.removeItem('auth_token');
  } catch {}
}

export function getAuthToken(): string {
  if (typeof window === 'undefined') return '';
  const token = (
    window.localStorage?.getItem('docsearch_auth_token') ||
    window.localStorage?.getItem('docsearch_partner_token') ||
    window.localStorage?.getItem('docsearch_company_token') ||
    window.localStorage?.getItem('docsearch_sso_master_token') ||
    window.localStorage?.getItem('docsearch_patient_token') ||
    window.localStorage?.getItem('auth_token') ||
    window.localStorage?.getItem('token') ||
    window.sessionStorage?.getItem('docsearch_auth_token') ||
    window.sessionStorage?.getItem('docsearch_partner_token') ||
    window.sessionStorage?.getItem('docsearch_company_token') ||
    window.sessionStorage?.getItem('auth_token') ||
    window.sessionStorage?.getItem('token') ||
    ''
  ).trim();

  // Guard against invalid string literal representations commonly set by buggy string interpolation
  if (!token || token === 'null' || token === 'undefined' || token === '[object Object]') {
    return '';
  }

  if (token && isTokenExpired(token)) {
    try {
      window.localStorage?.removeItem('docsearch_auth_token');
      window.localStorage?.removeItem('docsearch_partner_token');
    } catch {}
    return '';
  }
  return token;
}

let tokenRefreshPromise: Promise<string> | null = null;

export async function ensureAuthToken(): Promise<string> {
  const existing = getAuthToken();
  if (existing && !isTokenExpired(existing)) return existing;

  if (typeof window === 'undefined') return '';

  if (tokenRefreshPromise) {
    return tokenRefreshPromise;
  }

  tokenRefreshPromise = (async () => {
    try {
      // Attempt silent refresh only when an explicit refresh token exists (no hardcoded credentials)
      const refreshToken = window.localStorage?.getItem('docsearch_refresh_token');
      if (refreshToken && refreshToken.trim().length > 0) {
        const res = await fetch(`${API_BASE_URL}/api/v1/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken })
        });
        const json = await res.json().catch(() => null);
        if (json?.data?.accessToken) {
          window.localStorage?.setItem('docsearch_auth_token', json.data.accessToken);
          if (json?.data?.refreshToken) {
            window.localStorage?.setItem('docsearch_refresh_token', json.data.refreshToken);
          }
          return json.data.accessToken as string;
        }
      }
    } catch (err) {
      console.warn('Silent auth token refresh note:', err);
    } finally {
      tokenRefreshPromise = null;
    }
    return '';
  })();

  return tokenRefreshPromise;
}

export function isMockFallbackAllowed(): boolean {
  return false;
}

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {},
  isRetry = false
): Promise<{ success: boolean; data?: T; error?: { code: string; message: string } }> {
  try {
    let token = getAuthToken();
    if (!token && typeof window !== 'undefined') {
      token = await ensureAuthToken();
    }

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
      const errMsg =
        (typeof err?.error === 'string' ? err.error : err?.error?.message) ||
        err?.message ||
        res.statusText ||
        'Request failed';
      const errCode =
        (typeof err?.error === 'object' && err?.error !== null && err.error.code)
          ? err.error.code
          : err?.errorCode || err?.code || 'HTTP_ERROR';
      const isAuthIssue =
        res.status === 401 ||
        errMsg.includes('Authorization') ||
        errMsg.includes('expired') ||
        errMsg.includes('token');

      // Auto-retry once with refreshed token on 401
      if (isAuthIssue && !isRetry && typeof window !== 'undefined') {
        clearAllAuthTokens();
        const freshToken = await ensureAuthToken();
        if (freshToken) {
          return apiRequest<T>(endpoint, options, true);
        }
      }

      if (!isMockFallbackAllowed()) {
        throw new ApiError(errMsg, errCode, res.status);
      }

      return {
        success: false,
        error:
          typeof err?.error === 'object' && err?.error !== null
            ? err.error
            : { code: errCode, message: errMsg }
      };
    }

    const json = await res.json();
    if (json && typeof json === 'object' && 'success' in json && typeof (json as any).success === 'boolean') {
      return json;
    }
    return { success: true, data: json as T };
  } catch (err: unknown) {
    if (!isMockFallbackAllowed()) {
      if (err instanceof ApiError) throw err;
      throw new ApiError(err instanceof Error ? err.message : 'Network error', 'NETWORK_ERROR');
    }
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
