const isLocalHost = (): boolean =>
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

function readEnv(key: string): string {
  const val = (import.meta as { env?: Record<string, string | undefined> })?.env?.[key];
  return typeof val === 'string' ? val.trim().replace(/\/+$/, '') : '';
}

export function getPartnerPortalUrl(path = ''): string {
  const base =
    readEnv('VITE_PARTNER_URL') ||
    (isLocalHost() ? 'http://localhost:5173' : 'https://partner.docsearch.health');
  if (!path) return base;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

export function getLandingPortalUrl(path = ''): string {
  const base =
    readEnv('VITE_LANDING_URL') ||
    (isLocalHost() ? 'http://localhost:5175' : 'https://docsearch.health');
  if (!path) return base;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

export function getPatientPortalUrl(path = ''): string {
  const base =
    readEnv('VITE_PATIENT_URL') ||
    (isLocalHost() ? 'http://localhost:5174' : 'https://patient.docsearch.health');
  if (!path) return base;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

export function getCompanyPortalUrl(path = ''): string {
  const base =
    readEnv('VITE_COMPANY_URL') ||
    (isLocalHost() ? 'http://localhost:5177' : 'https://hq.docsearch.health');
  if (!path) return base;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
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
