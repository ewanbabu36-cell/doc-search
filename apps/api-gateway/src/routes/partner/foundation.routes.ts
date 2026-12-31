import { type FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { partnerFoundationService } from '../../services/partner/PartnerFoundationService.js';
import { authenticate, requirePermission } from '../../plugins/auth-guard.js';
import { requireModuleCommercialAccess } from '../../plugins/commercial-guard.js';
import { parseWithSchema } from '../../plugins/request-validation.js';
import { type CreatePartnerData } from '../../repositories/partner/PartnerFoundationRepository.js';

const FoundationLooseSchema = z.object({}).passthrough();

export const partnerFoundationRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireModuleCommercialAccess('OPERATIONS'));

  fastify.get(
    '/api/v1/partner/foundation/overview',
    {
      preHandler: [authenticate, requirePermission('partners', 'read')]
    },
    async (request) => {
      const overview = await partnerFoundationService.getOverview(request.session);
      return { success: true, data: overview };
    }
  );

  fastify.get(
    '/api/v1/partner/foundation/partners',
    {
      preHandler: [authenticate, requirePermission('partners', 'read')]
    },
    async (request) => {
      const partners = await partnerFoundationService.getPartners(request.session);
      return { success: true, data: partners };
    }
  );

  fastify.get(
    '/api/v1/partner/foundation/organizations',
    {
      preHandler: [authenticate, requirePermission('partners', 'read')]
    },
    async (request) => {
      const query = request.query as { partnerId?: string };
      const organizations = await partnerFoundationService.getOrganizations(request.session, query?.partnerId);
      return { success: true, data: organizations };
    }
  );

  fastify.get(
    '/api/v1/partner/foundation/facilities',
    {
      preHandler: [authenticate, requirePermission('partners', 'read')]
    },
    async (request) => {
      const query = request.query as { partnerId?: string; organizationId?: string };
      const facilities = await partnerFoundationService.getFacilities(request.session, query?.partnerId, query?.organizationId);
      return { success: true, data: facilities };
    }
  );

  fastify.post(
    '/api/v1/partner/foundation/partners',
    {
      preHandler: [authenticate, requirePermission('partners', 'create')]
    },
    async (request, reply) => {
      const payload = parseWithSchema<Omit<CreatePartnerData, 'tenantId'>>(FoundationLooseSchema, request.body, 'partner creation payload');
      const created = await partnerFoundationService.createPartner(payload, request.session);
      reply.status(201);
      return { success: true, data: created };
    }
  );

  fastify.post(
    '/api/v1/partner/foundation/doctor-chamber-profile',
    {
      preHandler: [authenticate]
    },
    async (request) => {
      const payload = parseWithSchema<Record<string, unknown>>(FoundationLooseSchema, request.body, 'doctor chamber profile');
      const result = await partnerFoundationService.ensureDoctorChamberProfile(request.session, payload);
      return { success: true, data: result };
    }
  );

  fastify.get(
    '/api/v1/partner/foundation/doctor-chamber-profile',
    {
      preHandler: [authenticate]
    },
    async (request) => {
      const result = await partnerFoundationService.ensureDoctorChamberProfile(request.session);
      return { success: true, data: result };
    }
  );
};
