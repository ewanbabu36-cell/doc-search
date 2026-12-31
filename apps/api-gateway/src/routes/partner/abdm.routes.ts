import crypto from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { AppError, ErrorCode } from '@docsearch/shared-core';
import { AbdmGatewayService } from '../../services/partner/AbdmGatewayService.js';
import { authenticate, requireRoles } from '../../plugins/auth-guard.js';
import { requireModuleCommercialAccess } from '../../plugins/commercial-guard.js';
import { parseWithSchema } from '../../plugins/request-validation.js';

const service = new AbdmGatewayService();
const AbdmLooseSchema = z.object({}).passthrough();
const AbdmHealthIdSearchSchema = z.object({ abhaAddress: z.string().trim().min(1).max(128) });
const AbdmDiscoverSchema = z.object({ patientAbhaAddress: z.string().trim().min(1).max(128) });
const AbdmRevokeConsentSchema = z.object({ artefactId: z.string().trim().min(1).max(128) });
const AbdmEncryptSchema = z.object({
  receiverPublicKeyPem: z.string().min(1).max(16384),
  plainTextPayload: z.union([z.string().max(1048576), z.record(z.string(), z.unknown())])
});
const AbdmDecryptSchema = z.object({
  privateKeyPem: z.string().min(1).max(16384),
  senderPublicKeyPem: z.string().min(1).max(16384),
  encryptedData: z.string().min(1).max(2097152),
  iv: z.string().min(1).max(256),
  authTag: z.string().min(1).max(256)
});

const ABDM_AUTHORIZED_ROLES = [
  'DOCTOR',
  'NURSE',
  'RECEPTIONIST',
  'HOSPITAL_ADMIN',
  'SUPER_ADMIN',
  'COMPANY_ADMIN',
  'CLINIC_ADMIN',
  'CHIEF_MEDICAL_OFFICER'
] as const;

export const abdmRoutes: FastifyPluginAsync = async (app) => {
  const commercialGuard = requireModuleCommercialAccess('ABDM_GATEWAY');
  const abdmGuard = [authenticate, requireRoles(...ABDM_AUTHORIZED_ROLES)];

  app.addHook('preHandler', async (request, reply) => {
    if (request.url.startsWith('/api/v1/abdm/callback/')) {
      return;
    }
    return commercialGuard(request, reply);
  });

  // --------------------------------------------------------------------------
  // Overview & Bridge Telemetry
  // --------------------------------------------------------------------------
  app.get(
    '/api/v1/partner/abdm/overview',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { tenantId } = request.session;
      const data = await service.getOverviewMetrics(tenantId);
      return reply.send({ success: true, data });
    }
  );

  app.get(
    '/api/v1/partner/abdm/gateway-status',
    { preHandler: abdmGuard },
    async (_request, reply) => {
      const data = await service.getGatewayStatus();
      return reply.send({ success: true, data });
    }
  );

  // --------------------------------------------------------------------------
  // Milestone 1: ABHA Registration & Verification
  // --------------------------------------------------------------------------
  app.post(
    '/api/v1/partner/abdm/m1/generate-aadhaar-otp',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { tenantId, branchId, userId } = request.session;
      const payload = parseWithSchema<Record<string, unknown>>(AbdmLooseSchema, request.body, 'ABDM payload');
      const data = await service.generateAadhaarOtp(tenantId, branchId || 'branch_default', userId, payload);
      return reply.status(200).send({ success: true, data });
    }
  );

  app.post(
    '/api/v1/partner/abdm/m1/verify-aadhaar-otp',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { tenantId, branchId, userId } = request.session;
      const payload = parseWithSchema<Record<string, unknown>>(AbdmLooseSchema, request.body, 'ABDM payload');
      const data = await service.verifyAadhaarOtp(tenantId, branchId || 'branch_default', userId, payload);
      return reply.status(201).send({ success: true, data });
    }
  );

  app.post(
    '/api/v1/partner/abdm/m1/generate-mobile-otp',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { tenantId, branchId, userId } = request.session;
      const payload = parseWithSchema<Record<string, unknown>>(AbdmLooseSchema, request.body, 'ABDM payload');
      const data = await service.generateMobileOtp(tenantId, branchId || 'branch_default', userId, payload);
      return reply.status(200).send({ success: true, data });
    }
  );

  app.post(
    '/api/v1/partner/abdm/m1/verify-mobile-otp',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { tenantId, branchId, userId } = request.session;
      const payload = parseWithSchema<Record<string, unknown>>(AbdmLooseSchema, request.body, 'ABDM payload');
      const data = await service.verifyMobileOtp(tenantId, branchId || 'branch_default', userId, payload);
      return reply.status(201).send({ success: true, data });
    }
  );

  app.post(
    '/api/v1/partner/abdm/m1/verify-demographics',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { tenantId } = request.session;
      const payload = parseWithSchema<Record<string, unknown>>(AbdmLooseSchema, request.body, 'ABDM payload');
      const data = await service.verifyDemographics(tenantId, payload);
      return reply.status(200).send({ success: true, data });
    }
  );

  app.post(
    '/api/v1/partner/abdm/m1/search-by-health-id',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { tenantId } = request.session;
      const { abhaAddress } = parseWithSchema<{ abhaAddress: string }>(AbdmHealthIdSearchSchema, request.body, 'ABHA search');
      const data = await service.searchByHealthId(tenantId, abhaAddress);
      return reply.send({ success: true, data });
    }
  );

  app.get(
    '/api/v1/partner/abdm/m1/abha-accounts',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { tenantId } = request.session;
      const data = await service.getAbhaAccounts(tenantId);
      return reply.send({ success: true, data });
    }
  );

  // --------------------------------------------------------------------------
  // Milestone 2: HIP Care Contexts & Scan and Share
  // --------------------------------------------------------------------------
  app.get(
    '/api/v1/partner/abdm/m2/care-contexts',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { tenantId } = request.session;
      const data = await service.getCareContexts(tenantId);
      return reply.send({ success: true, data });
    }
  );

  app.get(
    '/api/v1/partner/abdm/care-contexts',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { tenantId } = request.session;
      const data = await service.getCareContexts(tenantId);
      return reply.send({ success: true, data });
    }
  );

  app.post(
    '/api/v1/partner/abdm/m2/care-contexts',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { tenantId, branchId, userId } = request.session;
      const payload = parseWithSchema<Record<string, unknown>>(AbdmLooseSchema, request.body, 'ABDM payload');
      const data = await service.linkCareContext(tenantId, branchId || 'branch_default', userId, payload);
      return reply.status(201).send({ success: true, data });
    }
  );

  app.post(
    '/api/v1/partner/abdm/m2/care-contexts/discover',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { tenantId } = request.session;
      const { patientAbhaAddress } = parseWithSchema<{ patientAbhaAddress: string }>(AbdmDiscoverSchema, request.body, 'care context discovery');
      const data = await service.discoverCareContexts(tenantId, patientAbhaAddress);
      return reply.status(200).send({ success: true, data });
    }
  );

  app.post(
    '/api/v1/partner/abdm/m2/care-contexts/link/init',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { tenantId, branchId, userId } = request.session;
      const payload = parseWithSchema<Record<string, unknown>>(AbdmLooseSchema, request.body, 'ABDM payload');
      const data = await service.initCareContextLinking(tenantId, branchId || 'branch_default', userId, payload);
      return reply.status(200).send({ success: true, data });
    }
  );

  app.post(
    '/api/v1/partner/abdm/m2/care-contexts/link/confirm',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { tenantId, branchId, userId } = request.session;
      const payload = parseWithSchema<Record<string, unknown>>(AbdmLooseSchema, request.body, 'ABDM payload');
      const data = await service.confirmCareContextLinking(tenantId, branchId || 'branch_default', userId, payload);
      return reply.status(200).send({ success: true, data });
    }
  );

  app.get(
    '/api/v1/partner/abdm/m2/scan-and-share/tokens',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { tenantId } = request.session;
      const data = await service.getScanAndShareTokens(tenantId);
      return reply.send({ success: true, data });
    }
  );

  app.post(
    '/api/v1/partner/abdm/m2/scan-and-share',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { tenantId, branchId, userId } = request.session;
      const payload = parseWithSchema<Record<string, unknown>>(AbdmLooseSchema, request.body, 'ABDM payload');
      const data = await service.processScanAndShare(tenantId, branchId || 'branch_default', userId, payload);
      return reply.status(201).send({ success: true, data });
    }
  );

  // --------------------------------------------------------------------------
  // Milestone 3: Consents & FHIR R4 Bundles
  // --------------------------------------------------------------------------
  app.get(
    '/api/v1/partner/abdm/m3/consent-requests',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { tenantId } = request.session;
      const data = await service.getConsentArtefacts(tenantId);
      return reply.send({ success: true, data });
    }
  );

  app.post(
    '/api/v1/partner/abdm/m3/consent-requests',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { tenantId, branchId, userId } = request.session;
      const payload = parseWithSchema<Record<string, unknown>>(AbdmLooseSchema, request.body, 'ABDM payload');
      const data = await service.createConsentRequest(tenantId, branchId || 'branch_default', userId, payload);
      return reply.status(201).send({ success: true, data });
    }
  );

  app.post(
    '/api/v1/partner/abdm/m3/consents/revoke',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { tenantId, branchId, userId } = request.session;
      const { artefactId } = parseWithSchema<{ artefactId: string }>(AbdmRevokeConsentSchema, request.body, 'consent revocation');
      const data = await service.revokeConsent(tenantId, branchId || 'branch_default', userId, artefactId);
      return reply.status(200).send({ success: true, data });
    }
  );

  app.get(
    '/api/v1/partner/abdm/m3/fhir-bundles',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { tenantId } = request.session;
      const data = await service.getFhirBundles(tenantId);
      return reply.send({ success: true, data });
    }
  );

  app.post(
    '/api/v1/partner/abdm/m3/fhir-bundles/generate',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { tenantId, branchId, userId } = request.session;
      const payload = parseWithSchema<Record<string, unknown>>(AbdmLooseSchema, request.body, 'ABDM payload');
      const data = await service.generateFhirBundle(tenantId, branchId || 'branch_default', userId, payload);
      return reply.status(201).send({ success: true, data });
    }
  );

  app.post(
    '/api/v1/partner/abdm/m3/health-information/request',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { tenantId, branchId, userId } = request.session;
      const payload = parseWithSchema<Record<string, unknown>>(AbdmLooseSchema, request.body, 'ABDM payload');
      const data = await service.requestHealthInformationTransfer(tenantId, branchId || 'branch_default', userId, payload);
      return reply.status(200).send({ success: true, data });
    }
  );

  app.post(
    '/api/v1/partner/abdm/m3/health-information/encrypt-payload',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { receiverPublicKeyPem, plainTextPayload } = parseWithSchema<z.infer<typeof AbdmEncryptSchema>>(AbdmEncryptSchema, request.body, 'health payload encryption');
      const data = service.encryptHealthPayload(receiverPublicKeyPem, plainTextPayload);
      return reply.status(200).send({ success: true, data });
    }
  );

  app.post(
    '/api/v1/partner/abdm/m3/health-information/decrypt-payload',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { privateKeyPem, senderPublicKeyPem, encryptedData, iv, authTag } = parseWithSchema<z.infer<typeof AbdmDecryptSchema>>(AbdmDecryptSchema, request.body, 'health payload decryption');
      const data = service.decryptHealthPayload(privateKeyPem, senderPublicKeyPem, encryptedData, iv, authTag);
      return reply.status(200).send({ success: true, data });
    }
  );

  // --------------------------------------------------------------------------
  // Audit Trail
  // --------------------------------------------------------------------------
  app.get(
    '/api/v1/partner/abdm/audit-traces',
    { preHandler: abdmGuard },
    async (request, reply) => {
      const { tenantId } = request.session;
      const data = await service.getAuditTraces(tenantId);
      return reply.send({ success: true, data });
    }
  );

  // --------------------------------------------------------------------------
  // NHA Gateway Callback Handlers (Signature / Callback Secret Protected)
  // --------------------------------------------------------------------------
  const verifyAbdmCallback = (request: any) => {
    const configuredSecret = process.env['ABDM_CALLBACK_SECRET'] || '';
    const isProd = process.env['NODE_ENV'] === 'production';

    if (isProd && !configuredSecret) {
      throw new AppError({
        message: 'ABDM callback ingestion is disabled until ABDM_CALLBACK_SECRET is configured.',
        code: ErrorCode.SERVICE_UNAVAILABLE,
        statusCode: 503
      });
    }

    if (configuredSecret) {
      const provided = String(request.headers['x-abdm-secret'] || '');
      const hmacHeader = String(request.headers['x-abdm-signature'] || request.headers['x-hmac-sha256'] || '');
      const rawBody = request.rawBody || JSON.stringify(request.body || {});
      const expectedHmac = crypto.createHmac('sha256', configuredSecret).update(rawBody).digest('hex');

      const secretMatch =
        provided.length > 0 &&
        crypto.timingSafeEqual(
          crypto.createHash('sha256').update(provided).digest(),
          crypto.createHash('sha256').update(configuredSecret).digest()
        );
      const hmacMatch =
        hmacHeader.length > 0 &&
        hmacHeader.length === expectedHmac.length &&
        crypto.timingSafeEqual(Buffer.from(hmacHeader), Buffer.from(expectedHmac));

      if (!secretMatch && !hmacMatch) {
        throw new AppError({
          message: 'Unauthorized ABDM NHA callback: missing or invalid signature/secret.',
          code: ErrorCode.UNAUTHORIZED,
          statusCode: 401
        });
      }
    }
  };

  app.post(
    '/api/v1/abdm/callback/v0.5/care-contexts/on-discover',
    async (request, reply) => {
      verifyAbdmCallback(request);
      const payload = parseWithSchema<Record<string, unknown>>(AbdmLooseSchema, request.body, 'ABDM payload');
      const data = await service.handleNhaCallback('ON_DISCOVER_CALLBACK', payload);
      return reply.status(200).send(data);
    }
  );

  app.post(
    '/api/v1/abdm/callback/v0.5/consents/hip/on-notify',
    async (request, reply) => {
      verifyAbdmCallback(request);
      const payload = parseWithSchema<Record<string, unknown>>(AbdmLooseSchema, request.body, 'ABDM payload');
      const data = await service.handleNhaCallback('ON_NOTIFY_CONSENT_CALLBACK', payload);
      return reply.status(200).send(data);
    }
  );
};
