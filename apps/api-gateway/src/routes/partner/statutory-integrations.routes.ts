import type { FastifyPluginAsync } from 'fastify';
import { authenticate, requireRoles } from '../../plugins/auth-guard.js';
import { orthancDicomWebClient } from '../../services/partner/OrthancDicomWebClient.js';

interface IntegrationCheck {
  id: string;
  label: string;
  requiredEnvVars: string[];
  configured: boolean;
  missingEnvVars: string[];
  failClosedBehavior: string;
}

function checkEnv(id: string, label: string, requiredEnvVars: string[], failClosedBehavior: string): IntegrationCheck {
  const missingEnvVars = requiredEnvVars.filter((k) => !String(process.env[k] || '').trim());
  return {
    id,
    label,
    requiredEnvVars,
    configured: missingEnvVars.length === 0,
    missingEnvVars,
    failClosedBehavior
  };
}

export const statutoryIntegrationsRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', authenticate);

  // Returns ONLY boolean configured flags & missing env var NAMES — never leaks secret values!
  fastify.get(
    '/api/v1/partner/integrations/statutory-readiness',
    {
      preHandler: [
        requireRoles('SUPER_ADMIN', 'COMPANY_ADMIN', 'HOSPITAL_ADMIN', 'HOSPITAL_DIRECTOR', 'CLINIC_ADMIN', 'PARTNER_ADMIN', 'CHIEF_FINANCIAL_OFFICER')
      ]
    },
    async () => {
      const checks: IntegrationCheck[] = [
        checkEnv(
          'ABDM',
          'NHA ABDM Gateway (M1–M3 ABHA/HIP/HIU)',
          ['ABDM_BASE_URL', 'ABDM_CLIENT_ID', 'ABDM_CLIENT_SECRET'],
          '503 when unconfigured; zero fake ABHA generation in production'
        ),
        checkEnv(
          'NHCX',
          'IRDAI / NHA NHCX Health Claims Exchange',
          ['HCX_BASE_URL', 'HCX_AUTH_TOKEN', 'HCX_PARTICIPANT_CODE'],
          '503 GATEWAY_NOT_CONFIGURED; zero simulated claim approvals'
        ),
        checkEnv(
          'PMJAY_TMS',
          'PM-JAY Transaction Management System (TMS)',
          ['PMJAY_TMS_BASE_URL', 'PMJAY_TMS_API_KEY'],
          '503 GATEWAY_NOT_CONFIGURED for live beneficiary check'
        ),
        checkEnv(
          'GST_IRP',
          'NIC / GSP GST E-Invoice IRP Submission',
          ['GST_IRP_BASE_URL', 'GST_IRP_AUTH_TOKEN'],
          'Local deterministic draft hash only (DRAFT_LOCAL_PENDING_IRP); 503 on live submission'
        ),
        checkEnv(
          'ORTHANC_PACS',
          'Orthanc / DCM4CHEE DICOMweb PACS Server',
          ['ORTHANC_BASE_URL'],
          '503 PACS_NOT_CONFIGURED; zero mock DICOM study fallback'
        ),
        checkEnv(
          'RADIOLOGY_AI',
          'Cleared External Radiology Vision AI Engine',
          ['RADIOLOGY_AI_ENDPOINT', 'RADIOLOGY_AI_API_KEY'],
          '503 FEATURE_NOT_CONFIGURED; zero fake pneumothorax/STEMI findings'
        ),
        checkEnv(
          'META_WHATSAPP',
          'Meta WhatsApp Business Cloud API',
          ['META_WA_ACCESS_TOKEN', 'META_WA_PHONE_NUMBER_ID'],
          'Explicit NOT_CONFIGURED delivery status'
        ),
        checkEnv(
          'SMTP',
          'Transactional Email (SMTP)',
          ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD'],
          'Email skipped/logged without fake success'
        )
      ];

      const pacsStatus = await orthancDicomWebClient.getStatus();

      return {
        success: true,
        data: {
          freePlatformMode: String(process.env['FREE_PLATFORM_MODE'] ?? 'true').toLowerCase() === 'true',
          configuredCount: checks.filter((c) => c.configured).length,
          totalCount: checks.length,
          integrations: checks,
          pacsLiveStatus: pacsStatus
        }
      };
    }
  );

  // Live Orthanc / DICOMweb PACS status & study query (fail-closed 503 when unconfigured)
  fastify.get(
    '/api/v1/partner/radiology/pacs/status',
    {
      preHandler: [
        requireRoles(
          'SUPER_ADMIN', 'COMPANY_ADMIN', 'HOSPITAL_ADMIN', 'HOSPITAL_DIRECTOR', 'PARTNER_ADMIN',
          'RADIOLOGIST', 'HOD_RADIOLOGIST', 'CONSULTANT_RADIOLOGIST', 'RADIOLOGY_HOD', 'DOCTOR'
        )
      ]
    },
    async () => {
      const status = await orthancDicomWebClient.getStatus();
      return { success: true, data: status };
    }
  );

  fastify.get(
    '/api/v1/partner/radiology/pacs/studies',
    {
      preHandler: [
        requireRoles(
          'SUPER_ADMIN', 'COMPANY_ADMIN', 'HOSPITAL_ADMIN', 'HOSPITAL_DIRECTOR', 'PARTNER_ADMIN',
          'RADIOLOGIST', 'HOD_RADIOLOGIST', 'CONSULTANT_RADIOLOGIST', 'RADIOLOGY_HOD', 'DOCTOR'
        )
      ]
    },
    async (request) => {
      const q = (request.query || {}) as { patientId?: string; accessionNumber?: string; modality?: string; limit?: number };
      const studies = await orthancDicomWebClient.queryStudies(q);
      return { success: true, data: studies };
    }
  );
};
