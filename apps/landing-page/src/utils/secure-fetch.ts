const API_BASE_URL = (((import.meta as { env?: Record<string, string | undefined> })?.env?.['VITE_API_URL']) || '').trim().replace(/\/+$/, '');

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

export async function secureFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  if (!isInternalApiUrl(input)) {
    return fetch(input, init);
  }
  const method = String(init.method || 'GET').toUpperCase();
  const headers = new Headers(init.headers);
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && !headers.has('x-csrf-token')) {
    const csrf = getCsrfTokenFromCookie();
    if (csrf) headers.set('x-csrf-token', csrf);
  }
  return fetch(input, {
    ...init,
    credentials: init.credentials || 'include',
    headers
  });
}
