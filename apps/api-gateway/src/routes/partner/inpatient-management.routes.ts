import { type FastifyPluginAsync } from 'fastify';
import { inpatientManagementService } from '../../services/partner/InpatientManagementService.js';
import { authenticate, requirePermission, requireRoles } from '../../plugins/auth-guard.js';

const IPD_DOCTOR_ROLES = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HOSPITAL_ADMIN', 'CLINIC_ADMIN', 'CHIEF_MEDICAL_OFFICER', 'DOCTOR'] as const;
const IPD_NURSE_DOCTOR_ROLES = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HOSPITAL_ADMIN', 'CLINIC_ADMIN', 'CHIEF_MEDICAL_OFFICER', 'DOCTOR', 'NURSE'] as const;
import { requireModuleCommercialAccess } from '../../plugins/commercial-guard.js';
import { distributedCache } from '../../services/cache/DistributedCacheService.js';
import { horizontalSocketGateway } from '../../services/realtime/HorizontalSocketGateway.js';
import {
  type CreateWardInput,
  type CreateBedInput,
  type CreateAdmissionInput,
  type TransferBedInput,
  type NursingNoteInput,
  type DischargeInput,
  type CreateDoctorRoundInput,
  type RecordVitalObservationInput
} from '../../repositories/partner/InpatientManagementRepository.js';
import { parseSafeBody } from '../../plugins/request-validation.js';

export const inpatientManagementRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireModuleCommercialAccess('INPATIENT_IPD'));

  // 1. Wards
  fastify.get(
    '/api/v1/partner/inpatient/wards',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'read')]
    },
    async (request) => {
      const cacheKey = `docsearch:cache:${request.session.tenantId}:inpatient:wards`;
      const data = await distributedCache.getOrSet(
        cacheKey,
        () => inpatientManagementService.getWards(request.session),
        60
      );
      return { success: true, data };
    }
  );

  fastify.post(
    '/api/v1/partner/inpatient/wards',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create'), requireRoles(...IPD_NURSE_DOCTOR_ROLES)]
    },
    async (request, reply) => {
      const payload = parseSafeBody<any>(request.body) as Omit<CreateWardInput, 'tenantId'>;
      const data = await inpatientManagementService.createWard(payload, request.session);

      await distributedCache.delPattern(`docsearch:cache:${request.session.tenantId}:inpatient:*`);
      await horizontalSocketGateway.broadcast(request.session.tenantId, 'WARD_CREATED', data);

      reply.status(201);
      return { success: true, data };
    }
  );

  // 1b. Inpatient Census Summary (Real-time occupancy & ward breakdown)
  fastify.get(
    '/api/v1/partner/inpatient/census',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'read')]
    },
    async (request) => {
      const beds = await inpatientManagementService.getBeds(request.session);
      const admissions = await inpatientManagementService.getAdmissions(request.session, 'ADMITTED');
      const wards = await inpatientManagementService.getWards(request.session);

      const totalBeds = beds?.length ?? 0;
      const occupiedBeds = admissions?.length ?? 0;
      const availableBeds = Math.max(0, totalBeds - occupiedBeds);
      const icuBeds = beds?.filter((b: any) => (b.wardName || b.wardType || b.bedClass || '').toUpperCase().includes('ICU')) || [];
      const icuOccupied = admissions?.filter((a: any) => (a.wardName || a.bedNumber || a.bedCode || '').toUpperCase().includes('ICU'))?.length ?? 0;
      const icuTotal = icuBeds.length;

      return {
        success: true,
        data: {
          totalBeds,
          occupiedBeds,
          availableBeds,
          occupancyPercentage: totalBeds > 0 ? Math.round((occupiedBeds / totalBeds) * 100) : 0,
          icuTotal,
          icuOccupied,
          icuAvailable: Math.max(0, icuTotal - icuOccupied),
          icuOccupancyPercentage: icuTotal > 0 ? Math.round((icuOccupied / icuTotal) * 100) : 0,
          wardsCount: wards?.length ?? 0,
          activeAdmissionsCount: occupiedBeds,
          timestamp: new Date().toISOString()
        }
      };
    }
  );

  // 2. Beds & Bed Board
  fastify.get(
    '/api/v1/partner/inpatient/beds',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'read')]
    },
    async (request) => {
      const query = request.query as { wardId?: string; status?: string };
      const cacheKey = `docsearch:cache:${request.session.tenantId}:inpatient:beds:${query?.wardId || 'all'}:${query?.status || 'all'}`;

      const data = await distributedCache.getOrSet(
        cacheKey,
        () => inpatientManagementService.getBeds(request.session, query?.wardId, query?.status),
        30 // 30s cache TTL for real-time bed board
      );
      return { success: true, data };
    }
  );

  fastify.post(
    '/api/v1/partner/inpatient/beds',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create'), requireRoles(...IPD_NURSE_DOCTOR_ROLES)]
    },
    async (request, reply) => {
      const payload = parseSafeBody<any>(request.body) as Omit<CreateBedInput, 'tenantId'>;
      const data = await inpatientManagementService.createBed(payload, request.session);

      await distributedCache.delPattern(`docsearch:cache:${request.session.tenantId}:inpatient:*`);
      await horizontalSocketGateway.broadcast(request.session.tenantId, 'BED_STATUS_CHANGED', data);

      reply.status(201);
      return { success: true, data };
    }
  );

  // 2b. Bed Quota & Hard License Ceiling Check (Pillar 4)
  fastify.post(
    '/api/v1/partner/inpatient/quota/check-bed',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create'), requireRoles(...IPD_NURSE_DOCTOR_ROLES)]
    },
    async (request, reply) => {
      const body = parseSafeBody<any>(request.body) as {
        activeBedsCount?: number;
        planTier?: string;
      };

      const isFreeMode = String(process.env['FREE_PLATFORM_MODE'] ?? 'true').toLowerCase() === 'true';
      const isSuperAdmin = Boolean(request.session?.isSuperAdmin || (Array.isArray(request.session?.roles) && request.session.roles.includes('SUPER_ADMIN')));
      const sessionTier = (request.session as any)?.planTier || (request.session as any)?.tier || 'Community';
      const planTier = isFreeMode ? 'FREE_PLATFORM_UNLIMITED' : (isSuperAdmin && body.planTier ? body.planTier : sessionTier).toUpperCase();
      let maxAllowedBeds = isFreeMode ? 99999 : 10;
      if (!isFreeMode) {
        if (planTier.includes('ENTERPRISE')) {
          maxAllowedBeds = 9999;
        } else if (planTier.includes('PROFESSIONAL')) {
          maxAllowedBeds = 35;
        }
      }

      const existingBeds = await inpatientManagementService.getBeds(request.session);
      const dbBedCount = existingBeds?.length ?? 0;
      const requestedBeds = body.activeBedsCount !== undefined ? Number(body.activeBedsCount) : dbBedCount;
      const currentBeds = Math.max(dbBedCount, Number.isFinite(requestedBeds) ? requestedBeds : dbBedCount);
      const isQuotaExceeded = currentBeds >= maxAllowedBeds;

      if (isQuotaExceeded) {
        return reply.status(403).send({
          success: false,
          error: {
            code: 'LICENSE_QUOTA_EXCEEDED',
            message: `Hospital bed capacity limit (${maxAllowedBeds} beds) reached for '${planTier}' plan. Expansion requires subscription upgrade to next tier.`,
            details: {
              currentCount: currentBeds,
              maxAllowed: maxAllowedBeds,
              planTier,
              upgradeSuggestedTier: planTier.includes('COMMUNITY') ? 'Professional (35 Beds)' : 'Enterprise (Unlimited)'
            }
          }
        });
      }

      return reply.send({
        success: true,
        data: {
          currentCount: currentBeds,
          maxAllowed: maxAllowedBeds,
          remainingSlots: maxAllowedBeds - currentBeds,
          status: 'WITHIN_QUOTA'
        }
      });
    }
  );

  // 3. IPD Admissions
  fastify.get(
    '/api/v1/partner/inpatient/admissions',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'read')]
    },
    async (request) => {
      const query = request.query as { status?: string; patientId?: string };
      const data = await inpatientManagementService.getAdmissions(request.session, query?.status, query?.patientId);
      return { success: true, data };
    }
  );

  fastify.post(
    '/api/v1/partner/inpatient/admissions',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create'), requireRoles(...IPD_NURSE_DOCTOR_ROLES)]
    },
    async (request, reply) => {
      const payload = parseSafeBody<any>(request.body) as Omit<CreateAdmissionInput, 'tenantId'>;
      const data = await inpatientManagementService.createAdmission(payload, request.session);

      await distributedCache.delPattern(`docsearch:cache:${request.session.tenantId}:inpatient:*`);
      await horizontalSocketGateway.broadcast(request.session.tenantId, 'PATIENT_ADMITTED', data);

      reply.status(201);
      return { success: true, data };
    }
  );

  // 4. Bed Transfers
  fastify.post(
    '/api/v1/partner/inpatient/transfers',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create'), requireRoles(...IPD_NURSE_DOCTOR_ROLES)]
    },
    async (request, reply) => {
      const payload = parseSafeBody<any>(request.body) as Omit<TransferBedInput, 'tenantId' | 'transferredBy'>;
      const data = await inpatientManagementService.transferBed(payload, request.session);

      await distributedCache.delPattern(`docsearch:cache:${request.session.tenantId}:inpatient:*`);
      await horizontalSocketGateway.broadcast(request.session.tenantId, 'BED_STATUS_CHANGED', data);

      reply.status(201);
      return { success: true, data };
    }
  );

  // 5. Nursing Care & Notes
  fastify.post(
    '/api/v1/partner/inpatient/nursing-notes',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create'), requireRoles(...IPD_NURSE_DOCTOR_ROLES)]
    },
    async (request, reply) => {
      const payload = parseSafeBody<any>(request.body) as Omit<NursingNoteInput, 'tenantId' | 'nurseId'>;
      const data = await inpatientManagementService.recordNursingNote(payload, request.session);
      reply.status(201);
      return { success: true, data };
    }
  );

  fastify.get(
    '/api/v1/partner/inpatient/nursing-notes',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'read')]
    },
    async (request) => {
      const query = request.query as { admissionId?: string; patientId?: string };
      const data = await inpatientManagementService.getNursingNotes(request.session, query?.admissionId, query?.patientId);
      return { success: true, data };
    }
  );

  // 6. Discharge Patient & Release Bed
  fastify.post(
    '/api/v1/partner/inpatient/admissions/:id/discharge',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'update'), requireRoles(...IPD_DOCTOR_ROLES)]
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const payload = parseSafeBody<any>(request.body) as Omit<DischargeInput, 'tenantId' | 'admissionId' | 'dischargingDoctorId'>;
      const data = await inpatientManagementService.dischargePatient(
        {
          ...payload,
          admissionId: id
        },
        request.session
      );

      await distributedCache.delPattern(`docsearch:cache:${request.session.tenantId}:inpatient:*`);
      await horizontalSocketGateway.broadcast(request.session.tenantId, 'PATIENT_DISCHARGED', data);

      return { success: true, data };
    }
  );

  // 7. Patient Inpatient History
  fastify.get(
    '/api/v1/partner/patients/:id/inpatient-history',
    {
      preHandler: [authenticate, requirePermission('clinical:patients', 'read')]
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const data = await inpatientManagementService.getAdmissions(request.session, undefined, id);
      return { success: true, data };
    }
  );

  // 8. Doctor Daily Rounds
  fastify.post(
    '/api/v1/partner/inpatient/rounds',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create'), requireRoles(...IPD_NURSE_DOCTOR_ROLES)]
    },
    async (request, reply) => {
      const payload = parseSafeBody<any>(request.body) as Omit<CreateDoctorRoundInput, 'tenantId'>;
      const data = await inpatientManagementService.createDoctorRound(payload, request.session);
      reply.status(201);
      return { success: true, data };
    }
  );

  fastify.get(
    '/api/v1/partner/inpatient/rounds',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'read')]
    },
    async (request) => {
      const query = request.query as { admissionId?: string; patientId?: string };
      const data = await inpatientManagementService.getDoctorRounds(request.session, query?.admissionId, query?.patientId);
      return { success: true, data };
    }
  );

  // 9. Inpatient Vitals & Observations
  fastify.post(
    '/api/v1/partner/inpatient/vitals',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create'), requireRoles(...IPD_NURSE_DOCTOR_ROLES)]
    },
    async (request, reply) => {
      const payload = parseSafeBody<any>(request.body) as Omit<RecordVitalObservationInput, 'tenantId' | 'recordedBy'>;
      const data = await inpatientManagementService.recordVitalObservation(payload, request.session);
      reply.status(201);
      return { success: true, data };
    }
  );

  fastify.get(
    '/api/v1/partner/inpatient/vitals',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'read')]
    },
    async (request) => {
      const query = request.query as { admissionId?: string; patientId?: string };
      const data = await inpatientManagementService.getVitalObservations(request.session, query?.admissionId, query?.patientId);
      return { success: true, data };
    }
  );

  // 10. Discharge Summary Document
  fastify.get(
    '/api/v1/partner/inpatient/admissions/:id/discharge-summary',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'read')]
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const data = await inpatientManagementService.getDischargeSummary(request.session, id);
      return { success: true, data };
    }
  );

  // 11. Consolidated IPD Billing
  fastify.get(
    '/api/v1/partner/inpatient/admissions/:id/billing-summary',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'read')]
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const data = await inpatientManagementService.getIpdBillingSummary(request.session, id);
      return { success: true, data };
    }
  );

  fastify.post(
    '/api/v1/partner/inpatient/admissions/:id/generate-bill',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create'), requireRoles(...IPD_NURSE_DOCTOR_ROLES)]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const data = await inpatientManagementService.generateConsolidatedIpdBill(request.session, id);
      reply.status(201);
      return { success: true, data };
    }
  );

  // 12. Housekeeping & Bed Sanitization Turnaround
  fastify.get(
    '/api/v1/partner/inpatient/housekeeping-tasks',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'read')]
    },
    async (request) => {
      const query = request.query as { status?: string };
      const data = await inpatientManagementService.getHousekeepingTasks(request.session, query?.status);
      return { success: true, data };
    }
  );

  fastify.post(
    '/api/v1/partner/inpatient/housekeeping-tasks',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create'), requireRoles(...IPD_NURSE_DOCTOR_ROLES)]
    },
    async (request, reply) => {
      const payload = parseSafeBody<any>(request.body) as any;
      const data = await inpatientManagementService.createHousekeepingTask(payload, request.session);

      await horizontalSocketGateway.broadcast(request.session.tenantId, 'BED_SANITIZATION_REQUESTED', data);

      reply.status(201);
      return { success: true, data };
    }
  );

};
