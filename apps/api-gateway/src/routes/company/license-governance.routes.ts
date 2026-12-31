import { type FastifyInstance, type FastifyRequest, type FastifyReply } from 'fastify';
import { z } from 'zod';
import { machineFingerprintService } from '../../services/security/MachineFingerprintService.js';
import { antiTamperClockService } from '../../services/security/AntiTamperClockService.js';
import { licenseService } from '../../services/company/LicenseService.js';
import { licenseRepository } from '../../repositories/company/LicenseRepository.js';
import { authenticate } from '../../plugins/auth-guard.js';
import { AppError } from '@docsearch/shared-core';

const ActivateLicenseSchema = z.object({
  licenseToken: z.string().trim().min(10).max(8192)
});

const GenerateLicenseSchema = z.object({
  partnerId: z.string().trim().max(128).optional(),
  tenantId: z.string().trim().min(1).max(128),
  tenantName: z.string().trim().max(256).optional(),
  machineFingerprint: z.string().trim().min(4).max(256),
  planTier: z.string().trim().max(128).optional(),
  validityDays: z.coerce.number().int().min(1).max(3650).optional(),
  maxDoctors: z.coerce.number().int().min(1).max(10000).optional(),
  maxBranches: z.coerce.number().int().min(1).max(1000).optional(),
  maxBeds: z.coerce.number().int().min(0).max(50000).optional(),
  features: z.array(z.string().trim().min(1).max(128)).max(200).optional()
});

const HeartbeatLicenseSchema = z.object({
  licenseKey: z.string().trim().max(128).optional(),
  tenantId: z.string().trim().max(128).optional(),
  machineFingerprint: z.string().trim().max(256).optional(),
  clientTimestamp: z.coerce.number().finite().optional(),
  deviceName: z.string().trim().max(160).optional()
});

const ImportFileSchema = z.object({
  envelope: z.record(z.string(), z.unknown()).optional(),
  fileContent: z.string().max(100000).optional()
});

const BindNodeSchema = z.object({
  deviceName: z.string().trim().min(1).max(160),
  machineFingerprint: z.string().trim().min(4).max(256),
  hostname: z.string().trim().max(256).optional(),
  platform: z.string().trim().max(64).optional(),
  primaryMac: z.string().trim().max(64).optional()
});

const UnbindNodeSchema = z.object({
  nodeIdOrFp: z.string().trim().min(1).max(256)
});

const RevokeNodeSchema = z.object({
  reason: z.string().trim().max(500).optional()
});

export async function licenseGovernanceRoutes(fastify: FastifyInstance): Promise<void> {
  const requireHqLicenseAdmin = async (req: FastifyRequest) => {
    const session = req.session;
    const isAuthorized = session?.isSuperAdmin || (session?.roles && session.roles.some((r: string) => r === 'SUPER_ADMIN' || r === 'COMPANY_ADMIN'));
    if (!isAuthorized) {
      throw AppError.forbidden('Only Company HQ Admins can manage enterprise licenses and hardware nodes');
    }
  };

  /**
   * GET /api/v1/license/machine-fingerprint
   * Returns current physical hardware node fingerprint & telemetry
   */
  fastify.get('/api/v1/license/machine-fingerprint', {
    preHandler: [authenticate]
  }, async (_req: FastifyRequest, reply: FastifyReply) => {
    const telemetry = machineFingerprintService.getHardwareTelemetry();
    return reply.send({
      success: true,
      data: {
        fingerprint: telemetry.fingerprint,
        platform: telemetry.platform,
        arch: telemetry.arch,
        hostname: telemetry.hostname,
        cpuModel: telemetry.cpuModel,
        cpuCores: telemetry.cpuCores,
        primaryMac: telemetry.primaryMac
      }
    });
  });

  /**
   * GET /api/v1/license/status
   * Evaluates machine node-lock, clock integrity, and active license
   */
  fastify.get('/api/v1/license/status', {
    preHandler: [authenticate]
  }, async (req: FastifyRequest, reply: FastifyReply) => {
    const session = req.session;
    const currentFingerprint = machineFingerprintService.getMachineFingerprint();
    const clockStatus = antiTamperClockService.verifyClockIntegrity();

    const tenantId = session?.tenantId;
    if (!tenantId) {
      throw AppError.unauthorized('Authenticated tenant session is required to inspect license status');
    }
    const tenantLicenses = await licenseRepository.findByTenantId(tenantId);
    const activeLicense = tenantLicenses[0] || null;

    let evalResult = null;
    let isNodeLocked = false;
    let isSignatureValid = false;

    if (activeLicense) {
      evalResult = licenseService.evaluateLicenseStatus(activeLicense);
      isSignatureValid = licenseService.verifyLicenseSignature(activeLicense);
      const lockedFingerprint = (activeLicense.metadata as any)?.machineFingerprint;
      isNodeLocked = machineFingerprintService.verifyMachine(lockedFingerprint);
    }

    return reply.send({
      success: true,
      data: {
        machineFingerprint: currentFingerprint,
        isNodeLocked,
        clockIntegrity: clockStatus,
        activeLicense: activeLicense ? {
          id: activeLicense.id,
          licenseKey: activeLicense.licenseKey,
          status: activeLicense.status,
          planId: activeLicense.planId,
          maxDoctors: activeLicense.maxDoctors,
          maxBranches: activeLicense.maxBranches,
          expiryDate: activeLicense.expiryDate,
          evaluation: evalResult,
          isSignatureValid,
          lockedMachineFingerprint: (activeLicense.metadata as any)?.machineFingerprint || null
        } : null
      }
    });
  });

  /**
   * POST /api/v1/license/activate
   * Activates an offline cryptographic license token
   */
  fastify.post('/api/v1/license/activate', {
    preHandler: [authenticate]
  }, async (req: FastifyRequest, reply: FastifyReply) => {
    const parsed = ActivateLicenseSchema.safeParse(req.body || {});
    if (!parsed.success) {
      throw AppError.badRequest('licenseToken string is required for activation');
    }

    const result = await licenseService.activateOfflineLicenseToken(parsed.data.licenseToken);
    return reply.send(result);
  });

  /**
   * POST /api/v1/company/license/generate
   * Generates a digitally signed offline license token (HQ Admin only)
   */
  fastify.post('/api/v1/company/license/generate', {
    preHandler: [authenticate, requireHqLicenseAdmin]
  }, async (req: FastifyRequest, reply: FastifyReply) => {
    const parsed = GenerateLicenseSchema.safeParse(req.body || {});
    if (!parsed.success) {
      throw AppError.badRequest('Invalid license generation payload: ' + parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
    }
    const body = parsed.data;

    const validityDays = body.validityDays || 365;
    const now = new Date();
    const expiryDate = new Date(now.getTime() + validityDays * 24 * 60 * 60 * 1000);

    const licenseKey = licenseService.generateLicenseKey();
    const tokenData = {
      licenseKey,
      partnerId: body.partnerId || body.tenantId,
      tenantId: body.tenantId,
      tenantName: body.tenantName || 'DocSearch Licensed Clinic',
      machineFingerprint: body.machineFingerprint.trim().toUpperCase(),
      planTier: body.planTier || 'Doctor OPD Clinic Pro',
      maxSeats: 5,
      maxDoctors: body.maxDoctors ?? 5,
      maxBranches: body.maxBranches ?? 1,
      maxBeds: body.maxBeds ?? 10,
      issuedAt: now.toISOString(),
      expiryDate: expiryDate.toISOString(),
      gracePeriodDays: 15,
      features: body.features || ['OPD_CONSULTATION', 'PHARMACY_POS', 'EMR', 'DIGITAL_RX']
    };

    const licenseToken = licenseService.generateOfflineLicenseToken(tokenData);

    return reply.status(201).send({
      success: true,
      data: {
        licenseKey,
        licenseToken,
        machineFingerprint: tokenData.machineFingerprint,
        planTier: tokenData.planTier,
        expiryDate: tokenData.expiryDate,
        maxDoctors: tokenData.maxDoctors,
        formattedInstructions: `Copy this license token and paste it into Partner Platform -> Account Plan -> Offline License Activation.`
      }
    });
  });

  /**
   * POST /api/v1/license/heartbeat
   * Periodic cryptographic telemetry ping from active workstation terminals
   */
  fastify.post('/api/v1/license/heartbeat', {
    preHandler: [authenticate]
  }, async (req: FastifyRequest, reply: FastifyReply) => {
    const parsed = HeartbeatLicenseSchema.safeParse(req.body || {});
    if (!parsed.success) {
      throw AppError.badRequest('Invalid license heartbeat payload');
    }
    const body = parsed.data;

    const session = (req as any).session;
    const isSuperAdmin = Boolean(session?.isSuperAdmin || (Array.isArray(session?.roles) && session.roles.includes('SUPER_ADMIN')));
    const tenantId = (isSuperAdmin && body.tenantId) ? body.tenantId : session?.tenantId;

    if (!tenantId) {
      throw AppError.unauthorized('Authenticated tenant session is required for license heartbeat telemetry');
    }

    const fingerprint = body.machineFingerprint || machineFingerprintService.getMachineFingerprint();
    const heartbeat = await licenseService.processHeartbeat({
      licenseKey: body.licenseKey,
      tenantId,
      machineFingerprint: fingerprint,
      clientTimestamp: body.clientTimestamp,
      deviceName: body.deviceName
    });

    const statusCode = heartbeat.isAccessAllowed ? 200 : 403;
    return reply.status(statusCode).send({
      success: heartbeat.success,
      data: heartbeat
    });
  });

  /**
   * POST /api/v1/license/import-file
   * Activates a license from an uploaded/dropped air-gapped .lic file envelope
   */
  fastify.post('/api/v1/license/import-file', {
    config: { rateLimit: { max: 15, timeWindow: '1 minute' } }
  }, async (req: FastifyRequest, reply: FastifyReply) => {
    const parsed = ImportFileSchema.safeParse(req.body || {});
    if (!parsed.success) {
      throw AppError.badRequest('Invalid license import payload');
    }
    const body = parsed.data;
    let envelope: any = body.envelope;

    if (!envelope && body?.fileContent) {
      try {
        envelope = JSON.parse(body.fileContent);
      } catch {
        throw AppError.badRequest('Invalid license file: must be valid JSON');
      }
    }

    if (!envelope || typeof envelope !== 'object') {
      throw AppError.badRequest('envelope or fileContent payload is required');
    }

    const result = await licenseService.activateAirGappedEnvelope(envelope);
    return reply.send(result);
  });

  /**
   * GET /api/v1/company/licenses/:id/export-file
   * Exports an air-gapped .lic envelope file for a partner license (HQ Admin only)
   */
  fastify.get('/api/v1/company/licenses/:id/export-file', {
    preHandler: [authenticate, requireHqLicenseAdmin]
  }, async (req: FastifyRequest, reply: FastifyReply) => {
    const { id } = req.params as { id: string };
    const lic = await licenseRepository.findById(id);
    if (!lic) {
      throw AppError.notFound(`License ${id} not found`);
    }

    const envelope = licenseService.generateAirGappedLicenseEnvelope(lic);
    const jsonStr = JSON.stringify(envelope, null, 2);

    return reply
      .header('Content-Type', 'application/json')
      .header('Content-Disposition', `attachment; filename="docsearch-license-${lic.licenseKey}.lic"`)
      .send(jsonStr);
  });

  /**
   * POST /api/v1/company/licenses/:id/nodes/bind
   * Binds an additional physical workstation seat to a license
   */
  fastify.post('/api/v1/company/licenses/:id/nodes/bind', {
    preHandler: [authenticate, requireHqLicenseAdmin]
  }, async (req: FastifyRequest, reply: FastifyReply) => {
    const { id } = req.params as { id: string };
    const parsed = BindNodeSchema.safeParse(req.body || {});
    if (!parsed.success) {
      throw AppError.badRequest('deviceName and machineFingerprint are required to bind a device seat');
    }
    const body = parsed.data;

    const updated = await licenseService.bindNodeSeat(id, body as any);
    return reply.send({
      success: true,
      data: updated,
      message: `Node seat "${body.deviceName || body.machineFingerprint}" successfully bound to license.`
    });
  });

  /**
   * POST /api/v1/company/licenses/:id/nodes/unbind
   * Unbinds / releases a physical workstation seat so it can be replaced
   */
  fastify.post('/api/v1/company/licenses/:id/nodes/unbind', {
    preHandler: [authenticate, requireHqLicenseAdmin]
  }, async (req: FastifyRequest, reply: FastifyReply) => {
    const { id } = req.params as { id: string };
    const parsed = UnbindNodeSchema.safeParse(req.body || {});
    if (!parsed.success) {
      throw AppError.badRequest('nodeIdOrFp is required to unbind device seat');
    }

    const updated = await licenseService.unbindNodeSeat(id, parsed.data.nodeIdOrFp);
    return reply.send({
      success: true,
      data: updated,
      message: `Node seat "${parsed.data.nodeIdOrFp}" successfully unbound.`
    });
  });

  /**
   * POST /api/v1/company/licenses/:id/nodes/:nodeId/revoke
   * Revokes an individual physical workstation seat
   */
  fastify.post('/api/v1/company/licenses/:id/nodes/:nodeId/revoke', {
    preHandler: [authenticate, requireHqLicenseAdmin]
  }, async (req: FastifyRequest, reply: FastifyReply) => {
    const { id, nodeId } = req.params as { id: string; nodeId: string };
    const parsed = RevokeNodeSchema.safeParse(req.body || {});
    if (!parsed.success) {
      throw AppError.badRequest('Invalid revoke seat reason');
    }

    const updated = await licenseService.revokeNodeSeat(id, nodeId, parsed.data.reason);
    return reply.send({
      success: true,
      data: updated,
      message: `Node seat "${nodeId}" has been REVOKED.`
    });
  });
}

