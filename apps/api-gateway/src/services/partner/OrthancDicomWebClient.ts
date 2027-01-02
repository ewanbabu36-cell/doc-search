import { AppError, ErrorCode } from '@docsearch/shared-core';

export interface OrthancConfig {
  baseUrl: string;
  username?: string | undefined;
  password?: string | undefined;
  timeoutMs: number;
}

export class OrthancDicomWebClient {
  private getConfig(): OrthancConfig | null {
    const baseUrl = (process.env['ORTHANC_BASE_URL'] || process.env['DICOMWEB_BASE_URL'] || '').trim().replace(/\/+$/, '');
    if (!baseUrl) return null;
    return {
      baseUrl,
      username: process.env['ORTHANC_USERNAME'],
      password: process.env['ORTHANC_PASSWORD'],
      timeoutMs: Math.max(2000, Math.min(30000, Number(process.env['ORTHANC_TIMEOUT_MS'] || 8000)))
    };
  }

  public isConfigured(): boolean {
    return this.getConfig() !== null;
  }

  private buildHeaders(cfg: OrthancConfig): Record<string, string> {
    const headers: Record<string, string> = { Accept: 'application/dicom+json, application/json' };
    if (cfg.username && cfg.password) {
      headers['Authorization'] = `Basic ${Buffer.from(`${cfg.username}:${cfg.password}`, 'utf8').toString('base64')}`;
    }
    return headers;
  }

  public async getStatus(): Promise<{ configured: boolean; reachable: boolean; engine: string; missingEnvVars: string[]; system?: Record<string, unknown> }> {
    const cfg = this.getConfig();
    if (!cfg) {
      return {
        configured: false,
        reachable: false,
        engine: 'ORTHANC_DICOMWEB',
        missingEnvVars: ['ORTHANC_BASE_URL']
      };
    }

    try {
      const res = await fetch(`${cfg.baseUrl}/system`, {
        headers: this.buildHeaders(cfg),
        signal: AbortSignal.timeout(cfg.timeoutMs)
      });
      if (!res.ok) {
        return { configured: true, reachable: false, engine: 'ORTHANC_DICOMWEB', missingEnvVars: [] };
      }
      const sys = (await res.json()) as Record<string, unknown>;
      return {
        configured: true,
        reachable: true,
        engine: 'ORTHANC_DICOMWEB',
        missingEnvVars: [],
        system: {
          name: sys['Name'],
          version: sys['Version'],
          dicomAet: sys['DicomAet'],
          dicomPort: sys['DicomPort']
        }
      };
    } catch {
      return { configured: true, reachable: false, engine: 'ORTHANC_DICOMWEB', missingEnvVars: [] };
    }
  }

  public async queryStudies(params: { patientId?: string | undefined; accessionNumber?: string | undefined; modality?: string | undefined; limit?: number | undefined }) {
    const cfg = this.getConfig();
    if (!cfg) {
      throw new AppError({
        code: ErrorCode.SERVICE_UNAVAILABLE,
        statusCode: 503,
        message: 'PACS_NOT_CONFIGURED: Configure ORTHANC_BASE_URL (or deploy infra/pacs/docker-compose.orthanc.yml) before querying live DICOMweb studies.'
      });
    }

    const qs = new URLSearchParams();
    if (params.patientId) qs.set('PatientID', params.patientId);
    if (params.accessionNumber) qs.set('AccessionNumber', params.accessionNumber);
    if (params.modality) qs.set('ModalitiesInStudy', params.modality);
    qs.set('limit', String(Math.max(1, Math.min(100, Number(params.limit || 25)))));

    const res = await fetch(`${cfg.baseUrl}/dicom-web/studies?${qs.toString()}`, {
      headers: this.buildHeaders(cfg),
      signal: AbortSignal.timeout(cfg.timeoutMs)
    });
    if (!res.ok) {
      throw new AppError({
        code: ErrorCode.SERVICE_UNAVAILABLE,
        statusCode: 502,
        message: `Orthanc DICOMweb QIDO-RS returned HTTP ${res.status}.`
      });
    }
    const raw = (await res.json()) as unknown[];
    return Array.isArray(raw) ? raw : [];
  }
}

export const orthancDicomWebClient = new OrthancDicomWebClient();
