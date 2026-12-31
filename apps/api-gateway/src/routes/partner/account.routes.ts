import { type FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { partnerAccountService } from '../../services/partner/PartnerAccountService.js';
import { authenticate, requireRoles } from '../../plugins/auth-guard.js';
import { horizontalSocketGateway } from '../../services/realtime/HorizontalSocketGateway.js';
import { AppError, ErrorCode } from '@docsearch/shared-core';

const ProfilePatchSchema = z.record(z.string(), z.unknown());
const PreferencesPatchSchema = z.record(z.string(), z.unknown());
const OperationalSettingsPatchSchema = z.record(z.string(), z.unknown());
const InitiateRenewalOrderSchema = z
  .object({
    planId: z.string().trim().min(1).max(128).optional(),
    planCode: z.string().trim().min(1).max(128).optional(),
    durationYears: z.coerce.number().int().min(1).max(10).optional(),
    billingCycle: z.string().trim().max(32).optional()
  })
  .passthrough();
const VerifyRenewalPaymentSchema = z
  .object({
    orderId: z.string().trim().min(1).max(128).optional(),
    razorpay_order_id: z.string().trim().min(1).max(128).optional(),
    razorpay_payment_id: z.string().trim().min(1).max(128).optional(),
    razorpay_signature: z.string().trim().min(1).max(256).optional()
  })
  .passthrough();

function parseAccountBody<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new AppError({
      message: 'Invalid account payload: ' + parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      code: ErrorCode.VALIDATION_ERROR,
      statusCode: 400,
      details: parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }))
    });
  }
  return parsed.data;
}

export const partnerAccountRoutes: FastifyPluginAsync = async (fastify) => {
  /**
   * GET /api/v1/partner/account/plan-and-features
   * Authoritative read endpoint for the authenticated partner's
   * organization profile, current plan, subscription status, validity,
   * feature entitlement matrix (available vs locked), and usage limits.
   * 
   * Strict server-side scoping to authenticated session's tenantId.
   * No client-supplied partnerId or tenantId parameter is accepted (Zero IDOR).
   */
  fastify.get(
    '/api/v1/partner/account/plan-and-features',
    {
      preHandler: [authenticate]
    },
    async (request) => {
      const data = await partnerAccountService.getPlanAndFeatures(request.session);
      return { success: true, data };
    }
  );

  /**
   * GET /api/v1/partner/account/profile
   * GET /api/v1/partner/profile
   * Authoritative read endpoints for partner profile details and verification status.
   * Strictly guaranteed: Never blocked by commercial license, expired subscription, or feature gates.
   */
  fastify.get(
    '/api/v1/partner/account/profile',
    {
      preHandler: [authenticate]
    },
    async (request) => {
      const data = await partnerAccountService.getPlanAndFeatures(request.session);
      return { success: true, data: data.organizationProfile, fullAccount: data };
    }
  );

  fastify.get(
    '/api/v1/partner/profile',
    {
      preHandler: [authenticate]
    },
    async (request) => {
      const data = await partnerAccountService.getPlanAndFeatures(request.session);
      return { success: true, data: data.organizationProfile, fullAccount: data };
    }
  );

  /**
   * PUT /api/v1/partner/account/profile
   * PUT /api/v1/partner/profile
   * Updates partner profile statutory fields, address, and marks profile as completed.
   */
  const PROFILE_UPDATE_ROLES = [
    'SUPER_ADMIN',
    'COMPANY_ADMIN',
    'PARTNER_ADMIN',
    'OWNER',
    'HOSPITAL_ADMIN',
    'CLINIC_ADMIN',
    'PATHOLOGY_ADMIN',
    'PHARMACY_ADMIN',
    'DIAGNOSTIC_ADMIN',
    'BRANCH_MANAGER'
  ] as const;

  fastify.put(
    '/api/v1/partner/account/profile',
    {
      preHandler: [authenticate, requireRoles(...PROFILE_UPDATE_ROLES)]
    },
    async (request) => {
      const body = parseAccountBody(ProfilePatchSchema, request.body || {});
      const data = await partnerAccountService.updateProfile(request.session, body as any);
      return { success: true, data };
    }
  );

  fastify.put(
    '/api/v1/partner/profile',
    {
      preHandler: [authenticate, requireRoles(...PROFILE_UPDATE_ROLES)]
    },
    async (request) => {
      const body = parseAccountBody(ProfilePatchSchema, request.body || {});
      const data = await partnerAccountService.updateProfile(request.session, body as any);
      return { success: true, data };
    }
  );

  fastify.patch(
    '/api/v1/partner/account/profile',
    {
      preHandler: [authenticate, requireRoles(...PROFILE_UPDATE_ROLES)]
    },
    async (request) => {
      const body = parseAccountBody(ProfilePatchSchema, request.body || {});
      const data = await partnerAccountService.updateProfile(request.session, body as any);
      return { success: true, data };
    }
  );

  fastify.patch(
    '/api/v1/partner/profile',
    {
      preHandler: [authenticate, requireRoles(...PROFILE_UPDATE_ROLES)]
    },
    async (request) => {
      const body = parseAccountBody(ProfilePatchSchema, request.body || {});
      const data = await partnerAccountService.updateProfile(request.session, body as any);
      return { success: true, data };
    }
  );

  /**
   * GET /api/v1/partner/account/preferences
   * GET /api/v1/partner/preferences
   * Retrieves partner/user UI preferences (themePreference, display modes, etc.)
   */
  fastify.get(
    '/api/v1/partner/account/preferences',
    {
      preHandler: [authenticate]
    },
    async (request) => {
      const data = await partnerAccountService.getPreferences(request.session);
      return { success: true, data };
    }
  );

  fastify.get(
    '/api/v1/partner/preferences',
    {
      preHandler: [authenticate]
    },
    async (request) => {
      const data = await partnerAccountService.getPreferences(request.session);
      return { success: true, data };
    }
  );

  /**
   * PATCH /api/v1/partner/account/preferences
   * PUT /api/v1/partner/account/preferences
   * Persists partner/user UI preferences (themePreference, etc.) to PostgreSQL
   */
  fastify.patch(
    '/api/v1/partner/account/preferences',
    {
      preHandler: [authenticate]
    },
    async (request) => {
      const body = parseAccountBody(PreferencesPatchSchema, request.body || {});
      const data = await partnerAccountService.updatePreferences(request.session, body as any);
      return { success: true, data };
    }
  );

  fastify.put(
    '/api/v1/partner/account/preferences',
    {
      preHandler: [authenticate]
    },
    async (request) => {
      const body = parseAccountBody(PreferencesPatchSchema, request.body || {});
      const data = await partnerAccountService.updatePreferences(request.session, body as any);
      return { success: true, data };
    }
  );

  fastify.patch(
    '/api/v1/partner/preferences',
    {
      preHandler: [authenticate]
    },
    async (request) => {
      const body = parseAccountBody(PreferencesPatchSchema, request.body || {});
      const data = await partnerAccountService.updatePreferences(request.session, body as any);
      return { success: true, data };
    }
  );

  /**
   * GET /api/v1/partner/account/renewal-status
   * Authoritative commercial lifecycle & locked-account recovery status.
   */
  fastify.get(
    '/api/v1/partner/account/renewal-status',
    {
      preHandler: [authenticate]
    },
    async (request) => {
      const { ewanAssistantService } = await import('../../services/ai/EwanAssistantService.js');
      const data = await ewanAssistantService.getPartnerEwanContext(request.session);
      return { success: true, data };
    }
  );

  /**
   * POST /api/v1/partner/account/renewal/initiate-order
   * Initiates a deterministic renewal order from HQ-configured plans & price_versions.
   */
  fastify.post(
    '/api/v1/partner/account/renewal/initiate-order',
    {
      preHandler: [authenticate]
    },
    async (request, reply) => {
      const body = parseAccountBody(InitiateRenewalOrderSchema, request.body || {});
      const { ewanAssistantService } = await import('../../services/ai/EwanAssistantService.js');
      const data = await ewanAssistantService.initiateRenewalOrder(request.session, body as any);
      return reply.status(201).send({ success: true, data });
    }
  );

  /**
   * POST /api/v1/partner/account/renewal/verify-payment
   * Verifies cryptographic payment signature, enforces idempotency, extends license,
   * recalculates entitlements, and unlocks the partner account.
   */
  fastify.post(
    '/api/v1/partner/account/renewal/verify-payment',
    {
      preHandler: [authenticate]
    },
    async (request) => {
      const body = parseAccountBody(VerifyRenewalPaymentSchema, request.body || {});
      const { ewanAssistantService } = await import('../../services/ai/EwanAssistantService.js');
      const data = await ewanAssistantService.verifyAndSettleRenewalPayment(request.session, body as any);
      return { success: true, data };
    }
  );

  /**
   * Phase 1: Operational Settings & Facility Branding Vault Endpoints
   * GET /api/v1/partner/settings
   * GET /api/v1/partner/account/settings
   */
  fastify.get(
    '/api/v1/partner/settings',
    {
      preHandler: [authenticate]
    },
    async (request) => {
      const data = await partnerAccountService.getOperationalSettings(request.session);
      return { success: true, data };
    }
  );

  fastify.get(
    '/api/v1/partner/account/settings',
    {
      preHandler: [authenticate]
    },
    async (request) => {
      const data = await partnerAccountService.getOperationalSettings(request.session);
      return { success: true, data };
    }
  );

  /**
   * PUT /api/v1/partner/settings
   * PUT /api/v1/partner/account/settings
   * PATCH /api/v1/partner/settings
   * Authoritatively updates clinic operational settings, Rx letterhead pads,
   * logos, stamps, margins, and printer/call configs in PostgreSQL
   */
  fastify.put(
    '/api/v1/partner/settings',
    {
      preHandler: [authenticate]
    },
    async (request) => {
      const body = parseAccountBody(OperationalSettingsPatchSchema, request.body || {});
      const data = await partnerAccountService.updateOperationalSettings(request.session, body as any);
      const tenantId = request.session?.tenantId || '*';
      void horizontalSocketGateway.broadcast(tenantId, 'PARTNER_CONFIG_MUTATED', {
        type: 'SETTINGS_UPDATED',
        tenantId,
        timestamp: new Date().toISOString()
      });
      return { success: true, data };
    }
  );

  fastify.put(
    '/api/v1/partner/account/settings',
    {
      preHandler: [authenticate]
    },
    async (request) => {
      const body = parseAccountBody(OperationalSettingsPatchSchema, request.body || {});
      const data = await partnerAccountService.updateOperationalSettings(request.session, body as any);
      const tenantId = request.session?.tenantId || '*';
      void horizontalSocketGateway.broadcast(tenantId, 'PARTNER_CONFIG_MUTATED', {
        type: 'SETTINGS_UPDATED',
        tenantId,
        timestamp: new Date().toISOString()
      });
      return { success: true, data };
    }
  );

  fastify.patch(
    '/api/v1/partner/settings',
    {
      preHandler: [authenticate]
    },
    async (request) => {
      const body = parseAccountBody(OperationalSettingsPatchSchema, request.body || {});
      const data = await partnerAccountService.updateOperationalSettings(request.session, body as any);
      const tenantId = request.session?.tenantId || '*';
      void horizontalSocketGateway.broadcast(tenantId, 'PARTNER_CONFIG_MUTATED', {
        type: 'SETTINGS_UPDATED',
        tenantId,
        timestamp: new Date().toISOString()
      });
      return { success: true, data };
    }
  );
};
