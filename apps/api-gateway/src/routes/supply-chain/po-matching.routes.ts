import { type FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { threeWayPoMatchingService } from '../../services/supply-chain/ThreeWayPoMatchingService.js';
import { authenticate, requireRoles, requireTenantId } from '../../plugins/auth-guard.js';

const SUPPLY_CHAIN_FINANCE_ROLES = [
  'FINANCE_MANAGER',
  'HOSPITAL_ADMIN',
  'SUPER_ADMIN',
  'COMPANY_ADMIN'
] as const;

export const poMatchingRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get(
    '/api/v1/supply-chain/matching/discrepancies',
    { preHandler: [authenticate, requireRoles(...SUPPLY_CHAIN_FINANCE_ROLES)] },
    async (request) => {
      const tenantId = requireTenantId(request);
      const query = (request.query as Record<string, string>) || {};
      const discrepancies = await threeWayPoMatchingService.getDiscrepancies(
        tenantId,
        query['status'] || query['exceptionType']
      );
      return { success: true, data: discrepancies };
    }
  );

  fastify.get(
    '/api/v1/supply-chain/rop/alerts',
    { preHandler: [authenticate, requireRoles(...SUPPLY_CHAIN_FINANCE_ROLES)] },
    async (request) => {
      const tenantId = requireTenantId(request);
      const alerts = await threeWayPoMatchingService.getRopAlerts(tenantId);
      return { success: true, data: alerts };
    }
  );

  const ReconcileSchema = z.object({
    discrepancyId: z.string().min(1),
    action: z.enum(['APPROVE_UNDER_TOLERANCE', 'REJECT_RAISE_CDN']),
    notes: z.string().optional()
  });

  fastify.post(
    '/api/v1/supply-chain/matching/reconcile',
    { preHandler: [authenticate, requireRoles(...SUPPLY_CHAIN_FINANCE_ROLES)] },
    async (request, reply) => {
      const tenantId = requireTenantId(request);
      const parsed = ReconcileSchema.parse(request.body || {});
      const result = await threeWayPoMatchingService.reconcileDiscrepancy({
        tenantId,
        discrepancyId: parsed.discrepancyId,
        action: parsed.action,
        notes: parsed.notes
      });
      if (!result.success) {
        return reply.status(404).send({ success: false, data: result });
      }
      return { success: true, data: result };
    }
  );

  const AutoPoSchema = z.object({
    sku: z.string().min(1)
  });

  fastify.post(
    '/api/v1/supply-chain/rop/auto-po',
    { preHandler: [authenticate, requireRoles(...SUPPLY_CHAIN_FINANCE_ROLES)] },
    async (request, reply) => {
      const tenantId = requireTenantId(request);
      const parsed = AutoPoSchema.parse(request.body || {});
      const result = await threeWayPoMatchingService.triggerAutoPurchaseOrder(tenantId, parsed.sku);
      if (!result.success) {
        return reply.status(404).send({ success: false, data: result });
      }
      return { success: true, data: result };
    }
  );
};
