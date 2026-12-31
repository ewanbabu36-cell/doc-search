import { type FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { companyAdminService } from '../../services/company/CompanyAdminService.js';
import { authenticate, requirePermission, requireRoles } from '../../plugins/auth-guard.js';
import { AppError, ErrorCode } from '@docsearch/shared-core';
import type {
  CreateInternalEmployeeRequest,
  CreateLegalEntityRequest,
  CreateDepartmentRequest,
  CreateDesignationRequest
} from '@docsearch/api-contracts';

const EmployeeStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED', 'INACTIVE', 'TERMINATED', 'INVITED', 'ON_LEAVE']),
  reason: z.string().trim().max(500).optional()
});

const LooseObjectMinSchema = z.object({}).passthrough();

function validateOr400<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input || {});
  if (!parsed.success) {
    throw new AppError({
      message: 'Validation failed: ' + parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      code: ErrorCode.VALIDATION_ERROR,
      statusCode: 400,
      details: parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }))
    });
  }
  return parsed.data;
}

export const companyAdminRoutes: FastifyPluginAsync = async (fastify) => {
  // --- INTERNAL EMPLOYEES ---
  fastify.get(
    '/api/v1/company/admin/internal-employees',
    {
      preHandler: [authenticate, requirePermission('admin', 'read')]
    },
    async (request) => {
      const employees = await companyAdminService.getEmployees(request.session);
      return { success: true, data: employees };
    }
  );

  fastify.post(
    '/api/v1/company/admin/internal-employees',
    {
      preHandler: [authenticate, requirePermission('admin', 'create'), requireRoles('SUPER_ADMIN', 'COMPANY_ADMIN')]
    },
    async (request) => {
      const body = validateOr400(LooseObjectMinSchema, request.body) as unknown as CreateInternalEmployeeRequest;
      const employee = await companyAdminService.createEmployee(body, request.session);
      return { success: true, data: employee };
    }
  );

  fastify.patch(
    '/api/v1/company/admin/internal-employees/:id/status',
    {
      preHandler: [authenticate, requirePermission('admin', 'update'), requireRoles('SUPER_ADMIN', 'COMPANY_ADMIN')]
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const body = validateOr400(EmployeeStatusSchema, request.body);
      const updated = await companyAdminService.updateEmployeeStatus(id, body.status, body.reason || 'Status updated via admin console', request.session);
      return { success: true, data: updated };
    }
  );

  fastify.delete(
    '/api/v1/company/admin/internal-employees/:id',
    {
      preHandler: [authenticate, requirePermission('admin', 'delete'), requireRoles('SUPER_ADMIN', 'COMPANY_ADMIN')]
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const res = await companyAdminService.deleteEmployee(id, request.session);
      return { success: true, data: res };
    }
  );

  // --- LEGAL ENTITIES ---
  fastify.get(
    '/api/v1/company/admin/legal-entities',
    {
      preHandler: [authenticate, requirePermission('admin', 'read')]
    },
    async (request) => {
      const entities = await companyAdminService.getLegalEntities(request.session);
      return { success: true, data: entities };
    }
  );

  fastify.post(
    '/api/v1/company/admin/legal-entities',
    {
      preHandler: [authenticate, requirePermission('admin', 'create'), requireRoles('SUPER_ADMIN', 'COMPANY_ADMIN')]
    },
    async (request) => {
      const body = request.body as CreateLegalEntityRequest;
      const entity = await companyAdminService.createLegalEntity(body, request.session);
      return { success: true, data: entity };
    }
  );

  // --- DEPARTMENTS ---
  fastify.get(
    '/api/v1/company/admin/departments',
    {
      preHandler: [authenticate, requirePermission('admin', 'read')]
    },
    async (request) => {
      const depts = await companyAdminService.getDepartments(request.session);
      return { success: true, data: depts };
    }
  );

  fastify.post(
    '/api/v1/company/admin/departments',
    {
      preHandler: [authenticate, requirePermission('admin', 'create'), requireRoles('SUPER_ADMIN', 'COMPANY_ADMIN')]
    },
    async (request) => {
      const body = request.body as CreateDepartmentRequest;
      const dept = await companyAdminService.createDepartment(body, request.session);
      return { success: true, data: dept };
    }
  );

  // --- DESIGNATIONS ---
  fastify.get(
    '/api/v1/company/admin/designations',
    {
      preHandler: [authenticate, requirePermission('admin', 'read')]
    },
    async (request) => {
      const desigs = await companyAdminService.getDesignations(request.session);
      return { success: true, data: desigs };
    }
  );

  fastify.post(
    '/api/v1/company/admin/designations',
    {
      preHandler: [authenticate, requirePermission('admin', 'create'), requireRoles('SUPER_ADMIN', 'COMPANY_ADMIN')]
    },
    async (request) => {
      const body = request.body as CreateDesignationRequest;
      const desig = await companyAdminService.createDesignation(body, request.session);
      return { success: true, data: desig };
    }
  );

  // --- POLICIES ---
  fastify.get(
    '/api/v1/company/admin/policies',
    {
      preHandler: [authenticate, requirePermission('admin', 'read')]
    },
    async (request) => {
      const policies = await companyAdminService.getPolicies(request.session);
      return { success: true, data: policies };
    }
  );

  // --- COMPLIANCE OFFICERS ---
  fastify.get(
    '/api/v1/company/admin/compliance-officers',
    {
      preHandler: [authenticate, requirePermission('admin', 'read')]
    },
    async (request) => {
      const officers = await companyAdminService.getComplianceOfficers(request.session);
      return { success: true, data: officers };
    }
  );

  // --- BOARD MEMBERS ---
  fastify.get(
    '/api/v1/company/admin/board-members',
    {
      preHandler: [authenticate, requirePermission('admin', 'read')]
    },
    async (request) => {
      const members = await companyAdminService.getBoardMembers(request.session);
      return { success: true, data: members };
    }
  );

  // --- GOVERNANCE EVENTS ---
  fastify.get(
    '/api/v1/company/admin/governance-events',
    {
      preHandler: [authenticate, requirePermission('admin', 'read')]
    },
    async (request) => {
      const events = await companyAdminService.getGovernanceEvents(request.session);
      return { success: true, data: events };
    }
  );

  // --- AUDIT TRACES ---
  fastify.get(
    '/api/v1/company/admin/audit-traces',
    {
      preHandler: [authenticate, requirePermission('admin', 'read')]
    },
    async (request) => {
      const traces = await companyAdminService.getAuditTraces(request.session);
      return { success: true, data: traces };
    }
  );
};

