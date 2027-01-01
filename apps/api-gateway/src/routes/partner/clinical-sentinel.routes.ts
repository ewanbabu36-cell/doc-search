import { type FastifyPluginAsync } from 'fastify';
import { sepsisDeteriorationSentinelService, type SepsisAssessmentRequest } from '../../services/clinical/SepsisDeteriorationSentinelService.js';
import { authenticate, requireRoles, requireTenantId } from '../../plugins/auth-guard.js';
import { parseSafeBody } from '../../plugins/request-validation.js';

export const clinicalSentinelRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.post(
    '/api/v1/partner/clinical/sepsis-assessment',
    {
      preHandler: [authenticate, requireRoles('SUPER_ADMIN', 'COMPANY_ADMIN', 'HOSPITAL_ADMIN', 'CLINIC_ADMIN', 'CHIEF_MEDICAL_OFFICER', 'DOCTOR', 'NURSE')]
    },
    async (request, reply) => {
      const tenantId = requireTenantId(request);
      const body = parseSafeBody<any>(request.body) as SepsisAssessmentRequest;
      const evaluation = await sepsisDeteriorationSentinelService.evaluateAndPersist(tenantId, body);
      return reply.status(201).send({
        success: true,
        data: evaluation
      });
    }
  );

  fastify.get(
    '/api/v1/partner/clinical/deterioration-radar/:patientId',
    {
      preHandler: [authenticate, requireRoles('SUPER_ADMIN', 'COMPANY_ADMIN', 'HOSPITAL_ADMIN', 'CLINIC_ADMIN', 'CHIEF_MEDICAL_OFFICER', 'DOCTOR', 'NURSE')]
    },
    async (request, reply) => {
      const tenantId = requireTenantId(request);
      const { patientId } = request.params as { patientId: string };
      const data = await sepsisDeteriorationSentinelService.getPatientDeteriorationRadar(tenantId, patientId);
      if (!data) {
        return reply.status(404).send({
          success: false,
          error: {
            code: 'ASSESSMENT_NOT_FOUND',
            message: `No persisted sepsis/deterioration assessment found for patient '${patientId}'.`
          }
        });
      }
      return {
        success: true,
        data
      };
    }
  );
};
