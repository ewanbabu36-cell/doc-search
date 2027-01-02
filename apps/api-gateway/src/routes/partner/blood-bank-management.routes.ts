import { type FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { bloodBankManagementService } from '../../services/partner/BloodBankManagementService.js';
import { authenticate, requirePermission, requireRoles } from '../../plugins/auth-guard.js';
import { requireModuleCommercialAccess } from '../../plugins/commercial-guard.js';
import { parseWithSchema } from '../../plugins/request-validation.js';
import { departmentChargeService } from '../../services/partner/DepartmentChargeService.js';

const BloodBankChargeSchema = z.object({
  patientId: z.string().trim().uuid('Valid patient UUID required'),
  encounterId: z.string().trim().uuid().optional().nullable(),
  admissionId: z.string().trim().uuid().optional().nullable(),
  requestId: z.string().trim().max(100).optional(),
  notes: z.string().trim().max(500).optional(),
  items: z.array(z.object({
    description: z.string().trim().min(1).max(255),
    serviceCode: z.string().trim().max(100).optional(),
    quantity: z.coerce.number().finite().positive().max(100).default(1),
    unitPrice: z.coerce.number().finite().nonnegative().optional()
  })).min(1)
});
import {
  type RegisterDonorInput,
  type CollectDonationInput,
  type SeparateComponentsInput,
  type RecordBloodTestInput,
  type CreateBloodRequestInput,
  type PerformCrossmatchInput,
  type IssueBloodUnitInput,
  type RecordTransfusionInput
} from '../../repositories/partner/BloodBankManagementRepository.js';

const BLOOD_BANK_TECH_ROLES = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HOSPITAL_ADMIN', 'CLINIC_ADMIN', 'LAB_TECHNICIAN', 'DOCTOR', 'CHIEF_MEDICAL_OFFICER'] as const;
const BLOOD_TRANSFUSION_ROLES = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HOSPITAL_ADMIN', 'CLINIC_ADMIN', 'NURSE', 'DOCTOR', 'CHIEF_MEDICAL_OFFICER'] as const;
const LooseClinicalRecordSchema = z.object({}).passthrough();
const BloodTestSchema = z.object({
  donationId: z.string().trim().min(1).max(128).optional(),
  unitId: z.string().trim().min(1).max(128).optional(),
  result: z.string().trim().max(64).optional(),
  testType: z.string().trim().max(128).optional()
}).passthrough();
const BloodRequestSchema = z.object({
  patientId: z.string().trim().min(1).max(128).optional(),
  bloodGroup: z.string().trim().min(1).max(16).optional(),
  componentType: z.string().trim().min(1).max(64).optional(),
  unitsRequested: z.coerce.number().int().min(1).max(50).optional()
}).passthrough();

export const bloodBankManagementRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireModuleCommercialAccess('BLOOD_BANK'));

  // 1. Blood Inventory
  fastify.get(
    '/api/v1/partner/blood-bank/inventory',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'read')]
    },
    async (request) => {
      const query = request.query as { bloodGroup?: string; componentType?: string; status?: string };
      const data = await bloodBankManagementService.getInventory(request.session, query?.bloodGroup, query?.componentType, query?.status);
      return { success: true, data };
    }
  );

  // 2. Donor Registration
  fastify.post(
    '/api/v1/partner/blood-bank/donors',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create')]
    },
    async (request, reply) => {
      const payload = parseWithSchema<Omit<RegisterDonorInput, 'tenantId'>>(LooseClinicalRecordSchema, request.body, 'donor registration');
      const data = await bloodBankManagementService.registerDonor(payload, request.session);
      reply.status(201);
      return { success: true, data };
    }
  );

  // 3. Collect Donation
  fastify.post(
    '/api/v1/partner/blood-bank/donations',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create')]
    },
    async (request, reply) => {
      const payload = parseWithSchema<Omit<CollectDonationInput, 'tenantId'>>(LooseClinicalRecordSchema, request.body, 'donation record');
      const data = await bloodBankManagementService.collectDonation(payload, request.session);
      reply.status(201);
      return { success: true, data };
    }
  );

  // 4. Separate Components
  fastify.post(
    '/api/v1/partner/blood-bank/components/separate',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create')]
    },
    async (request, reply) => {
      const payload = parseWithSchema<Omit<SeparateComponentsInput, 'tenantId'>>(LooseClinicalRecordSchema, request.body, 'component separation payload');
      const data = await bloodBankManagementService.separateComponents(payload, request.session);
      reply.status(201);
      return { success: true, data };
    }
  );

  // 5. Record TTI Tests
  fastify.post(
    '/api/v1/partner/blood-bank/tests',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create'), requireRoles(...BLOOD_BANK_TECH_ROLES)]
    },
    async (request, reply) => {
      const payload = parseWithSchema<Omit<RecordBloodTestInput, 'tenantId' | 'testedBy'>>(BloodTestSchema, request.body, 'TTI blood test payload');
      const data = await bloodBankManagementService.recordBloodTest(payload, request.session);
      reply.status(201);
      return { success: true, data };
    }
  );

  // 6. Create Blood Request
  fastify.post(
    '/api/v1/partner/blood-bank/requests',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create')]
    },
    async (request, reply) => {
      const payload = parseWithSchema<Omit<CreateBloodRequestInput, 'tenantId'>>(BloodRequestSchema, request.body, 'blood request payload');
      const data = await bloodBankManagementService.createBloodRequest(payload, request.session);
      reply.status(201);
      return { success: true, data };
    }
  );

  // 7. Perform Crossmatch
  fastify.post(
    '/api/v1/partner/blood-bank/crossmatch',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create'), requireRoles(...BLOOD_BANK_TECH_ROLES)]
    },
    async (request, reply) => {
      const payload = parseWithSchema<Omit<PerformCrossmatchInput, 'tenantId' | 'technicianId'>>(LooseClinicalRecordSchema, request.body, 'crossmatch payload');
      const data = await bloodBankManagementService.performCrossmatch(payload, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'REQUEST_NOT_FOUND', message: 'Blood request not found' } };
      }
      return { success: true, data };
    }
  );

  // 8. Issue Blood Unit
  fastify.post(
    '/api/v1/partner/blood-bank/issue',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create'), requireRoles(...BLOOD_BANK_TECH_ROLES)]
    },
    async (request, reply) => {
      const payload = parseWithSchema<Omit<IssueBloodUnitInput, 'tenantId' | 'issuedBy'>>(LooseClinicalRecordSchema, request.body, 'blood issue payload');
      const data = await bloodBankManagementService.issueBloodUnit(payload, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'REQUEST_NOT_FOUND', message: 'Blood request not found' } };
      }
      return { success: true, data };
    }
  );

  // 9. Record Transfusion
  fastify.post(
    '/api/v1/partner/blood-bank/transfusions',
    {
      preHandler: [authenticate, requirePermission('clinical:encounters', 'create'), requireRoles(...BLOOD_TRANSFUSION_ROLES)]
    },
    async (request, reply) => {
      const payload = parseWithSchema<Omit<RecordTransfusionInput, 'tenantId' | 'transfusedByNurse'>>(LooseClinicalRecordSchema, request.body, 'transfusion record');
      const data = await bloodBankManagementService.recordTransfusion(payload, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'REQUEST_NOT_FOUND', message: 'Blood request not found' } };
      }
      return { success: true, data };
    }
  );

  // 10. Patient Transfusion History
  fastify.get(
    '/api/v1/partner/patients/:id/transfusion-history',
    {
      preHandler: [authenticate, requirePermission('clinical:patients', 'read')]
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const data = await bloodBankManagementService.getPatientTransfusionHistory(request.session, id);
      return { success: true, data };
    }
  );

  // 11. Blood Bank Dashboard Queries (GET Lists)
  fastify.get(
    '/api/v1/partner/blood-bank/donors',
    { preHandler: [authenticate, requirePermission('clinical:encounters', 'read')] },
    async (request) => {
      const data = await bloodBankManagementService.getDonors(request.session);
      return { success: true, data };
    }
  );

  fastify.get(
    '/api/v1/partner/blood-bank/donations',
    { preHandler: [authenticate, requirePermission('clinical:encounters', 'read')] },
    async (request) => {
      const data = await bloodBankManagementService.getDonations(request.session);
      return { success: true, data };
    }
  );

  fastify.get(
    '/api/v1/partner/blood-bank/components',
    { preHandler: [authenticate, requirePermission('clinical:encounters', 'read')] },
    async (request) => {
      const data = await bloodBankManagementService.getComponents(request.session);
      return { success: true, data };
    }
  );

  fastify.get(
    '/api/v1/partner/blood-bank/requests',
    { preHandler: [authenticate, requirePermission('clinical:encounters', 'read')] },
    async (request) => {
      const data = await bloodBankManagementService.getRequests(request.session);
      return { success: true, data };
    }
  );

  fastify.get(
    '/api/v1/partner/blood-bank/crossmatches',
    { preHandler: [authenticate, requirePermission('clinical:encounters', 'read')] },
    async (request) => {
      const data = await bloodBankManagementService.getCrossmatches(request.session);
      return { success: true, data };
    }
  );

  fastify.get(
    '/api/v1/partner/blood-bank/issues',
    { preHandler: [authenticate, requirePermission('clinical:encounters', 'read')] },
    async (request) => {
      const data = await bloodBankManagementService.getIssues(request.session);
      return { success: true, data };
    }
  );

  fastify.get(
    '/api/v1/partner/blood-bank/transfusions',
    { preHandler: [authenticate, requirePermission('clinical:encounters', 'read')] },
    async (request) => {
      const data = await bloodBankManagementService.getTransfusions(request.session);
      return { success: true, data };
    }
  );

  fastify.get(
    '/api/v1/partner/blood-bank/tests',
    { preHandler: [authenticate, requirePermission('clinical:encounters', 'read')] },
    async (request) => {
      const data = await bloodBankManagementService.getTests(request.session);
      return { success: true, data };
    }
  );

  fastify.get(
    '/api/v1/partner/blood-bank/temperature-logs',
    { preHandler: [authenticate, requirePermission('clinical:encounters', 'read')] },
    async (request) => {
      const data = await bloodBankManagementService.getTemperatureLogs(request.session);
      return { success: true, data };
    }
  );

  fastify.get(
    '/api/v1/partner/blood-bank/screenings',
    { preHandler: [authenticate, requirePermission('clinical:encounters', 'read')] },
    async (request) => {
      const data = await bloodBankManagementService.getScreenings(request.session);
      return { success: true, data };
    }
  );

  fastify.get(
    '/api/v1/partner/blood-bank/quality-checks',
    { preHandler: [authenticate, requirePermission('clinical:encounters', 'read')] },
    async (request) => {
      const data = await bloodBankManagementService.getQualityChecks(request.session);
      return { success: true, data };
    }
  );

  fastify.get(
    '/api/v1/partner/blood-bank/discards',
    { preHandler: [authenticate, requirePermission('clinical:encounters', 'read')] },
    async (request) => {
      const data = await bloodBankManagementService.getDiscards(request.session);
      return { success: true, data };
    }
  );

  fastify.get(
    '/api/v1/partner/blood-bank/audit-traces',
    { preHandler: [authenticate, requirePermission('clinical:encounters', 'read')] },
    async (request) => {
      const data = await bloodBankManagementService.getAuditTraces(request.session);
      return { success: true, data };
    }
  );

  // 12. Blood Bank Charge Entry -> Unified Cashier Pending Bill (NO payment collection at Blood Bank)
  fastify.post(
    '/api/v1/partner/blood-bank/charges',
    { preHandler: [authenticate, requirePermission('clinical:encounters', 'create'), requireRoles(...BLOOD_BANK_TECH_ROLES)] },
    async (request, reply) => {
      const body = parseWithSchema<z.infer<typeof BloodBankChargeSchema>>(BloodBankChargeSchema, request.body, 'blood bank charge entry');
      const result = await departmentChargeService.captureDepartmentCharge({
        tenantId: request.session.tenantId,
        branchId: request.session.branchId,
        patientId: body.patientId,
        encounterId: body.encounterId ?? null,
        admissionId: body.admissionId ?? null,
        sourceDomain: 'BLOOD_BANK',
        sourceEntityId: body.requestId ? `blood_req:${body.requestId}:${Date.now()}` : undefined,
        capturedBy: request.session.userId || 'BLOOD_BANK_STAFF',
        notes: body.notes,
        items: body.items
      });
      reply.status(201);
      return {
        success: true,
        message: 'Blood Bank charge posted to patient running bill (awaiting central Cashier collection).',
        data: result
      };
    }
  );
};
