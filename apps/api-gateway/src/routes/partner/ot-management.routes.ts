import { type FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { otManagementService } from '../../services/partner/OTManagementService.js';
import { authenticate, requirePermission, requireRoles } from '../../plugins/auth-guard.js';
import { requireModuleCommercialAccess } from '../../plugins/commercial-guard.js';
import { parseWithSchema } from '../../plugins/request-validation.js';
import { departmentChargeService } from '../../services/partner/DepartmentChargeService.js';

const OtChargeSchema = z.object({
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
import {
  type CreateOTRoomInput,
  type CreateSurgeryBookingInput,
  type RecordPACAssessmentInput,
  type RecordOperativeNotesInput,
  type RecordPACURecoveryInput,
  type TransferPostOpInput
} from '../../repositories/partner/OTManagementRepository.js';

const DOCTOR_SURGEON_ROLES = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HOSPITAL_ADMIN', 'CLINIC_ADMIN', 'CHIEF_MEDICAL_OFFICER', 'DOCTOR'] as const;
const OT_CLINICAL_STAFF_ROLES = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HOSPITAL_ADMIN', 'CLINIC_ADMIN', 'CHIEF_MEDICAL_OFFICER', 'DOCTOR', 'NURSE'] as const;
const OtLooseSchema = z.object({}).passthrough();

export const otManagementRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireModuleCommercialAccess('OT_SURGERY'));

  // 1. OT Rooms
  fastify.get(
    '/api/v1/partner/ot/rooms',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'read')]
    },
    async (request) => {
      const data = await otManagementService.getOTRooms(request.session);
      return { success: true, data };
    }
  );

  fastify.post(
    '/api/v1/partner/ot/rooms',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create')]
    },
    async (request, reply) => {
      const payload = parseWithSchema<Omit<CreateOTRoomInput, 'tenantId'>>(OtLooseSchema, request.body, 'OT room payload');
      const data = await otManagementService.createOTRoom(payload, request.session);
      reply.status(201);
      return { success: true, data };
    }
  );

  // 2. OT Schedules & Surgery Booking
  fastify.get(
    '/api/v1/partner/ot/schedules',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'read')]
    },
    async (request) => {
      const query = request.query as { status?: string; date?: string };
      const data = await otManagementService.getSchedules(request.session, query?.status, query?.date);
      return { success: true, data };
    }
  );

  fastify.post(
    '/api/v1/partner/ot/schedules',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create')]
    },
    async (request, reply) => {
      const payload = parseWithSchema<Omit<CreateSurgeryBookingInput, 'tenantId'>>(OtLooseSchema, request.body, 'surgery booking payload');
      const data = await otManagementService.createSurgeryBooking(payload, request.session);
      reply.status(201);
      return { success: true, data };
    }
  );

  // 3. Pre-Operative PAC Clearance
  fastify.post(
    '/api/v1/partner/ot/schedules/:id/pac',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create'), requireRoles(...DOCTOR_SURGEON_ROLES)]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const payload = parseWithSchema<Omit<RecordPACAssessmentInput, 'tenantId' | 'scheduleId' | 'anaesthetistId'>>(OtLooseSchema, request.body, 'PAC assessment payload');
      const data = await otManagementService.recordPACAssessment({
        ...payload,
        scheduleId: id
      }, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'SCHEDULE_NOT_FOUND', message: 'Surgery schedule not found' } };
      }
      return { success: true, data };
    }
  );

  // 4. Intra-Operative Notes
  fastify.post(
    '/api/v1/partner/ot/schedules/:id/operative-notes',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create'), requireRoles(...DOCTOR_SURGEON_ROLES)]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const payload = parseWithSchema<Omit<RecordOperativeNotesInput, 'tenantId' | 'scheduleId' | 'surgeonId'>>(OtLooseSchema, request.body, 'operative notes payload');
      const data = await otManagementService.recordOperativeNotes({
        ...payload,
        scheduleId: id
      }, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'SCHEDULE_NOT_FOUND', message: 'Surgery schedule not found' } };
      }
      return { success: true, data };
    }
  );

  // 5. PACU Post-Operative Recovery
  fastify.post(
    '/api/v1/partner/ot/schedules/:id/pacu',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create'), requireRoles(...OT_CLINICAL_STAFF_ROLES)]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const payload = parseWithSchema<Omit<RecordPACURecoveryInput, 'tenantId' | 'scheduleId' | 'pacuNurseId'>>(OtLooseSchema, request.body, 'PACU recovery payload');
      const data = await otManagementService.recordPACURecovery({
        ...payload,
        scheduleId: id
      }, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'SCHEDULE_NOT_FOUND', message: 'Surgery schedule not found' } };
      }
      return { success: true, data };
    }
  );

  // 6. Post-Op Transfer
  fastify.post(
    '/api/v1/partner/ot/schedules/:id/transfer-postop',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'update'), requireRoles(...OT_CLINICAL_STAFF_ROLES)]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const payload = parseWithSchema<Omit<TransferPostOpInput, 'tenantId' | 'scheduleId' | 'transferredBy'>>(OtLooseSchema, request.body, 'post-op transfer payload');
      const data = await otManagementService.transferPostOp({
        ...payload,
        scheduleId: id
      }, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'SCHEDULE_NOT_FOUND', message: 'Surgery schedule not found' } };
      }
      return { success: true, data };
    }
  );

  // 7. Patient Surgical History
  fastify.get(
    '/api/v1/partner/patients/:id/surgical-history',
    {
      preHandler: [authenticate, requirePermission('clinical:patients', 'read')]
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const data = await otManagementService.getPatientSurgicalHistory(request.session, id);
      return { success: true, data };
    }
  );

  // 8. OT Charge Entry -> Unified Cashier Pending Bill (NO payment collection at OT)
  fastify.post(
    '/api/v1/partner/ot/schedules/:id/charges',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create'), requireRoles(...OT_CLINICAL_STAFF_ROLES)]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const body = parseWithSchema<z.infer<typeof OtChargeSchema>>(OtChargeSchema, request.body, 'OT charge entry');
      const result = await departmentChargeService.captureDepartmentCharge({
        tenantId: request.session.tenantId,
        branchId: request.session.branchId,
        patientId: body.patientId,
        encounterId: body.encounterId ?? null,
        admissionId: body.admissionId ?? null,
        sourceDomain: 'OT',
        sourceEntityId: `ot_schedule:${id}`,
        capturedBy: request.session.userId || 'OT_STAFF',
        notes: body.notes,
        items: body.items
      });
      reply.status(201);
      return {
        success: true,
        message: 'OT charge entry posted to patient running bill (awaiting central Cashier collection).',
        data: result
      };
    }
  );
};
