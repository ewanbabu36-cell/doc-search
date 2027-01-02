import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { getDatabase, sql } from '@docsearch/database';
import { AppError, ErrorCode } from '@docsearch/shared-core';
import { env } from '../../config/env.js';
import { authenticate, requireRoles, requireTenantId } from '../../plugins/auth-guard.js';
import { requireModuleCommercialAccess } from '../../plugins/commercial-guard.js';
import { parseWithSchema } from '../../plugins/request-validation.js';

const AnalyzeScanSchema = z.object({
  studyUid: z.string().trim().min(1).max(128),
  modality: z.enum(['CR', 'CT', 'MR', 'US', 'ECG']),
  patientUhId: z.string().trim().min(1).max(64),
  patientName: z.string().trim().min(1).max(200),
  scanCategory: z.string().trim().max(128).optional(),
  clinicalIndication: z.string().trim().max(1000).optional(),
  dicomWebUrl: z.string().url().max(1024).optional()
});

const ExternalFindingResponseSchema = z.object({
  primaryFinding: z.string().min(1),
  confidencePct: z.number().min(0).max(100),
  criticalAlert: z.boolean(),
  icd10Code: z.string().optional(),
  heatmapOverlay: z.record(z.string(), z.unknown()).nullable().optional(),
  clinicalRecommendation: z.string().optional(),
  engineName: z.string().min(1)
});

const CLINICAL_DIAGNOSTIC_ROLES = [
  'DOCTOR',
  'RADIOLOGIST',
  'HOD_RADIOLOGIST',
  'CONSULTANT_RADIOLOGIST',
  'RADIOLOGY_HOD',
  'LAB_TECHNICIAN',
  'HOSPITAL_ADMIN',
  'PARTNER_ADMIN',
  'SUPER_ADMIN',
  'COMPANY_ADMIN',
  'CHIEF_MEDICAL_OFFICER'
] as const;

const ALERT_VIEWING_ROLES = [
  'DOCTOR',
  'RADIOLOGIST',
  'HOD_RADIOLOGIST',
  'CONSULTANT_RADIOLOGIST',
  'NURSE',
  'LAB_TECHNICIAN',
  'HOSPITAL_ADMIN',
  'PARTNER_ADMIN',
  'SUPER_ADMIN',
  'COMPANY_ADMIN',
  'CHIEF_MEDICAL_OFFICER'
] as const;

export const radiologyAiRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', authenticate);
  fastify.addHook('preHandler', requireModuleCommercialAccess('RADIOLOGY_PACS'));

  // 1. Analyze DICOM / ECG Scan via Configured External Cleared Vision AI Adapter (Fail-Closed)
  fastify.post(
    '/api/v1/partner/radiology-ai/analyze-scan',
    { preHandler: [authenticate, requireRoles(...CLINICAL_DIAGNOSTIC_ROLES)] },
    async (request, reply) => {
      const tenantId = requireTenantId(request);
      const body = parseWithSchema<z.infer<typeof AnalyzeScanSchema>>(AnalyzeScanSchema, request.body, 'radiology AI scan analysis');

      const endpoint = env.RADIOLOGY_AI_ENDPOINT || process.env['RADIOLOGY_AI_ENDPOINT'];
      const apiKey = env.RADIOLOGY_AI_API_KEY || process.env['RADIOLOGY_AI_API_KEY'];

      if (!endpoint || !apiKey) {
        return reply.status(503).send({
          success: false,
          error: {
            code: 'FEATURE_NOT_CONFIGURED',
            message:
              'External radiology AI inference engine (RADIOLOGY_AI_ENDPOINT / RADIOLOGY_AI_API_KEY) is not configured. Synthetic diagnostic outputs are disabled.'
          }
        });
      }

      const startMs = Date.now();
      let upstreamRaw: unknown;
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`
          },
          body: JSON.stringify({
            tenantId,
            studyUid: body.studyUid,
            modality: body.modality,
            scanCategory: body.scanCategory,
            clinicalIndication: body.clinicalIndication,
            dicomWebUrl: body.dicomWebUrl
          }),
          signal: AbortSignal.timeout(15000)
        });
        if (!res.ok) {
          throw new AppError({
            message: `Radiology AI adapter returned HTTP ${res.status}`,
            code: ErrorCode.INTERNAL_SERVER_ERROR,
            statusCode: 502
          });
        }
        upstreamRaw = await res.json();
      } catch (err) {
        if (err instanceof AppError) throw err;
        fastify.log.error({ err }, '[RadiologyAI] Upstream inference error');
        return reply.status(502).send({
          success: false,
          error: {
            code: 'UPSTREAM_INFERENCE_FAILED',
            message: 'External radiology AI service could not complete analysis. Please perform manual radiologist review.'
          }
        });
      }

      const parsed = ExternalFindingResponseSchema.safeParse(upstreamRaw);
      if (!parsed.success) {
        return reply.status(502).send({
          success: false,
          error: {
            code: 'INVALID_UPSTREAM_RESPONSE',
            message: 'External radiology AI response failed clinical schema validation.'
          }
        });
      }

      const finding = parsed.data;
      const latencySeconds = Number(((Date.now() - startMs) / 1000).toFixed(2));
      const db = getDatabase();

      await db.execute(sql`
        INSERT INTO radiology_ai_findings (
          tenant_id, study_uid, modality, patient_uhid, patient_name,
          critical_alert, primary_finding, confidence_pct, heatmap_coordinates_json, status
        ) VALUES (
          ${tenantId}, ${body.studyUid}, ${body.modality}, ${body.patientUhId}, ${body.patientName},
          ${finding.criticalAlert}, ${finding.primaryFinding}, ${finding.confidencePct},
          ${JSON.stringify(finding.heatmapOverlay ?? null)}, 'REQUIRES_RADIOLOGIST_VERIFICATION'
        )
      `);

      return reply.status(201).send({
        success: true,
        message: 'External radiology AI analysis recorded. Mandatory radiologist verification required.',
        data: {
          studyUid: body.studyUid,
          modality: body.modality,
          patientUhId: body.patientUhId,
          patientName: body.patientName,
          criticalAlert: finding.criticalAlert,
          primaryFinding: finding.primaryFinding,
          confidencePercentage: finding.confidencePct,
          icd10Code: finding.icd10Code ?? null,
          heatmapOverlay: finding.heatmapOverlay ?? null,
          clinicalRecommendation: finding.clinicalRecommendation ?? null,
          analysisLatencySeconds: latencySeconds,
          requiresRadiologistSignOff: true,
          status: 'REQUIRES_RADIOLOGIST_VERIFICATION',
          aiEngine: finding.engineName
        }
      });
    }
  );

  // 2. Query Active Critical Red-Flag Findings & Alerts (Fail-Closed Multi-Tenant Scoped)
  fastify.get(
    '/api/v1/partner/radiology-ai/critical-findings/alerts',
    { preHandler: [authenticate, requireRoles(...ALERT_VIEWING_ROLES)] },
    async (request, reply) => {
      const tenantId = requireTenantId(request);
      const db = getDatabase();
      const res = await db.execute(sql`
        SELECT
          id, study_uid, modality, patient_uhid, patient_name,
          critical_alert, primary_finding, confidence_pct, status, created_at
        FROM radiology_ai_findings
        WHERE tenant_id = ${tenantId} AND critical_alert = TRUE
        ORDER BY created_at DESC
        LIMIT 20
      `);

      return reply.send({
        success: true,
        data: res.rows || []
      });
    }
  );
};
