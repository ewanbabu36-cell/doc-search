const isLocalHost = (): boolean =>
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

function readEnv(key: string): string {
  const val = (import.meta as { env?: Record<string, string | undefined> })?.env?.[key];
  return typeof val === 'string' ? val.trim().replace(/\/+$/, '') : '';
}

export function getApiBaseUrl(): string {
  const envUrl = readEnv('VITE_API_URL');
  if (envUrl) return envUrl;
  if (typeof window !== 'undefined' && window.location.hostname) {
    if (isLocalHost()) {
      return `${window.location.protocol}//${window.location.hostname}:4000`;
    }
    return window.location.origin;
  }
  return '';
}
