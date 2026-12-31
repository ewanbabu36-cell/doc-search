import { type FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { authenticate } from '../../plugins/auth-guard.js';
import { systemObservabilityService } from '../../services/reliability/SystemObservabilityService.js';
import { auditIntegrityService } from '../../services/reliability/AuditIntegrityService.js';
import { retryAndDlqService } from '../../services/reliability/RetryAndDlqService.js';
import { disasterRecoveryService } from '../../services/reliability/DisasterRecoveryService.js';
import { AppError, ErrorCode } from '@docsearch/shared-core';

const VerifyLedgerSchema = z.object({
  tenantId: z.string().trim().max(128).optional(),
  startDate: z.string().trim().max(64).optional(),
  endDate: z.string().trim().max(64).optional()
});

const DiscardDlqSchema = z.object({
  reason: z.string().trim().max(500).optional()
});

const CreateBackupSchema = z.object({
  resourceReference: z.string().trim().max(256).optional(),
  environment: z.string().trim().max(64).optional(),
  backupType: z.enum(['FULL', 'INCREMENTAL', 'DIFFERENTIAL']).optional(),
  retentionDays: z.coerce.number().int().min(1).max(3650).optional()
});

const RestoreDrillSchema = z.object({
  backupId: z.string().trim().min(1).max(256)
});

export const hqReliabilityRoutes: FastifyPluginAsync = async (fastify) => {
  // Access control helper for HQ/Superadmin
  const requireHqAdmin = async (request: any) => {
    const session = request.session;
    const isSuperAdmin = Boolean(
      session?.isSuperAdmin ||
      (session?.roles || []).some((r: string) =>
        ['SUPER_ADMIN', 'COMPANY_ADMIN', 'SECURITY_ADMIN', 'SYSTEM_ADMIN'].includes(r)
      )
    );
    if (!isSuperAdmin) {
      throw new AppError({
        code: ErrorCode.FORBIDDEN,
        message: 'Access denied: Requires HQ or Superadmin role.',
        statusCode: 403
      });
    }
  };

  // -------------------------------------------------------------------------
  // 1. Observability & Operational Metrics
  // -------------------------------------------------------------------------
  const handleMetrics = async (request: any) => {
    const data = await systemObservabilityService.getSystemMetrics(request.session);
    return { success: true, data };
  };

  const handleHealth = async (request: any) => {
    const data = await systemObservabilityService.getSystemMetrics();
    const roles: string[] = Array.isArray(request.session?.roles) ? request.session.roles : [];
    const isAdmin = Boolean(
      request.session?.isSuperAdmin ||
      roles.some((r) => ['SUPER_ADMIN', 'COMPANY_ADMIN', 'SECURITY_ADMIN', 'SYSTEM_ADMIN'].includes(r))
    );
    if (!isAdmin) {
      // Load balancer probe: expose minimal liveness/readiness only (no internal DB/queue details)
      return {
        success: true,
        status: data.status,
        timestamp: data.timestamp
      };
    }
    return {
      success: true,
      status: data.status,
      timestamp: data.timestamp,
      database: data.database,
      queues: data.queues
    };
  };

  fastify.get('/api/v1/hq/reliability/metrics', { preHandler: [authenticate, requireHqAdmin] }, handleMetrics);
  fastify.get('/api/v1/hq/reliability/health', handleHealth);
  fastify.get('/api/v1/company/reliability/metrics', { preHandler: [authenticate, requireHqAdmin] }, handleMetrics);
  fastify.get('/api/v1/company/reliability/health', handleHealth);

  // -------------------------------------------------------------------------
  // 2. Platform Audit Ledger Verification
  // -------------------------------------------------------------------------
  const handleVerifyLedger = async (request: any) => {
    const parsed = VerifyLedgerSchema.safeParse(request.body || {});
    if (!parsed.success) {
      throw new AppError({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Invalid ledger verification filter payload.',
        statusCode: 400,
        details: parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }))
      });
    }
    const body = parsed.data;
    const data = await auditIntegrityService.verifyAuditLedger(
      request.session,
      {
        tenantId: body.tenantId || undefined,
        startDate: body.startDate ? new Date(body.startDate) : undefined,
        endDate: body.endDate ? new Date(body.endDate) : undefined
      }
    );
    return { success: true, data };
  };

  fastify.post('/api/v1/hq/reliability/audit/verify-ledger', { preHandler: [authenticate, requireHqAdmin] }, handleVerifyLedger);
  fastify.post('/api/v1/company/reliability/audit/verify-ledger', { preHandler: [authenticate, requireHqAdmin] }, handleVerifyLedger);

  // -------------------------------------------------------------------------
  // 3. Dead Letter Queue Operations
  // -------------------------------------------------------------------------
  const handleGetDlq = async (request: any) => {
    const query = (request.query as any) || {};
    const data = await retryAndDlqService.getDlqJobs(
      {
        tenantId: query.tenantId,
        status: query.status,
        jobType: query.jobType,
        limit: query.limit ? parseInt(query.limit, 10) : undefined
      },
      request.session
    );
    return { success: true, data };
  };

  const handleReplayDlq = async (request: any) => {
    const { id } = request.params as { id: string };
    const data = await retryAndDlqService.replayDlqJob(id, request.session);
    return { success: true, data };
  };

  const handleDiscardDlq = async (request: any) => {
    const { id } = request.params as { id: string };
    const parsed = DiscardDlqSchema.safeParse(request.body || {});
    if (!parsed.success) {
      throw new AppError({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Invalid DLQ discard payload.',
        statusCode: 400,
        details: parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }))
      });
    }
    const data = await retryAndDlqService.discardDlqJob(id, parsed.data.reason || 'HQ administrative discard', request.session);
    return { success: true, data };
  };

  const handleDlqMetrics = async (request: any) => {
    const data = await retryAndDlqService.getDlqMetrics(request.session);
    return { success: true, data };
  };

  fastify.get('/api/v1/hq/reliability/dlq', { preHandler: [authenticate, requireHqAdmin] }, handleGetDlq);
  fastify.post('/api/v1/hq/reliability/dlq/:id/replay', { preHandler: [authenticate, requireHqAdmin] }, handleReplayDlq);
  fastify.post('/api/v1/hq/reliability/dlq/:id/discard', { preHandler: [authenticate, requireHqAdmin] }, handleDiscardDlq);
  fastify.get('/api/v1/hq/reliability/dlq/metrics', { preHandler: [authenticate, requireHqAdmin] }, handleDlqMetrics);

  fastify.get('/api/v1/company/reliability/dlq', { preHandler: [authenticate, requireHqAdmin] }, handleGetDlq);
  fastify.post('/api/v1/company/reliability/dlq/:id/replay', { preHandler: [authenticate, requireHqAdmin] }, handleReplayDlq);
  fastify.post('/api/v1/company/reliability/dlq/:id/discard', { preHandler: [authenticate, requireHqAdmin] }, handleDiscardDlq);
  fastify.get('/api/v1/company/reliability/dlq/metrics', { preHandler: [authenticate, requireHqAdmin] }, handleDlqMetrics);

  // -------------------------------------------------------------------------
  // 4. Disaster Recovery & Backup Verification
  // -------------------------------------------------------------------------
  const handleCreateBackup = async (request: any) => {
    const parsed = CreateBackupSchema.safeParse(request.body || {});
    if (!parsed.success) {
      throw new AppError({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Invalid backup request payload.',
        statusCode: 400,
        details: parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }))
      });
    }
    const data = await disasterRecoveryService.createBackup(parsed.data, request.session);
    return { success: true, data };
  };

  const handleRestoreDrill = async (request: any) => {
    const parsed = RestoreDrillSchema.safeParse(request.body || {});
    if (!parsed.success) {
      throw new AppError({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'backupId is required to execute restore drill.',
        statusCode: 400,
        details: parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }))
      });
    }
    const data = await disasterRecoveryService.executeRestoreDrill(parsed.data.backupId, request.session);
    return { success: true, data };
  };

  const handleDrReadiness = async (request: any) => {
    const data = await disasterRecoveryService.getDrReadiness(request.session);
    return { success: true, data };
  };

  fastify.post('/api/v1/hq/reliability/disaster-recovery/backups', { preHandler: [authenticate, requireHqAdmin] }, handleCreateBackup);
  fastify.post('/api/v1/hq/reliability/disaster-recovery/restore-drill', { preHandler: [authenticate, requireHqAdmin] }, handleRestoreDrill);
  fastify.get('/api/v1/hq/reliability/disaster-recovery/readiness', { preHandler: [authenticate, requireHqAdmin] }, handleDrReadiness);

  fastify.post('/api/v1/company/reliability/disaster-recovery/backups', { preHandler: [authenticate, requireHqAdmin] }, handleCreateBackup);
  fastify.post('/api/v1/company/reliability/disaster-recovery/restore-drill', { preHandler: [authenticate, requireHqAdmin] }, handleRestoreDrill);
  fastify.get('/api/v1/company/reliability/disaster-recovery/readiness', { preHandler: [authenticate, requireHqAdmin] }, handleDrReadiness);
};
