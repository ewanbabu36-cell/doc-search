import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { getDatabase, sql } from '@docsearch/database';
import { env } from '../../config/env.js';
import { authenticate, requireRoles, requireTenantId } from '../../plugins/auth-guard.js';
import { parseWithSchema } from '../../plugins/request-validation.js';

const NhcxPreAuthSchema = z.object({
  patientUhId: z.string().trim().min(1).max(64),
  patientName: z.string().trim().min(1).max(200),
  ipdAdmissionId: z.string().trim().max(64).optional(),
  payerName: z.string().trim().min(1).max(200),
  tpaName: z.string().trim().max(200).optional(),
  policyNumber: z.string().trim().min(1).max(128),
  primaryDiagnosisCode: z.string().trim().min(1).max(32),
  procedurePlanned: z.string().trim().min(1).max(500),
  estimatedAmount: z.coerce.number().finite().positive().max(100000000)
});

const NhcxDischargeClaimSchema = z.object({
  preAuthTransactionRef: z.string().trim().min(1).max(128),
  patientUhId: z.string().trim().min(1).max(64),
  patientName: z.string().trim().min(1).max(200),
  payerName: z.string().trim().min(1).max(200),
  policyNumber: z.string().trim().min(1).max(128),
  totalInvoiceAmount: z.coerce.number().finite().positive().max(100000000),
  finalDiagnosisIcd10: z.string().trim().min(1).max(32),
  dischargeDate: z.string().trim().max(64).optional()
});

const NHCX_AUTHORIZED_ROLES = [
  'BILLING_CLERK',
  'FINANCE_MANAGER',
  'HOSPITAL_ADMIN',
  'SUPER_ADMIN',
  'COMPANY_ADMIN'
] as const;

function getNhcxConfig(): { baseUrl: string; authToken: string; participantCode: string } | null {
  const baseUrl = env.HCX_BASE_URL || process.env['HCX_BASE_URL'];
  const authToken = env.HCX_AUTH_TOKEN || process.env['HCX_AUTH_TOKEN'];
  const participantCode = env.HCX_PARTICIPANT_CODE || process.env['HCX_PARTICIPANT_CODE'];
  if (!baseUrl || !authToken || !participantCode) return null;
  if (baseUrl.includes('hcx-mock-service')) return null;
  return { baseUrl: baseUrl.replace(/\/+$/, ''), authToken, participantCode };
}

export const nhcxInsuranceRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', authenticate);

  // 1. Initiate Pre-Auth via National Health Claims Exchange (Fail-Closed — Zero Simulated Approvals)
  fastify.post(
    '/api/v1/partner/insurance/nhcx/pre-auth/initiate',
    { preHandler: [authenticate, requireRoles(...NHCX_AUTHORIZED_ROLES)] },
    async (request, reply) => {
      const cfg = getNhcxConfig();
      if (!cfg) {
        return reply.status(503).send({
          success: false,
          error: {
            code: 'GATEWAY_NOT_CONFIGURED',
            message:
              'National Health Claims Exchange (NHCX) live gateway credentials (HCX_BASE_URL, HCX_PARTICIPANT_CODE, HCX_AUTH_TOKEN) are not configured. Simulated approvals are disabled.'
          }
        });
      }

      const tenantId = requireTenantId(request);
      const body = parseWithSchema<z.infer<typeof NhcxPreAuthSchema>>(NhcxPreAuthSchema, request.body, 'NHCX pre-auth request');
      const db = getDatabase();

      const upstreamRes = await fetch(`${cfg.baseUrl}/preauth/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.authToken}`,
          'X-HCX-Sender-Code': cfg.participantCode
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000)
      });

      if (!upstreamRes.ok) {
        const errText = await upstreamRes.text().catch(() => '');
        return reply.status(502).send({
          success: false,
          error: {
            code: 'NHCX_UPSTREAM_ERROR',
            message: `NHCX gateway rejected pre-auth request (HTTP ${upstreamRes.status}). ${errText.slice(0, 200)}`
          }
        });
      }

      const upstreamData = (await upstreamRes.json()) as Record<string, unknown>;
      const nhcxTxnRef = String(upstreamData['correlationId'] || upstreamData['nhcxTransactionRef'] || '');
      const fhirClaimBundleId = String(upstreamData['bundleId'] || '');
      if (!nhcxTxnRef) {
        return reply.status(502).send({
          success: false,
          error: {
            code: 'INVALID_NHCX_RESPONSE',
            message: 'NHCX upstream response missing correlation transaction reference.'
          }
        });
      }

      await db.execute(sql`
        INSERT INTO nhcx_claim_transactions (
          tenant_id, patient_uhid, patient_name, ipd_admission_id, payer_name, tpa_name,
          policy_number, claim_type, requested_amount, approved_amount, nhcx_transaction_ref,
          fhir_claim_bundle_id, status, adjudication_notes
        ) VALUES (
          ${tenantId}, ${body.patientUhId}, ${body.patientName},
          ${body.ipdAdmissionId ?? null}, ${body.payerName},
          ${body.tpaName ?? null}, ${body.policyNumber},
          'PRE_AUTH', ${body.estimatedAmount}, ${null}, ${nhcxTxnRef},
          ${fhirClaimBundleId || null}, 'SUBMITTED_AWAITING_PAYER',
          ${'Submitted to live NHCX gateway. Awaiting payer adjudication callback.'}
        )
      `);

      return reply.status(202).send({
        success: true,
        message: 'NHCX pre-authorization submitted. Awaiting live payer adjudication response.',
        data: {
          nhcxTransactionRef: nhcxTxnRef,
          fhirClaimBundleId: fhirClaimBundleId || null,
          status: 'SUBMITTED_AWAITING_PAYER',
          requestedAmount: body.estimatedAmount,
          payer: body.payerName,
          tpa: body.tpaName ?? null,
          policyNumber: body.policyNumber,
          nhcxGatewayTimestamp: new Date().toISOString()
        }
      });
    }
  );

  // 2. Submit Final Clinical Discharge Bundle via Live NHCX Gateway (Fail-Closed)
  fastify.post(
    '/api/v1/partner/insurance/nhcx/claim/submit-discharge-bundle',
    { preHandler: [authenticate, requireRoles(...NHCX_AUTHORIZED_ROLES)] },
    async (request, reply) => {
      const cfg = getNhcxConfig();
      if (!cfg) {
        return reply.status(503).send({
          success: false,
          error: {
            code: 'GATEWAY_NOT_CONFIGURED',
            message:
              'National Health Claims Exchange (NHCX) live gateway credentials (HCX_BASE_URL, HCX_PARTICIPANT_CODE, HCX_AUTH_TOKEN) are not configured. Simulated settlements are disabled.'
          }
        });
      }

      const tenantId = requireTenantId(request);
      const body = parseWithSchema<z.infer<typeof NhcxDischargeClaimSchema>>(NhcxDischargeClaimSchema, request.body, 'NHCX discharge claim request');
      const db = getDatabase();

      const preAuthRes = await db.execute(sql`
        SELECT id, approved_amount FROM nhcx_claim_transactions
        WHERE tenant_id = ${tenantId}
          AND nhcx_transaction_ref = ${body.preAuthTransactionRef}
          AND claim_type = 'PRE_AUTH'
        LIMIT 1
      `);
      if (!preAuthRes.rows || preAuthRes.rows.length === 0) {
        return reply.status(404).send({
          success: false,
          error: {
            code: 'PRE_AUTH_NOT_FOUND',
            message: `Pre-authorization transaction '${body.preAuthTransactionRef}' not found for this facility.`
          }
        });
      }

      const upstreamRes = await fetch(`${cfg.baseUrl}/claim/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.authToken}`,
          'X-HCX-Sender-Code': cfg.participantCode
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000)
      });

      if (!upstreamRes.ok) {
        const errText = await upstreamRes.text().catch(() => '');
        return reply.status(502).send({
          success: false,
          error: {
            code: 'NHCX_UPSTREAM_ERROR',
            message: `NHCX gateway rejected discharge claim (HTTP ${upstreamRes.status}). ${errText.slice(0, 200)}`
          }
        });
      }

      const upstreamData = (await upstreamRes.json()) as Record<string, unknown>;
      const dischargeClaimRef = String(upstreamData['correlationId'] || upstreamData['claimRef'] || '');
      if (!dischargeClaimRef) {
        return reply.status(502).send({
          success: false,
          error: {
            code: 'INVALID_NHCX_RESPONSE',
            message: 'NHCX upstream response missing claim correlation reference.'
          }
        });
      }

      await db.execute(sql`
        INSERT INTO nhcx_claim_transactions (
          tenant_id, patient_uhid, patient_name, payer_name, policy_number,
          claim_type, requested_amount, approved_amount, nhcx_transaction_ref,
          status, adjudication_notes
        ) VALUES (
          ${tenantId}, ${body.patientUhId}, ${body.patientName},
          ${body.payerName}, ${body.policyNumber},
          'DISCHARGE_CLAIM', ${body.totalInvoiceAmount}, ${null},
          ${dischargeClaimRef}, 'SUBMITTED_AWAITING_PAYER',
          ${'Discharge claim submitted to live NHCX gateway. Awaiting payer settlement response.'}
        )
      `);

      return reply.status(202).send({
        success: true,
        message: 'Discharge claim submitted to live NHCX gateway. Awaiting payer adjudication.',
        data: {
          settlementTransactionRef: dischargeClaimRef,
          preAuthReference: body.preAuthTransactionRef,
          totalClaimAmount: body.totalInvoiceAmount,
          settlementStatus: 'SUBMITTED_AWAITING_PAYER',
          settlementTimestamp: new Date().toISOString()
        }
      });
    }
  );

  // 3. Query Real Persisted Adjudication Status (Multi-Tenant Isolated, Fail-Closed)
  fastify.get(
    '/api/v1/partner/insurance/nhcx/claim/:claimId/adjudication-status',
    { preHandler: [authenticate, requireRoles(...NHCX_AUTHORIZED_ROLES)] },
    async (request, reply) => {
      const tenantId = requireTenantId(request);
      const { claimId } = request.params as { claimId: string };
      const db = getDatabase();

      const res = await db.execute(sql`
        SELECT * FROM nhcx_claim_transactions
        WHERE tenant_id = ${tenantId}
          AND nhcx_transaction_ref = ${claimId}
        LIMIT 1
      `);
      const record = res.rows?.[0] as Record<string, unknown> | undefined;

      if (!record) {
        return reply.status(404).send({
          success: false,
          error: {
            code: 'CLAIM_NOT_FOUND',
            message: `NHCX Claim transaction '${claimId}' not found for this facility.`
          }
        });
      }

      const status = String(record['status'] || 'UNKNOWN');
      const approvedRaw = record['approved_amount'];
      return reply.status(200).send({
        success: true,
        data: {
          claimId,
          status,
          requestedAmount: Number(record['requested_amount']),
          approvedAmount: approvedRaw !== null && approvedRaw !== undefined ? Number(approvedRaw) : null,
          tpaName: record['tpa_name'] ?? null,
          policyNumber: record['policy_number'] ?? null,
          adjudicationNotes: record['adjudication_notes'] ?? null,
          isAdjudicationComplete: status === 'ADJUDICATED' || status === 'SETTLED' || status === 'REJECTED'
        }
      });
    }
  );
};
