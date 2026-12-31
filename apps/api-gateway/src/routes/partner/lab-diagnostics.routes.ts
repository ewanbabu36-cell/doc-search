import { getDatabase, vacutainerTubeCatalog, investigationReports, investigationOrders, eq, or } from '@docsearch/database';
import { generatePathologyPdf } from '../../services/partner/PathologyPdfGenerator.js';
import { type FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { AppError, ErrorCode } from '@docsearch/shared-core';
import { labDiagnosticsService } from '../../services/partner/LabDiagnosticsService.js';
import { auditRepository } from '../../repositories/core/AuditRepository.js';
import { authenticate, requirePermission, requireRoles } from '../../plugins/auth-guard.js';

const PATHOLOGIST_ROLES = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HOSPITAL_ADMIN', 'CLINIC_ADMIN', 'CHIEF_MEDICAL_OFFICER', 'DOCTOR', 'PATHOLOGIST'] as const;
const TECHNICAL_LAB_VALIDATION_ROLES = [...PATHOLOGIST_ROLES, 'LAB_TECHNICIAN', 'SENIOR_LAB_TECH', 'LAB_DIRECTOR'] as const;
import { requireFeatureEntitlement, requireModuleCommercialAccess } from '../../plugins/commercial-guard.js';
import {
  type CreateLabOrderInput,
  type CollectSpecimenInput,
  type EnterResultInput
} from '../../repositories/partner/LabDiagnosticsRepository.js';


export const CreateLabOrderSchema = z.object({
  id: z.string().trim().optional(),
  patientId: z.string().trim().min(1, 'patientId is required'),
  patientName: z.string().trim().optional(),
  patientMrn: z.string().trim().optional(),
  patientAge: z.string().trim().optional(),
  patientGender: z.string().trim().optional(),
  patientPhone: z.string().trim().optional(),
  encounterId: z.string().trim().optional(),
  encounterNumber: z.string().trim().optional(),
  consultationId: z.string().trim().optional(),
  orderingDoctorId: z.string().trim().optional(),
  orderingDoctorName: z.string().trim().optional(),
  referringDoctor: z.string().trim().optional(),
  investigationId: z.string().trim().optional(),
  panelId: z.string().trim().optional(),
  testCode: z.string().trim().optional(),
  testName: z.string().trim().optional(),
  tests: z.array(z.string().trim().min(1)).optional(),
  category: z.string().trim().optional(),
  priority: z.string().trim().optional(),
  clinicalIndication: z.string().trim().optional(),
  clinicalNotes: z.string().trim().optional(),
  instructions: z.string().trim().optional(),
  partnerId: z.string().trim().optional(),
  organizationId: z.string().trim().optional(),
  branchId: z.string().trim().optional(),
  billingPolicy: z.string().trim().optional(),
  metadata: z.record(z.string(), z.unknown()).optional()
});

export const CancelLabOrderSchema = z.object({
  cancellationReason: z.string().trim().min(1, 'cancellationReason is required')
});

export const CollectSpecimenSchema = z.object({
  specimenType: z.string().trim().min(1, 'specimenType is required'),
  containerType: z.string().trim().optional(),
  collectedBy: z.string().trim().optional(),
  collectionNotes: z.string().trim().optional(),
  patientId: z.string().trim().optional(),
  deferredBilling: z.boolean().optional(),
  isEmergency: z.boolean().optional()
});

export const EnterResultSchema = z.object({
  parameterCode: z.string().trim().optional(),
  parameterName: z.string().trim().optional(),
  testCode: z.string().trim().optional(),
  resultValue: z.string().trim().optional(),
  value: z.union([z.string(), z.number()]).optional(),
  numericValue: z.number().optional(),
  unit: z.string().trim().optional(),
  referenceRange: z.string().trim().optional(),
  refRange: z.string().trim().optional(),
  abnormalFlag: z.string().trim().optional(),
  flag: z.string().trim().optional(),
  notes: z.string().trim().optional(),
  enteredBy: z.string().trim().optional(),
  results: z.array(z.object({
    parameterCode: z.string().trim().optional(),
    parameterName: z.string().trim().optional(),
    testCode: z.string().trim().optional(),
    resultValue: z.string().trim().optional(),
    value: z.union([z.string(), z.number()]).optional(),
    numericValue: z.number().optional(),
    unit: z.string().trim().optional(),
    referenceRange: z.string().trim().optional(),
    refRange: z.string().trim().optional(),
    abnormalFlag: z.string().trim().optional(),
    flag: z.string().trim().optional(),
    notes: z.string().trim().optional()
  })).optional(),
  validationStatus: z.string().trim().optional(),
  verify: z.boolean().optional()
});

export const ReviewResultSchema = z.object({
  doctorNotes: z.string().trim().optional()
});

export const AccessionSpecimenSchema = z.object({
  containerType: z.string().trim().optional(),
  collectionSite: z.string().trim().optional(),
  receivedBy: z.string().trim().optional(),
  qualityRemarks: z.string().trim().optional(),
  workstationId: z.string().trim().optional()
});

export const StartProcessingSchema = z.object({
  analyzerId: z.string().trim().optional(),
  workstationId: z.string().trim().optional(),
  technicianId: z.string().trim().optional(),
  notes: z.string().trim().optional()
});

export const RejectSpecimenSchema = z.object({
  rejectionReason: z.string().trim().min(1, 'rejectionReason is required'),
  remarks: z.string().trim().optional(),
  rejectedBy: z.string().trim().optional(),
  specimenId: z.string().trim().optional()
});

export const RecollectSpecimenSchema = z.object({
  previousSpecimenId: z.string().trim().optional(),
  specimenType: z.string().trim().optional(),
  containerType: z.string().trim().optional(),
  requestedBy: z.string().trim().optional(),
  notes: z.string().trim().optional()
});

export const TechnicalValidateSchema = z.object({
  technicianId: z.string().trim().optional(),
  isAccepted: z.boolean().default(true),
  comments: z.string().trim().optional(),
  rejectionReason: z.string().trim().optional()
});

export const PathologistValidateSchema = z.object({
  pathologistId: z.string().trim().optional(),
  pathologistName: z.string().trim().optional(),
  digitalSignature: z.string().trim().optional(),
  clinicalImpression: z.string().trim().optional(),
  recommendations: z.string().trim().optional()
});

export const DeliverReportSchema = z.object({
  deliveryChannel: z.enum(['PATIENT_PORTAL', 'PHYSICIAN_EMR', 'EMAIL', 'WHATSAPP', 'SMS', 'PRINT']).or(z.string().trim()),
  recipient: z.string().trim().min(1, 'recipient is required'),
  deliveredBy: z.string().trim().optional(),
  notes: z.string().trim().optional()
});

export const AmendResultSchema = z.object({
  resultId: z.string().trim().min(1, 'resultId is required'),
  newValue: z.string().trim().min(1, 'newValue is required'),
  newAbnormalFlag: z.string().trim().optional(),
  clinicalReason: z.string().trim().min(5, 'clinicalReason must be at least 5 characters')
});

export const CreateCatalogTestSchema = z.object({
  testCode: z.string().trim().min(1, 'testCode is required'),
  testName: z.string().trim().min(1, 'testName is required'),
  shortName: z.string().trim().optional(),
  category: z.string().trim().default('HEMATOLOGY'),
  department: z.string().trim().default('PATHOLOGY'),
  specimenType: z.string().trim().optional(),
  sampleVolume: z.string().trim().optional(),
  turnaroundTargetHours: z.number().optional(),
  fastingRequired: z.boolean().optional(),
  preparationRequirements: z.string().trim().optional(),
  clinicalDescription: z.string().trim().optional(),
  status: z.string().trim().optional(),
  metadata: z.record(z.string(), z.unknown()).optional()
});

export const UpdateCatalogTestSchema = CreateCatalogTestSchema.partial();

export const CreatePanelSchema = z.object({
  panelCode: z.string().trim().min(1, 'panelCode is required'),
  panelName: z.string().trim().min(1, 'panelName is required'),
  category: z.string().trim().default('HEMATOLOGY'),
  description: z.string().trim().optional(),
  testIds: z.array(z.string().trim().min(1)).min(1, 'At least one testId is required')
});

export const EvaluateLabQcSchema = z.object({
  analyzerId: z.string().trim().min(1, 'analyzerId is required'),
  testCode: z.string().trim().min(1, 'testCode is required'),
  targetMean: z.number(),
  standardDeviation: z.number().positive('standardDeviation must be positive'),
  measuredValue: z.number(),
  lotNumber: z.string().trim().optional(),
  operatorId: z.string().trim().optional(),
  historyZScores: z.array(z.number()).optional()
});

function validateBody<T>(schema: z.ZodSchema<T>, body: unknown): T {
  const parsed = schema.safeParse(body || {});
  if (!parsed.success) {
    throw new AppError({
      message: parsed.error.issues.map((i) => i.message).join('; '),
      code: ErrorCode.VALIDATION_ERROR,
      statusCode: 400
    });
  }
  return parsed.data;
}

export const labDiagnosticsRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireModuleCommercialAccess('PATHOLOGY_LIMS'));

  // 1. Doctor creates clinical lab order
  fastify.post(
    '/api/v1/partner/lab/orders',
    {
      preHandler: [authenticate, requirePermission('lab:orders', 'create'), requireFeatureEntitlement('LAB_DIAGNOSTICS')]
    },
    async (request, reply) => {

      const payload = validateBody(CreateLabOrderSchema, request.body) as Omit<CreateLabOrderInput, 'tenantId'>;
      const data = await labDiagnosticsService.createOrder(payload, request.session);
      reply.status(201);
      return { success: true, data };
    }
  );

  // 2. Lab worklist search / filter
  fastify.get(
    '/api/v1/partner/lab/orders',
    {
      preHandler: [authenticate, requirePermission('lab:orders', 'read')]
    },
    async (request) => {
      const query = request.query as { status?: string; patientId?: string };
      const data = await labDiagnosticsService.searchOrders(request.session, query.status, query.patientId);
      return { success: true, data };
    }
  );

  // 3. Get single order by ID
  fastify.get(
    '/api/v1/partner/lab/orders/:id',
    {
      preHandler: [authenticate, requirePermission('lab:orders', 'read')]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const data = await labDiagnosticsService.getOrderById(request.session, id);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'ORDER_NOT_FOUND', message: 'Lab order not found' } };
      }
      return { success: true, data };
    }
  );

  // 4. Lab collects sample
  fastify.post(
    '/api/v1/partner/lab/orders/:id/collect-sample',
    {
      preHandler: [authenticate, requirePermission('lab:specimens', 'create')]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const payload = validateBody(CollectSpecimenSchema, request.body) as Omit<CollectSpecimenInput, 'tenantId' | 'orderId'>;
      const data = await labDiagnosticsService.collectSpecimen({
        ...payload,
        orderId: id
      }, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'ORDER_NOT_FOUND', message: 'Lab order not found' } };
      }
      return { success: true, data };
    }
  );

  // 4b. Specimen Accessioning at Laboratory
  fastify.post(
    '/api/v1/partner/lab/orders/:id/accession',
    {
      preHandler: [authenticate, requirePermission('lab:specimens', 'update')]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const payload = validateBody(AccessionSpecimenSchema, request.body) as any;
      const data = await labDiagnosticsService.accessionSpecimen(id, payload, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'ORDER_NOT_FOUND', message: 'Lab order not found' } };
      }
      return { success: true, data };
    }
  );

  // 4c. Start Analyzer / Specimen Processing
  fastify.post(
    '/api/v1/partner/lab/orders/:id/process',
    {
      preHandler: [authenticate, requirePermission('lab:specimens', 'update')]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const payload = validateBody(StartProcessingSchema, request.body) as any;
      const data = await labDiagnosticsService.startProcessing(id, payload, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'ORDER_NOT_FOUND', message: 'Lab order not found' } };
      }
      return { success: true, data };
    }
  );

  // 4d. Specimen Rejection (Pre-analytical failure, hemolysis, insufficient volume, etc.)
  fastify.post(
    '/api/v1/partner/lab/orders/:id/reject',
    {
      preHandler: [authenticate, requirePermission('lab:specimens', 'update')]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const payload = validateBody(RejectSpecimenSchema, request.body) as any;
      const data = await labDiagnosticsService.rejectSpecimen(id, payload, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'ORDER_NOT_FOUND', message: 'Lab order not found' } };
      }
      return { success: true, data };
    }
  );

  // 4e. Specimen Recollection Request (New replacement specimen barcode generation)
  fastify.post(
    '/api/v1/partner/lab/orders/:id/recollect',
    {
      preHandler: [authenticate, requirePermission('lab:specimens', 'create')]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const payload = validateBody(RecollectSpecimenSchema, request.body) as any;
      const data = await labDiagnosticsService.recollectSpecimen(id, payload, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'ORDER_NOT_FOUND', message: 'Lab order not found' } };
      }
      return { success: true, data };
    }
  );

  // 5. Result entry
  fastify.post(
    '/api/v1/partner/lab/orders/:id/results',
    {
      preHandler: [authenticate, requirePermission('lab:results', 'create')]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const payload = validateBody(EnterResultSchema, request.body) as Omit<EnterResultInput, 'tenantId' | 'orderId'>;
      const data = await labDiagnosticsService.enterResult({
        ...payload,
        orderId: id
      }, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'ORDER_NOT_FOUND', message: 'Lab order not found' } };
      }
      reply.status(201);
      return { success: true, data };
    }
  );

  // 5b. Result validation & pathologist critical verification
  fastify.patch(
    '/api/v1/partner/lab/orders/:id/results',
    {
      preHandler: [authenticate, requirePermission('lab:results', 'update')]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const payload = validateBody(EnterResultSchema, request.body) as any;
      let data = await labDiagnosticsService.enterResult({
        ...payload,
        orderId: id
      }, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'ORDER_NOT_FOUND', message: 'Lab order not found' } };
      }
      if (payload?.validationStatus === 'PATHOLOGIST_VERIFIED' || payload?.verify) {
        const verified = await labDiagnosticsService.verifyResult(id, request.session);
        if (verified) data = verified;
      }
      return { success: true, data };
    }
  );

  // 6. Result verification by Pathologist/Lab Supervisor
  const handleVerify = async (request: any, reply: any) => {
    const { id } = request.params as { id: string };
    const data = await labDiagnosticsService.verifyResult(id, request.session);
    if (!data) {
      reply.status(404);
      return { success: false, error: { code: 'ORDER_NOT_FOUND', message: 'Lab order not found' } };
    }
    return { success: true, data };
  };

  fastify.patch(
    '/api/v1/partner/lab/orders/:id/verify',
    {
      preHandler: [authenticate, requirePermission('lab:results', 'validate'), requireRoles(...PATHOLOGIST_ROLES)]
    },
    handleVerify
  );

  fastify.patch(
    '/api/v1/partner/lab/orders/:id/results/verify',
    {
      preHandler: [authenticate, requirePermission('lab:results', 'validate'), requireRoles(...PATHOLOGIST_ROLES)]
    },
    handleVerify
  );

  // 6b. Technical Validation (Lab Technologist Sign-off / Instrument Rule Acceptance)
  fastify.post(
    '/api/v1/partner/lab/orders/:id/technical-validate',
    {
      preHandler: [authenticate, requirePermission('lab:results', 'validate'), requireRoles(...TECHNICAL_LAB_VALIDATION_ROLES)]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const payload = validateBody(TechnicalValidateSchema, request.body) as any;
      const data = await labDiagnosticsService.technicalValidateResult(id, payload, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'ORDER_NOT_FOUND', message: 'Lab order not found' } };
      }
      return { success: true, data };
    }
  );

  // 6c. Pathologist Clinical Validation (Digital Signature & Immutable Diagnostic Report)
  fastify.post(
    '/api/v1/partner/lab/orders/:id/pathologist-validate',
    {
      preHandler: [authenticate, requirePermission('lab:results', 'validate'), requireRoles(...PATHOLOGIST_ROLES)]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const payload = validateBody(PathologistValidateSchema, request.body) as any;
      const data = await labDiagnosticsService.pathologistValidateResult(id, payload, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'ORDER_NOT_FOUND', message: 'Lab order not found' } };
      }
      return { success: true, data };
    }
  );

  // 6d. Diagnostic Report Delivery Dispatch (Patient Portal, EMR, Email, WhatsApp, SMS)
  fastify.post(
    '/api/v1/partner/lab/orders/:id/deliver',
    {
      preHandler: [authenticate, requirePermission('lab:orders', 'update')]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const payload = validateBody(DeliverReportSchema, request.body) as any;
      const data = await labDiagnosticsService.deliverReport(id, payload, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'ORDER_NOT_FOUND', message: 'Lab order not found' } };
      }
      return { success: true, data };
    }
  );

  // 6e. Authoritative Relational Order Diagnostic Report View
  fastify.get(
    '/api/v1/partner/lab/orders/:id/report',
    {
      preHandler: [authenticate, requirePermission('lab:orders', 'read')]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const data = await labDiagnosticsService.getOrderReport(id, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'ORDER_NOT_FOUND', message: 'Lab order not found' } };
      }
      return { success: true, data };
    }
  );

  // 6f. Barcode / Accession Number Direct Lookup
  fastify.get(
    '/api/v1/partner/lab/barcodes/:barcode',
    {
      preHandler: [authenticate, requirePermission('lab:orders', 'read')]
    },
    async (request, reply) => {
      const { barcode } = request.params as { barcode: string };
      const data = await labDiagnosticsService.lookupByBarcode(barcode, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'BARCODE_NOT_FOUND', message: 'Barcode / accession number not found' } };
      }
      return { success: true, data };
    }
  );

  // 7. Doctor Review
  fastify.patch(
    '/api/v1/partner/lab/orders/:id/review',
    {
      preHandler: [authenticate, requirePermission('lab:orders', 'update')]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const payload = validateBody(ReviewResultSchema, request.body);
      const data = await labDiagnosticsService.reviewResult(id, payload.doctorNotes, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'ORDER_NOT_FOUND', message: 'Lab order not found' } };
      }
      return { success: true, data };
    }
  );

  // 7b. Cancel Lab Order
  fastify.post(
    '/api/v1/partner/lab/orders/:id/cancel',
    {
      preHandler: [authenticate, requirePermission('lab:orders', 'update')]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const payload = validateBody(CancelLabOrderSchema, request.body);
      const data = await labDiagnosticsService.cancelOrder(id, payload.cancellationReason, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'ORDER_NOT_FOUND', message: 'Lab order not found' } };
      }
      return { success: true, data };
    }
  );

  // 7b-2. NABL & NABH 5th Edition: Result Amendment
  fastify.post(
    '/api/v1/partner/lab/orders/:id/amend',
    {
      preHandler: [authenticate, requirePermission('lab:results', 'update')]
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const payload = validateBody(AmendResultSchema, request.body);
      const data = await labDiagnosticsService.amendResult(id, payload, request.session);
      return { success: true, data };
    }
  );

  // 7b-3. NABL & NABH 5th Edition: Amendment Audit Ledger
  fastify.get(
    '/api/v1/partner/lab/orders/:id/amendments',
    {
      preHandler: [authenticate, requirePermission('lab:orders', 'read')]
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const data = await labDiagnosticsService.getAmendmentHistory(id, request.session);
      return { success: true, data };
    }
  );

  // 7c. Investigation Catalog (Scalable 5,000+ Tests SQL Pagination, Category & Search)
  fastify.get(
    '/api/v1/partner/lab/catalog',
    {
      preHandler: [authenticate, requirePermission('lab:orders', 'read')]
    },
    async (request) => {
      const query = request.query as {
        category?: string;
        search?: string;
        searchTerm?: string;
        status?: string;
        page?: string | number;
        limit?: string | number;
      };
      const page = query.page !== undefined ? Number(query.page) : undefined;
      const limit = query.limit !== undefined ? Number(query.limit) : undefined;
      const hasPaginationOrFilter =
        page !== undefined ||
        limit !== undefined ||
        Boolean(query.category) ||
        Boolean(query.search || query.searchTerm) ||
        Boolean(query.status);
      const data = await labDiagnosticsService.getCatalog(
        request.session,
        hasPaginationOrFilter
          ? ({
              category: query.category,
              searchTerm: query.search || query.searchTerm,
              status: query.status,
              page,
              limit
            } as any)
          : undefined
      );
      return { success: true, data };
    }
  );

  // 7c-2. Create Catalog Test
  fastify.post(
    '/api/v1/partner/lab/catalog',
    {
      preHandler: [authenticate, requirePermission('lab:orders', 'create')]
    },
    async (request, reply) => {
      const payload = validateBody(CreateCatalogTestSchema, request.body) as any;
      const data = await labDiagnosticsService.createCatalogTest(payload, request.session);
      reply.status(201);
      return { success: true, data };
    }
  );

  // 7c-3. Update Catalog Test
  fastify.put(
    '/api/v1/partner/lab/catalog/:id',
    {
      preHandler: [authenticate, requirePermission('lab:orders', 'update')]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const payload = validateBody(UpdateCatalogTestSchema, request.body) as any;
      const data = await labDiagnosticsService.updateCatalogTest(id, payload, request.session);
      if (!data) {
        reply.status(404);
        return { success: false, error: { code: 'TEST_NOT_FOUND', message: 'Catalog test not found' } };
      }
      return { success: true, data };
    }
  );

  // 7d. Investigation Panels
  fastify.get(
    '/api/v1/partner/lab/panels',
    {
      preHandler: [authenticate, requirePermission('lab:orders', 'read')]
    },
    async (request) => {
      const data = await labDiagnosticsService.getPanels(request.session);
      return { success: true, data };
    }
  );

  // 7d-2. Create Panel
  fastify.post(
    '/api/v1/partner/lab/panels',
    {
      preHandler: [authenticate, requirePermission('lab:orders', 'create')]
    },
    async (request, reply) => {
      const payload = validateBody(CreatePanelSchema, request.body) as any;
      const data = await labDiagnosticsService.createPanel(payload, request.session);
      reply.status(201);
      return { success: true, data };
    }
  );

  // 7e. LIS Westgard Multirule Quality Control (QC) Evaluation
  fastify.post(
    '/api/v1/partner/lab/qc/evaluate',
    {
      preHandler: [authenticate, requirePermission('lab:orders', 'update')]
    },
    async (request) => {
      const payload = validateBody(EvaluateLabQcSchema, request.body) as any;
      const data = await labDiagnosticsService.evaluateLabQc(payload, request.session);
      return { success: true, data };
    }
  );

  // 9. Real PDF Generation Endpoint (ISO 32000-1 Binary PDF)
  fastify.get(
    '/api/v1/partner/lab/orders/:id/pdf',
    {
      preHandler: [authenticate, requirePermission('lab:orders', 'print')]
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const order = await labDiagnosticsService.getOrderById(request.session, id);

      if (!order) {
        reply.status(404);
        return { success: false, error: { code: 'ORDER_NOT_FOUND', message: 'Diagnostic order not found' } };
      }

      await auditRepository.recordEvent({
        eventType: 'LAB_REPORT_PRINTED',
        resourceType: 'investigation_order',
        resourceId: id,
        tenantId: request.session.tenantId,
        branchId: request.session.branchId,
        metadata: {
          action: 'print',
          orderNumber: order.orderNumber,
          patientId: order.patientId
        }
      }, request.session);

      const isVerifiedReport = Boolean(
        order.status === 'VERIFIED' ||
        order.status === 'REVIEWED' ||
        order.status === 'DELIVERED' ||
        order.report?.reportStatus === 'FINAL' ||
        order.verifiedBy ||
        order.report?.verifyingPathologist
      );
      let computedAge: number | null = null;
      if ((order as any).patientDob) {
        const dobDate = new Date((order as any).patientDob);
        if (!Number.isNaN(dobDate.getTime())) {
          const diffYears = Math.floor((Date.now() - dobDate.getTime()) / (365.25 * 24 * 60 * 60 * 1000));
          if (diffYears >= 0 && diffYears <= 130) computedAge = diffYears;
        }
      }

      const pdfBuffer = generatePathologyPdf({
        orderNumber: order.orderNumber,
        reportNumber: order.report?.reportNumber || `REP-${order.orderNumber}`,
        patientName: order.patientName || 'Patient Record',
        patientMrn: order.patientMrn || 'N/A',
        patientAge: computedAge,
        patientGender: (order as any).patientGender || 'Not Specified',
        orderingDoctor: order.orderingDoctorName || 'Attending Clinician',
        accessionNumber: order.specimen?.accessionNumber || 'PENDING-ACCESSION',
        specimenType: order.specimen?.specimenType || order.specimens?.[0]?.specimenType || 'SPECIMEN',
        facilityName: (order as any).facilityName || (request.session as any).tenantName || 'Diagnostic Laboratory',
        organizationName: 'DOC SEARCH HEALTHCARE OS',
        orderedAt: order.orderedAt.toISOString(),
        finalizedAt: order.report?.finalizedAt ? new Date(order.report.finalizedAt).toISOString() : null,
        reportStatus: order.report?.reportStatus || order.status || 'PRELIMINARY',
        investigationName: order.testName || order.report?.reportTitle || 'Laboratory Investigation',
        category: order.category || 'DIAGNOSTICS',
        impression: order.report?.impression || (isVerifiedReport
          ? 'Measured analytes clinically correlated and verified.'
          : 'Preliminary laboratory findings awaiting pathologist verification.'),
        verifyingPathologist: order.report?.verifyingPathologist || order.verifiedBy || 'PENDING PATHOLOGIST VERIFICATION',
        isVerified: isVerifiedReport,
        results: order.results.length > 0 ? order.results.map((r) => ({
          parameterName: r.parameterName,
          resultValue: r.resultValue,
          unit: r.unit || '',
          referenceRange: r.referenceRange || '',
          abnormalFlag: r.abnormalFlag || 'NORMAL'
        })) : []
      });

      return reply
        .type('application/pdf')
        .header('Content-Disposition', `inline; filename="Report-${order.orderNumber}.pdf"`)
        .send(pdfBuffer);
    }
  );

  // 8. Patient Clinical History Lab Orders
  fastify.get(
    '/api/v1/partner/patients/:id/lab-history',
    {
      preHandler: [authenticate, requirePermission('clinical:patients', 'read')]
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const data = await labDiagnosticsService.searchOrders(request.session, undefined, id);
      return { success: true, data };
    }
  );

  // 9b. Mandatory NABL Critical Panic Value Verbal Intimation Log
  fastify.post(
    '/api/v1/partner/lab/orders/:id/panic-intimation',
    {
      preHandler: [authenticate, requirePermission('lab:results', 'update')]
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const payload = (request.body as any) || {};
      const data = await labDiagnosticsService.logPanicIntimation(id, payload, request.session);
      return {
        success: true,
        data
      };
    }
  );

  // 10. Public Live Report Verification for Smartphone QR Codes (DB-Authoritative Lookup)
  fastify.get(
    '/api/v1/partner/lab/verify-report/:token',
    async (request, reply) => {
      const { token } = request.params as { token: string };
      const cleanToken = String(token || '').trim();
      if (!cleanToken) {
        return reply.status(400).send({
          success: false,
          data: { isAuthentic: false, message: 'Verification token is required.' }
        });
      }

      const db = getDatabase();
      if (!db) {
        return reply.status(503).send({
          success: false,
          data: { isAuthentic: false, message: 'Verification database unavailable.' }
        });
      }

      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanToken);
      const [report] = await db
        .select({
          id: investigationReports.id,
          reportNumber: investigationReports.reportNumber,
          reportStatus: investigationReports.reportStatus,
          verifyingPathologist: investigationReports.verifyingPathologist,
          reportingClinician: investigationReports.reportingClinician,
          finalizedAt: investigationReports.finalizedAt,
          createdAt: investigationReports.createdAt
        })
        .from(investigationReports)
        .where(
          isUuid
            ? or(eq(investigationReports.id, cleanToken), eq(investigationReports.reportNumber, cleanToken))
            : eq(investigationReports.reportNumber, cleanToken)
        )
        .limit(1);

      if (report) {
        return {
          success: true,
          data: {
            isAuthentic: report.reportStatus !== 'CANCELLED',
            token: cleanToken,
            reportNumber: report.reportNumber,
            verificationStatus: report.reportStatus === 'FINAL' || report.reportStatus === 'AMENDED'
              ? 'NABL_ACCREDITED_OFFICIAL_RECORD'
              : `REPORT_${report.reportStatus}`,
            verifyingPathologist: report.verifyingPathologist || report.reportingClinician,
            verifiedAt: (report.finalizedAt || report.createdAt).toISOString(),
            message: report.reportStatus === 'CANCELLED'
              ? 'This laboratory report was cancelled and is no longer valid.'
              : 'Diagnostic laboratory report verified against authoritative PostgreSQL clinical ledger.'
          }
        };
      }

      // Check walk-in / order number fallback if finalized order exists
      const [order] = await db
        .select({
          id: investigationOrders.id,
          orderNumber: investigationOrders.orderNumber,
          status: investigationOrders.status,
          orderedAt: investigationOrders.orderedAt
        })
        .from(investigationOrders)
        .where(
          isUuid
            ? or(eq(investigationOrders.id, cleanToken), eq(investigationOrders.orderNumber, cleanToken))
            : eq(investigationOrders.orderNumber, cleanToken)
        )
        .limit(1);

      if (order) {
        return {
          success: true,
          data: {
            isAuthentic: true,
            token: cleanToken,
            orderNumber: order.orderNumber,
            verificationStatus: `ORDER_${order.status}`,
            verifiedAt: order.orderedAt.toISOString(),
            message: 'Diagnostic order verified in PostgreSQL clinical ledger.'
          }
        };
      }

      return reply.status(404).send({
        success: false,
        data: {
          isAuthentic: false,
          token: cleanToken,
          verificationStatus: 'NOT_FOUND',
          message: 'Verification failed: no matching laboratory report or order found.'
        }
      });
    }
  );

  // ==========================================
  // 11. LABORATORY: VACUTAINER TUBE MASTER CATALOG
  // ==========================================
  const getVacutainerTubesHandler = async () => {
    const db = getDatabase();
    const rows = await db
      .select()
      .from(vacutainerTubeCatalog)
      .where(eq(vacutainerTubeCatalog.isActive, true));

    return {
      success: true,
      data: rows.map((r: any) => ({
        key: r.tubeKey,
        name: r.name,
        additive: r.additive,
        colorName: r.colorName,
        capHex: r.capHex,
        glowHex: r.glowHex,
        volume: r.volume,
        inversions: r.inversions,
        commonTests: Array.isArray(r.commonTests) ? r.commonTests : [],
        keywords: Array.isArray(r.keywords) ? r.keywords : []
      }))
    };
  };

  fastify.get('/api/v1/laboratory/vacutainer-tubes', getVacutainerTubesHandler);
  fastify.get('/api/v1/partner/lab/vacutainer-tubes', getVacutainerTubesHandler);

  // ==========================================
  // 12. LABORATORY: PATHOLOGIST COCKPIT SPECIMENS
  // ==========================================
  const getCockpitSpecimensHandler = async (request: any) => {
    try {
      const orders = await labDiagnosticsService.searchOrders(request.session);
      const richSpecimens = (orders || []).map((ord: any) => ({
        id: ord.id,
        orderNumber: ord.orderNumber || `ORD-${ord.id.slice(0, 8)}`,
        accessionNumber: ord.accessionNumber || `ACC-${ord.id.slice(0, 8)}`,
        barcode: ord.barcode || `BC-${ord.id.slice(0, 8)}`,
        patientId: ord.patientId || '',
        patientName: ord.patientName || 'Anonymous Patient',
        patientMrn: ord.patientMrn || 'MRN-UNASSIGNED',
        patientAge: ord.patientAge ? String(ord.patientAge) : '35 Y',
        patientGender: ord.patientGender || 'OTHER',
        department: ord.department || 'BIOCHEMISTRY',
        filterCategory: ord.priority === 'STAT' ? 'CRITICAL' : 'ROUTINE',
        priority: ord.priority || 'ROUTINE',
        isCritical: ord.priority === 'STAT',
        status: ord.status || 'SAMPLE_COLLECTED',
        statusLabel: ord.status || 'COLLECTED',
        orderingDoctorName: ord.orderingDoctorName || 'Duty Clinician',
        wardOrLocation: ord.wardOrLocation || 'OPD Collection Booth',
        specimenType: ord.specimenType || 'Venous Blood',
        tubeType: ord.tubeType || 'Lavender EDTA',
        collectionTime: ord.collectedAt || new Date().toISOString(),
        intakeTime: ord.createdAt || new Date().toISOString(),
        analyzerMachine: 'Cobas e411 / Sysmex XN-550',
        clinicalHistory: ord.clinicalNotes || 'Routine Diagnostic Evaluation',
        parameters: [],
        deltaCheck: { biomarker: '', unit: '', alertMessage: '', isViolation: false, visits: [] },
        auditHistory: [],
        pathologistImpression: '',
        reflexOptions: []
      }));
      return { success: true, data: richSpecimens };
    } catch {
      return { success: true, data: [] };
    }
  };

  fastify.get('/api/v1/laboratory/specimens/cockpit', { preHandler: [authenticate, requirePermission('lab:orders', 'read')] }, getCockpitSpecimensHandler);
  fastify.get('/api/v1/partner/lab/specimens/cockpit', { preHandler: [authenticate, requirePermission('lab:orders', 'read')] }, getCockpitSpecimensHandler);
};
