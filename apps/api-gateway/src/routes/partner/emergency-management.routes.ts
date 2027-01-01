import { type FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { getDatabase, sql } from '@docsearch/database';
import { emergencyManagementService } from '../../services/partner/EmergencyManagementService.js';
import { authenticate, requirePermission, requireRoles, requireTenantId } from '../../plugins/auth-guard.js';
import { requireModuleCommercialAccess } from '../../plugins/commercial-guard.js';
import { parseWithSchema } from '../../plugins/request-validation.js';
import {
  type EmergencyRegistrationInput,
  type EmergencyTriageInput,
  type EmergencyTreatmentInput,
  type EmergencyDispositionInput
} from '../../repositories/partner/EmergencyManagementRepository.js';

const EmergencyLooseSchema = z.object({}).passthrough();
const AmbulanceTelemetrySchema = z.object({
  vehicleNumber: z.string().trim().min(1).max(64),
  patientName: z.string().trim().min(1).max(200),
  latitude: z.coerce.number().finite().min(-90).max(90),
  longitude: z.coerce.number().finite().min(-180).max(180),
  etaMinutes: z.coerce.number().finite().min(0).max(1440),
  heartRate: z.coerce.number().finite().min(10).max(350),
  spo2: z.coerce.number().finite().min(20).max(100),
  bloodPressure: z.string().trim().min(3).max(32)
});
const StageTraumaBaySchema = z.object({
  vehicleNumber: z.string().trim().min(1).max(64),
  patientName: z.string().trim().min(1).max(200).optional(),
  traumaSeverity: z.string().trim().max(64).optional(),
  bloodUnitsRequested: z.coerce.number().int().min(0).max(50).optional(),
  otReserved: z.string().trim().min(1).max(128).optional()
});

export const emergencyManagementRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireModuleCommercialAccess('EMERGENCY_ICU'));

  // 1. Emergency Work Queue
  fastify.get(
    '/api/v1/partner/emergency/queue',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'read')]
    },
    async (request) => {
      const query = request.query as { status?: string; priority?: string };
      const data = await emergencyManagementService.getQueue(request.session, query?.status, query?.priority);
      return { success: true, data };
    }
  );


  // 1b. Emergency Triage Queue Alias
  fastify.get(
    '/api/v1/partner/emergency/triage-queue',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'read')]
    },
    async (request) => {
      const query = request.query as { status?: string; priority?: string };
      const data = await emergencyManagementService.getQueue(request.session, query?.status, query?.priority);
      return { success: true, data };
    }
  );

  // 2. Emergency Registration
  fastify.post(
    '/api/v1/partner/emergency/registrations',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create')]
    },
    async (request, reply) => {
      const payload = parseWithSchema<Omit<EmergencyRegistrationInput, 'tenantId'>>(EmergencyLooseSchema, request.body, 'emergency registration');
      const data = await emergencyManagementService.registerEmergencyPatient(payload, request.session);
      reply.status(201);
      return { success: true, data };
    }
  );

  // 3. Record Triage Assessment
  fastify.post(
    '/api/v1/partner/emergency/encounters/:id/triage',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create')]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const payload = parseWithSchema<Omit<EmergencyTriageInput, 'tenantId' | 'encounterId' | 'triageNurseId'>>(EmergencyLooseSchema, request.body, 'emergency triage');
      const data = await emergencyManagementService.recordTriage({
        ...payload,
        encounterId: id
      }, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'ENCOUNTER_NOT_FOUND', message: 'Emergency encounter not found' } };
      }
      return { success: true, data };
    }
  );

  // 4. Record Emergency Treatment & Orders
  fastify.post(
    '/api/v1/partner/emergency/encounters/:id/treatments',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create')]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const payload = parseWithSchema<Omit<EmergencyTreatmentInput, 'tenantId' | 'encounterId' | 'clinicianId'>>(EmergencyLooseSchema, request.body, 'emergency treatment');
      const data = await emergencyManagementService.recordTreatment({
        ...payload,
        encounterId: id
      }, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'ENCOUNTER_NOT_FOUND', message: 'Emergency encounter not found' } };
      }
      return { success: true, data };
    }
  );

  // 5. Emergency Disposition
  fastify.post(
    '/api/v1/partner/emergency/encounters/:id/disposition',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'update')]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const payload = parseWithSchema<Omit<EmergencyDispositionInput, 'tenantId' | 'encounterId' | 'clinicianId'>>(EmergencyLooseSchema, request.body, 'emergency disposition');
      const data = await emergencyManagementService.recordDisposition({
        ...payload,
        encounterId: id
      }, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'ENCOUNTER_NOT_FOUND', message: 'Emergency encounter not found' } };
      }
      return { success: true, data };
    }
  );

  // 6. Patient Emergency History
  fastify.get(
    '/api/v1/partner/patients/:id/emergency-history',
    {
      preHandler: [authenticate, requirePermission('clinical:patients', 'read')]
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const data = await emergencyManagementService.getPatientEmergencyHistory(request.session, id);
      return { success: true, data };
    }
  );

  const EMERGENCY_STAFF_ROLES = [
    'DOCTOR',
    'NURSE',
    'CHIEF_MEDICAL_OFFICER',
    'HOSPITAL_ADMIN',
    'SUPER_ADMIN',
    'COMPANY_ADMIN'
  ] as const;

  // 7. 5G Smart Ambulance Tele-Emergency Telemetry Stream
  // 🛡️ Guarded: Only authorized emergency clinical personnel can ingest ambulance vitals and telemetry
  fastify.post(
    '/api/v1/partner/emergency/ambulance/telemetry-stream',
    { preHandler: [authenticate, requireRoles(...EMERGENCY_STAFF_ROLES)] },
    async (request, reply) => {
      const tenantId = requireTenantId(request);
      const body = parseWithSchema<z.infer<typeof AmbulanceTelemetrySchema>>(AmbulanceTelemetrySchema, request.body, 'ambulance telemetry');

      const db = getDatabase();
      await db.execute(sql`
        INSERT INTO smart_ambulance_missions (
          tenant_id, ambulance_vehicle_number, patient_name,
          gps_latitude, gps_longitude, eta_minutes,
          vital_heart_rate, vital_spo2, vital_bp, status
        ) VALUES (
          ${tenantId}, ${body.vehicleNumber}, ${body.patientName},
          ${body.latitude}, ${body.longitude}, ${body.etaMinutes},
          ${body.heartRate}, ${body.spo2}, ${body.bloodPressure}, 'EN_ROUTE'
        )
      `);

      return reply.send({
        success: true,
        message: 'Ambulance in-transit vital telemetry recorded',
        data: {
          vehicleNumber: body.vehicleNumber,
          patientName: body.patientName,
          etaMinutes: body.etaMinutes,
          liveVitals: {
            heartRate: body.heartRate,
            spo2: body.spo2,
            bloodPressure: body.bloodPressure
          },
          timestamp: new Date().toISOString()
        }
      });
    }
  );

  // 8. 1-Click Prepare Trauma Bay & Emergency OT Pre-Staging
  // 🛡️ Guarded: Only emergency clinicians and surgical teams can reserve emergency OT bays
  fastify.post(
    '/api/v1/partner/emergency/ambulance/stage-trauma-bay',
    { preHandler: [authenticate, requireRoles(...EMERGENCY_STAFF_ROLES)] },
    async (request, reply) => {
      const tenantId = requireTenantId(request);
      const body = parseWithSchema<z.infer<typeof StageTraumaBaySchema>>(StageTraumaBaySchema, request.body, 'trauma bay staging');

      const bloodUnits = Number(body.bloodUnitsRequested ?? 0);
      const otReserved = body.otReserved || null;

      const db = getDatabase();
      const upd = await db.execute(sql`
        UPDATE smart_ambulance_missions
        SET trauma_bay_staged = TRUE,
            ot_reserved = ${otReserved},
            blood_units_crossmatched = ${bloodUnits}
        WHERE tenant_id = ${tenantId} AND ambulance_vehicle_number = ${body.vehicleNumber}
        RETURNING id
      `);
      if (!upd.rows || upd.rows.length === 0) {
        return reply.status(404).send({
          success: false,
          error: {
            code: 'AMBULANCE_MISSION_NOT_FOUND',
            message: `No active ambulance mission found for vehicle '${body.vehicleNumber}'.`
          }
        });
      }

      return reply.status(201).send({
        success: true,
        message: 'Trauma bay staging recorded for inbound ambulance',
        data: {
          vehicleNumber: body.vehicleNumber,
          patientName: body.patientName || null,
          otReserved,
          bloodUnitsRequested: bloodUnits,
          status: 'TRAUMA_BAY_READY'
        }
      });
    }
  );

  // 9. Active Fleet Query (Tenant-scoped & Role-guarded)
  fastify.get(
    '/api/v1/partner/emergency/ambulance/active-fleet',
    { preHandler: [authenticate, requireRoles(...EMERGENCY_STAFF_ROLES)] },
    async (request, reply) => {
      const tenantId = requireTenantId(request);
      const db = getDatabase();
      const res = await db.execute(sql`
        SELECT * FROM smart_ambulance_missions
        WHERE tenant_id = ${tenantId} AND status = 'EN_ROUTE'
        ORDER BY created_at DESC
        LIMIT 10
      `);
      return reply.send({ success: true, data: res.rows || [] });
    }
  );

  // ==========================================
  // 10. EMERGENCY COMMAND CENTER: LIVE FEEDS
  // ==========================================

  // Inbound Ambulances (Tenant Scoped & Guarded)
  const getInboundAmbulancesHandler = async (request: any) => {
    const tenantId = requireTenantId(request);
    const db = getDatabase();
    const res = await db.execute(sql`
      SELECT * FROM clinical.emergency_ambulance_transfers
      WHERE tenant_id = ${tenantId}
      ORDER BY created_at DESC
      LIMIT 20
    `);
    const list = (res.rows || []).map((r: any) => ({
      id: r.transfer_code || r.id,
      vehicleNumber: r.ambulance_number || null,
      type: r.transport_type || null,
      patientSummary: r.patient_name || null,
      driverName: r.accompanying_paramedic || null,
      status: r.status || 'RECORDED'
    }));
    return { success: true, data: list };
  };

  const commandCenterGuard = { preHandler: [authenticate, requireRoles(...EMERGENCY_STAFF_ROLES)] };

  fastify.get('/api/v1/emergency/command-center/inbound-ambulances', commandCenterGuard, getInboundAmbulancesHandler);
  fastify.get('/api/v1/partner/emergency/command-center/inbound-ambulances', commandCenterGuard, getInboundAmbulancesHandler);

  // MLC Cases (Protected Medico-Legal Records - Tenant Isolated, Fail-Closed)
  const getMlcCasesHandler = async (request: any) => {
    const tenantId = requireTenantId(request);
    const db = getDatabase();
    const res = await db.execute(sql`
      SELECT * FROM clinical.emergency_mlc_cases
      WHERE tenant_id = ${tenantId}
      ORDER BY created_at DESC
      LIMIT 20
    `);
    const list = (res.rows || []).map((r: any) => ({
      id: r.mlc_number || r.id,
      patientName: r.patient_name,
      timeOfArrival: r.created_at,
      natureOfInjury: r.case_type || null,
      broughtBy: r.police_officer_name || null,
      policeStation: r.police_station || null,
      ioNameBadge: r.police_badge_number || null,
      status: r.status || 'PENDING_DISPATCH',
      dispatchAckNumber: r.fir_number || undefined
    }));
    return { success: true, data: list };
  };

  fastify.get('/api/v1/emergency/command-center/mlc-cases', commandCenterGuard, getMlcCasesHandler);
  fastify.get('/api/v1/partner/emergency/command-center/mlc-cases', commandCenterGuard, getMlcCasesHandler);

  // Crash Cart Inventory (Tenant Isolated, Fail-Closed)
  const getCrashCartHandler = async (request: any) => {
    const tenantId = requireTenantId(request);
    const db = getDatabase();
    const res = await db.execute(sql`
      SELECT * FROM clinical.emergency_crash_carts
      WHERE tenant_id = ${tenantId}
      LIMIT 20
    `);
    const list = (res.rows || []).map((r: any) => ({
      id: r.cart_code || r.id,
      name: r.location_zone ? `Crash Cart - ${r.location_zone}` : r.cart_code || r.id,
      isSealIntact: Boolean(r.is_seal_intact),
      status: r.status || null
    }));
    return { success: true, data: list };
  };

  fastify.get('/api/v1/emergency/command-center/crash-carts', commandCenterGuard, getCrashCartHandler);
  fastify.get('/api/v1/partner/emergency/command-center/crash-carts', commandCenterGuard, getCrashCartHandler);

  // Root Emergency Command Center Overview (No Synthetic Counts)
  const getCommandCenterOverviewHandler = async (request: any) => {
    const [queue, ambulances, mlcCases, crashCarts] = await Promise.all([
      emergencyManagementService.getQueue(request.session),
      getInboundAmbulancesHandler(request),
      getMlcCasesHandler(request),
      getCrashCartHandler(request)
    ]);
    const queueList = Array.isArray(queue) ? queue : [];

    return {
      success: true,
      data: {
        activeTriageQueue: queueList,
        inboundAmbulances: ambulances.data || [],
        mlcCases: mlcCases.data || [],
        crashCarts: crashCarts.data || [],
        occupiedBays: queueList.length,
        redTriageCount: queueList.filter((q: any) => q.triagePriority === 'RESUSCITATION' || q.triagePriority === 'RED').length,
        yellowTriageCount: queueList.filter((q: any) => q.triagePriority === 'URGENT' || q.triagePriority === 'YELLOW').length,
        greenTriageCount: queueList.filter((q: any) => q.triagePriority === 'ROUTINE' || q.triagePriority === 'GREEN').length,
        timestamp: new Date().toISOString()
      }
    };
  };

  fastify.get('/api/v1/emergency/command-center', commandCenterGuard, getCommandCenterOverviewHandler);
  fastify.get('/api/v1/partner/emergency/command-center', commandCenterGuard, getCommandCenterOverviewHandler);
};
