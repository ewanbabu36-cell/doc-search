import { type FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { antibiogramCdssService } from '../../services/clinical/AntibiogramCdssService.js';
import { authenticate, requireRoles, requireTenantId } from '../../plugins/auth-guard.js';
import { AppError, ErrorCode } from '@docsearch/shared-core';
import { parseWithSchema } from '../../plugins/request-validation.js';

const ANTIBIOGRAM_CLINICAL_ROLES = [
  'DOCTOR',
  'NURSE',
  'PHARMACIST',
  'LAB_TECHNICIAN',
  'CHIEF_MEDICAL_OFFICER',
  'HOSPITAL_ADMIN',
  'SUPER_ADMIN',
  'COMPANY_ADMIN'
] as const;

const EvaluateRxSchema = z.object({
  facilityId: z.string().trim().min(1).max(128),
  prescribedDrugName: z.string().trim().min(1).max(200),
  presumedPathogen: z.string().trim().max(200).optional(),
  infectionSite: z.string().trim().max(128).optional()
});

export const antibiogramRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get(
    '/api/v1/partner/clinical/antibiogram/:facilityId',
    { preHandler: [authenticate, requireRoles(...ANTIBIOGRAM_CLINICAL_ROLES)] },
    async (request, reply) => {
      const { facilityId } = request.params as { facilityId: string };
      const session = request.session;
      const tenantId = requireTenantId(request);

      const isAuthorizedFacility = Boolean(
        session.isSuperAdmin ||
        session.tenantId === facilityId ||
        session.branchId === facilityId
      );

      if (!isAuthorizedFacility) {
        throw new AppError({
          code: ErrorCode.FORBIDDEN,
          message: `Access Denied: You do not have permission to view antimicrobial resistance profiles for facility '${facilityId}'.`,
          statusCode: 403
        });
      }

      const data = await antibiogramCdssService.getFacilityAntibiogram(tenantId, facilityId);
      if (!data) {
        return reply.status(200).send({
          success: true,
          data: null,
          message: 'No institutional antibiogram isolates recorded yet for this facility.'
        });
      }

      return { success: true, data };
    }
  );

  fastify.post(
    '/api/v1/partner/clinical/antibiogram/evaluate-rx',
    { preHandler: [authenticate, requireRoles(...ANTIBIOGRAM_CLINICAL_ROLES)] },
    async (request) => {
      const tenantId = requireTenantId(request);
      const body = parseWithSchema<z.infer<typeof EvaluateRxSchema>>(EvaluateRxSchema, request.body, 'antibiogram Rx evaluation');
      const evaluation = await antibiogramCdssService.evaluatePrescription({
        tenantId,
        ...body
      });
      return { success: true, data: evaluation };
    }
  );
};
