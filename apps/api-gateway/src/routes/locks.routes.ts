import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { redisDistributedLockManager } from '@docsearch/auth';
import { authenticate, requireRoles } from '../plugins/auth-guard.js';

const AcquireLockSchema = z.object({
  resource: z.string().trim().min(1).max(256),
  ttlSeconds: z.coerce.number().int().min(1).max(600).optional(),
  lockOwner: z.string().trim().min(1).max(128).optional()
});

const ReleaseLockSchema = z.object({
  resource: z.string().trim().min(1).max(256),
  lockOwner: z.string().trim().min(1).max(128)
});

const BedLockSchema = z.object({
  tenantId: z.string().trim().max(128).optional(),
  wardId: z.string().trim().min(1).max(128),
  bedId: z.string().trim().min(1).max(128),
  ttlSeconds: z.coerce.number().int().min(1).max(600).optional()
});

const QueueLockSchema = z.object({
  tenantId: z.string().trim().max(128).optional(),
  department: z.string().trim().min(1).max(128),
  dateIso: z.string().trim().max(64).optional(),
  ttlSeconds: z.coerce.number().int().min(1).max(600).optional()
});

const OtLockSchema = z.object({
  tenantId: z.string().trim().max(128).optional(),
  otRoomId: z.string().trim().min(1).max(128),
  scheduledDate: z.string().trim().max(32).optional(),
  startTime: z.string().trim().max(16).optional(),
  ttlSeconds: z.coerce.number().int().min(1).max(600).optional()
});

const LOCK_AUTHORIZED_ROLES = [
  'DOCTOR',
  'NURSE',
  'RECEPTIONIST',
  'HOSPITAL_ADMIN',
  'SUPER_ADMIN',
  'COMPANY_ADMIN',
  'CLINIC_ADMIN',
  'BRANCH_MANAGER',
  'CHIEF_MEDICAL_OFFICER',
  'BILLING_CLERK'
] as const;

export const distributedLockRoutes: FastifyPluginAsync = async (app) => {
  // 🛡️ Require authentication for all distributed lock endpoints to prevent DoS lock-exhaustion attacks
  app.addHook('preHandler', authenticate);

  // 1. Generic Distributed Lock Acquisition
  app.post(
    '/api/v1/locks/acquire',
    { preHandler: [requireRoles(...LOCK_AUTHORIZED_ROLES)] },
    async (req, reply) => {
      const parsed = AcquireLockSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return reply.code(400).send({ success: false, error: 'Resource identifier is required', details: parsed.error.issues });
      }
      const body = parsed.data;

      const result = await redisDistributedLockManager.acquireLock(
        body.resource,
        body.ttlSeconds || 30,
        body.lockOwner
      );

      if (!result.acquired) {
        return reply.code(409).send({
          success: false,
          message: `Resource "${body.resource}" is currently held by another transaction or workstation`,
          lock: result
        });
      }

      return reply.code(200).send({
        success: true,
        lock: result
      });
    }
  );

  // 2. Generic Distributed Lock Release
  app.post(
    '/api/v1/locks/release',
    { preHandler: [requireRoles(...LOCK_AUTHORIZED_ROLES)] },
    async (req, reply) => {
      const parsed = ReleaseLockSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return reply.code(400).send({ success: false, error: 'Resource and lockOwner are required', details: parsed.error.issues });
      }
      const body = parsed.data;

      const released = await redisDistributedLockManager.releaseLock(body.resource, body.lockOwner);
      return reply.code(200).send({
        success: released,
        resource: body.resource
      });
    }
  );

  // 3. Bed Reservation Mutex Lock
  app.post(
    '/api/v1/locks/bed',
    { preHandler: [requireRoles(...LOCK_AUTHORIZED_ROLES)] },
    async (req, reply) => {
      const parsed = BedLockSchema.safeParse(req.body || {});
      const tenantId = (req as any).session?.tenantId || (parsed.success ? parsed.data.tenantId : undefined);
      if (!tenantId || !parsed.success) {
        return reply.code(400).send({ success: false, error: 'tenantId, wardId, and bedId are required' });
      }
      const body = parsed.data;

      const lock = await redisDistributedLockManager.acquireBedLock(
        tenantId,
        body.wardId,
        body.bedId,
        body.ttlSeconds || 45
      );

      if (!lock.acquired) {
        return reply.code(409).send({
          success: false,
          message: 'This bed is currently undergoing allocation or transfer by another staff member.',
          lock
        });
      }

      return reply.code(200).send({ success: true, lock });
    }
  );

  // 4. OPD Token Queue Mutex Lock
  app.post(
    '/api/v1/locks/queue',
    { preHandler: [requireRoles(...LOCK_AUTHORIZED_ROLES)] },
    async (req, reply) => {
      const parsed = QueueLockSchema.safeParse(req.body || {});
      const tenantId = (req as any).session?.tenantId || (parsed.success ? parsed.data.tenantId : undefined);
      if (!tenantId || !parsed.success) {
        return reply.code(400).send({ success: false, error: 'tenantId and department are required' });
      }
      const body = parsed.data;

      const dateStr = body.dateIso || new Date().toISOString();
      const lock = await redisDistributedLockManager.acquireQueueLock(
        tenantId,
        body.department,
        dateStr,
        body.ttlSeconds || 15
      );

      if (!lock.acquired) {
        return reply.code(409).send({
          success: false,
          message: 'OPD Queue sequence allocation busy. Retrying in 50ms...',
          lock
        });
      }

      return reply.code(200).send({ success: true, lock });
    }
  );

  // 5. Operating Theatre Room Schedule Mutex Lock
  app.post(
    '/api/v1/locks/ot',
    { preHandler: [requireRoles(...LOCK_AUTHORIZED_ROLES)] },
    async (req, reply) => {
      const parsed = OtLockSchema.safeParse(req.body || {});
      const tenantId = (req as any).session?.tenantId || (parsed.success ? parsed.data.tenantId : undefined);
      if (!tenantId || !parsed.success) {
        return reply.code(400).send({ success: false, error: 'tenantId and otRoomId are required' });
      }
      const body = parsed.data;

      const dateStr = body.scheduledDate || new Date().toISOString().slice(0, 10);
      const timeStr = body.startTime || '08:00';
      const lock = await redisDistributedLockManager.acquireOtSlotLock(
        tenantId,
        body.otRoomId,
        dateStr,
        timeStr,
        body.ttlSeconds || 60
      );

      if (!lock.acquired) {
        return reply.code(409).send({
          success: false,
          message: 'OT Suite is currently being scheduled by another surgical team.',
          lock
        });
      }

      return reply.code(200).send({ success: true, lock });
    }
  );

  // 6. Lock Telemetry Status
  app.get('/api/v1/locks/status', async (_req, reply) => {
    return reply.code(200).send({
      service: 'DocSearch High-Availability Distributed Lock & Concurrency Engine',
      status: 'ONLINE',
      supportedBackends: ['REDIS_CLUSTER', 'LOCAL_HYBRID_LOCK'],
      features: [
        'FENCING_TOKENS',
        'ATOMIC_LUA_RELEASE',
        'KEEP_ALIVE_HEARTBEAT',
        'AUTOMATIC_POSTGRES_FAILOVER'
      ],
      timestamp: new Date().toISOString()
    });
  });
};
