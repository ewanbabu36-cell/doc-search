import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { getDatabase, withSecurityContext, sql } from '@docsearch/database';
import { authenticate, requireRoles, requireTenantId } from '../../plugins/auth-guard.js';
import { requireModuleCommercialAccess } from '../../plugins/commercial-guard.js';
import { auditRepository } from '../../repositories/core/AuditRepository.js';
import { parseWithSchema } from '../../plugins/request-validation.js';
import { departmentChargeService } from '../../services/partner/DepartmentChargeService.js';

const IcuChargeSchema = z.object({
  patientId: z.string().trim().uuid('Valid patient UUID required'),
  encounterId: z.string().trim().uuid().optional().nullable(),
  admissionId: z.string().trim().uuid().optional().nullable(),
  notes: z.string().trim().max(500).optional(),
  items: z.array(z.object({
    description: z.string().trim().min(1).max(255),
    serviceCode: z.string().trim().max(100).optional(),
    quantity: z.coerce.number().finite().positive().max(1000).default(1),
    unitPrice: z.coerce.number().finite().nonnegative().optional()
  })).min(1)
});

const IngestTelemetrySchema = z.object({
  bedNumber: z.string().trim().min(1).max(64),
  patientUhId: z.string().trim().min(1).max(64),
  patientName: z.string().trim().min(1).max(200),
  heartRate: z.coerce.number().finite().min(10).max(300),
  systolicBp: z.coerce.number().finite().min(30).max(320),
  respiratoryRate: z.coerce.number().finite().min(2).max(100),
  spo2: z.coerce.number().finite().min(20).max(100),
  temperature: z.coerce.number().finite().min(25).max(46),
  avpu: z.enum(['ALERT', 'VOICE', 'PAIN', 'UNRESPONSIVE'])
});

const DispatchRrtSchema = z.object({
  bedNumber: z.string().trim().min(1).max(64),
  codeType: z.string().trim().min(1).max(64),
  clinicalReason: z.string().trim().min(1).max(500),
  leadIntensivist: z.string().trim().min(1).max(200)
});

function calculateNews2(hr: number, sbp: number, rr: number, spo2: number, temp: number, avpu: string): { score: number; risk: string } {
  let score = 0;

  if (rr <= 8) score += 3;
  else if (rr >= 9 && rr <= 11) score += 1;
  else if (rr >= 21 && rr <= 24) score += 2;
  else if (rr >= 25) score += 3;

  if (spo2 <= 91) score += 3;
  else if (spo2 >= 92 && spo2 <= 93) score += 2;
  else if (spo2 >= 94 && spo2 <= 95) score += 1;

  if (temp <= 35.0) score += 3;
  else if (temp >= 35.1 && temp <= 36.0) score += 1;
  else if (temp >= 38.1 && temp <= 39.0) score += 1;
  else if (temp >= 39.1) score += 2;

  if (sbp <= 90) score += 3;
  else if (sbp >= 91 && sbp <= 100) score += 2;
  else if (sbp >= 101 && sbp <= 110) score += 1;
  else if (sbp >= 220) score += 3;

  if (hr <= 40) score += 3;
  else if (hr >= 41 && hr <= 50) score += 1;
  else if (hr >= 91 && hr <= 110) score += 1;
  else if (hr >= 111 && hr <= 130) score += 2;
  else if (hr >= 131) score += 3;

  if (avpu !== 'ALERT') score += 3;

  let risk = 'LOW';
  if (score >= 7) risk = 'CRITICAL_HIGH_RISK';
  else if (score >= 5) risk = 'MEDIUM_ELEVATED_RISK';
  else if (score >= 1) risk = 'LOW_MONITOR';

  return { score, risk };
}

const ICU_CLINICAL_ROLES = [
  'DOCTOR',
  'NURSE',
  'STAFF_NURSE',
  'INTENSIVIST',
  'CHIEF_MEDICAL_OFFICER',
  'HOSPITAL_DIRECTOR',
  'HOSPITAL_ADMIN',
  'PARTNER_ADMIN',
  'SUPER_ADMIN'
] as const;

export const smartIcuRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', authenticate);
  fastify.addHook('preHandler', requireModuleCommercialAccess('EMERGENCY_ICU'));
  fastify.addHook('preHandler', requireRoles(...ICU_CLINICAL_ROLES));

  // 1. Ingest Continuous Vitals & Calculate Real-Time NEWS2 / Sepsis Risk Score (Strict Physiological Validation)
  fastify.post('/api/v1/partner/smart-icu/telemetry/ingest', async (request, reply) => {
    const tenantId = requireTenantId(request);
    const body = parseWithSchema<z.infer<typeof IngestTelemetrySchema>>(IngestTelemetrySchema, request.body, 'ICU vital telemetry');

    const { score, risk } = calculateNews2(
      body.heartRate,
      body.systolicBp,
      body.respiratoryRate,
      body.spo2,
      body.temperature,
      body.avpu
    );
    const requiresRapidResponse = score >= 7;

    await withSecurityContext(getDatabase(), request.session, (tx) =>
      tx.execute(sql`
        INSERT INTO smart_icu_telemetry_logs (
          tenant_id, bed_number, patient_uhid, patient_name,
          heart_rate, systolic_bp, respiratory_rate, spo2, temperature, avpu,
          news2_score, deterioration_risk
        ) VALUES (
          ${tenantId}, ${body.bedNumber}, ${body.patientUhId}, ${body.patientName},
          ${body.heartRate}, ${body.systolicBp}, ${body.respiratoryRate}, ${body.spo2}, ${body.temperature}, ${body.avpu},
          ${score}, ${risk}
        )
      `)
    );

    return reply.status(201).send({
      success: true,
      message: 'Bedside telemetry ingested and NEWS2 score evaluated',
      data: {
        bedNumber: body.bedNumber,
        patientUhId: body.patientUhId,
        patientName: body.patientName,
        news2Score: score,
        deteriorationRisk: risk,
        requiresRapidResponseTeam: requiresRapidResponse,
        clinicalActionProtocol: requiresRapidResponse
          ? 'CRITICAL ALERT: Emergency Bedside Review by Intensivist within 15 Mins. Order ABG, Serum Lactate & IV Sepsis Resuscitation.'
          : 'Standard continuous monitoring protocol active.',
        timestamp: new Date().toISOString()
      }
    });
  });

  // 2. Query Deterioration Early Warning Radar (Fail-Closed Multi-Bed ICU Grid - Tenant Scoped)
  fastify.get('/api/v1/partner/smart-icu/deterioration-radar', async (request, reply) => {
    const tenantId = requireTenantId(request);
    const db = getDatabase();
    const res = await db.execute(sql`
      SELECT DISTINCT ON (bed_number)
        id, bed_number, patient_uhid, patient_name,
        heart_rate, systolic_bp, respiratory_rate, spo2, temperature, avpu,
        news2_score, deterioration_risk, created_at
      FROM smart_icu_telemetry_logs
      WHERE tenant_id = ${tenantId}
      ORDER BY bed_number, created_at DESC
      LIMIT 20
    `);

    return reply.send({
      success: true,
      data: res.rows || []
    });
  });

  // 3. Dispatch Rapid Response Team (RRT) / Code Blue (Audited & Fail-Closed)
  fastify.post(
    '/api/v1/partner/smart-icu/rrt/dispatch-code',
    { preHandler: [requireRoles('DOCTOR', 'NURSE', 'CHIEF_MEDICAL_OFFICER', 'HOSPITAL_ADMIN', 'SUPER_ADMIN')] },
    async (request, reply) => {
      const body = parseWithSchema<z.infer<typeof DispatchRrtSchema>>(DispatchRrtSchema, request.body, 'RRT dispatch request');
      const dispatchRef = `RRT-${Date.now().toString().slice(-8)}`;
      const session = request.session;

      await auditRepository.recordEvent(
        {
          eventType: 'CLINICAL_CODE_BLUE_DISPATCHED',
          resourceType: 'icu_bed',
          resourceId: body.bedNumber,
          tenantId: session.tenantId,
          branchId: session.branchId,
          metadata: {
            dispatchReference: dispatchRef,
            bedNumber: body.bedNumber,
            codeType: body.codeType,
            leadIntensivist: body.leadIntensivist,
            clinicalReason: body.clinicalReason
          }
        },
        session
      );

      return reply.status(201).send({
        success: true,
        message: `Rapid Response Team dispatch logged for ${body.bedNumber}`,
        data: {
          dispatchReference: dispatchRef,
          bedNumber: body.bedNumber,
          codeType: body.codeType,
          assignedLead: body.leadIntensivist,
          status: 'DISPATCH_LOGGED',
          dispatchTimestamp: new Date().toISOString()
        }
      });
    }
  );

  // 4. Active Code Blue & Rapid Response Dispatch Log (Real PostgreSQL Audit Events, Tenant Scoped)
  fastify.get('/api/v1/partner/smart-icu/rrt/active-dispatches', async (request, reply) => {
    const tenantId = requireTenantId(request);
    const db = getDatabase();
    const res = await db.execute(sql`
      SELECT id, resource_id, metadata, occurred_at
      FROM core.audit_events
      WHERE tenant_id = ${tenantId}
        AND event_type = 'CLINICAL_CODE_BLUE_DISPATCHED'
      ORDER BY occurred_at DESC
      LIMIT 25
    `);

    const rows = ((res as { rows?: Array<Record<string, unknown>> })?.rows || []).map((r) => {
      const meta = (r['metadata'] || {}) as Record<string, unknown>;
      return {
        dispatchReference: meta['dispatchReference'] || r['id'],
        bedNumber: meta['bedNumber'] || r['resource_id'],
        codeType: meta['codeType'] || null,
        assignedLead: meta['leadIntensivist'] || null,
        clinicalReason: meta['clinicalReason'] || null,
        status: 'DISPATCH_LOGGED',
        dispatchTimestamp: r['occurred_at']
      };
    });

    return reply.status(200).send({
      success: true,
      message: 'Rapid response team dispatch log retrieved',
      data: rows
    });
  });

  // 5. ICU Charge Entry -> Unified Cashier Pending Bill (NO payment collection at ICU)
  fastify.post('/api/v1/partner/smart-icu/charges', async (request, reply) => {
    const tenantId = requireTenantId(request);
    const body = parseWithSchema<z.infer<typeof IcuChargeSchema>>(IcuChargeSchema, request.body, 'ICU charge entry');
    const result = await withSecurityContext(getDatabase(), request.session, (tx) =>
      departmentChargeService.captureDepartmentCharge({
        tenantId,
        branchId: request.session.branchId,
        patientId: body.patientId,
        encounterId: body.encounterId ?? null,
        admissionId: body.admissionId ?? null,
        sourceDomain: 'ICU',
        capturedBy: request.session.userId || 'ICU_STAFF',
        notes: body.notes,
        items: body.items
      }, tx)
    );

    return reply.status(201).send({
      success: true,
      message: 'ICU charge entry posted to patient running bill (awaiting central Cashier collection).',
      data: result
    });
  });
};
