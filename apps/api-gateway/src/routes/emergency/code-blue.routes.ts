import crypto from 'node:crypto';
import { type FastifyPluginAsync, type FastifyRequest, type FastifyReply } from 'fastify';
import { z } from 'zod';
import { createLogger } from '@docsearch/shared-core';
import { getDatabase, platformSettings, eq } from '@docsearch/database';
import { authenticate, requireRoles, requireTenantId } from '../../plugins/auth-guard.js';
import { horizontalSocketGateway } from '../../services/realtime/HorizontalSocketGateway.js';

const logger = createLogger('emergency-code-blue');
const EMERGENCY_KEY_PREFIX = 'emergency_code_blue_active:v2:';

export interface EmergencyEvent {
  id: string;
  tenantId: string;
  codeType: 'CODE_BLUE' | 'CODE_RED' | 'CODE_PINK' | 'CODE_VIOLET' | 'TRAUMA_ALERT';
  location: string;
  wardOrDepartment: string;
  bedNumber?: string | undefined;
  initiatedBy: string;
  initiatedByName?: string | undefined;
  initiatedAt: string;
  status: 'ACTIVE' | 'RESPONDING' | 'RESOLVED';
  resolvedAt?: string | undefined;
  resolvedBy?: string | undefined;
  resolutionNotes?: string | undefined;
  resuscitationTeamDispatched: boolean;
}

interface SseClient {
  tenantId: string;
  write: (event: EmergencyEvent) => void;
}

// Per-node SSE socket handles only; authoritative alert state lives in PostgreSQL + Redis Pub/Sub.
const sseSubscribers = new Set<SseClient>();
const subscribedTenants = new Map<string, () => void>();

async function loadTenantEmergencies(tenantId: string): Promise<EmergencyEvent[]> {
  const db = getDatabase();
  const [row] = await db
    .select()
    .from(platformSettings)
    .where(eq(platformSettings.key, `${EMERGENCY_KEY_PREFIX}${tenantId}`))
    .limit(1);
  if (!row || !Array.isArray(row.value)) return [];
  return row.value as EmergencyEvent[];
}

async function saveTenantEmergencies(tenantId: string, events: EmergencyEvent[]): Promise<void> {
  const db = getDatabase();
  const key = `${EMERGENCY_KEY_PREFIX}${tenantId}`;
  await db
    .insert(platformSettings)
    .values({
      key,
      value: events.slice(0, 200),
      updatedBy: 'code-blue-service',
      updatedAt: new Date()
    })
    .onConflictDoUpdate({
      target: platformSettings.key,
      set: {
        value: events.slice(0, 200),
        updatedBy: 'code-blue-service',
        updatedAt: new Date()
      }
    });
}

function fanoutLocal(event: EmergencyEvent): void {
  for (const sub of sseSubscribers) {
    if (sub.tenantId === event.tenantId) {
      try {
        sub.write(event);
      } catch (err) {
        logger.error('Failed to dispatch emergency event to subscriber:', { error: String(err) });
      }
    }
  }
}

function ensureTenantBus(tenantId: string): void {
  if (subscribedTenants.has(tenantId)) return;
  const unsub = horizontalSocketGateway.subscribe<EmergencyEvent>(tenantId, 'CODE_BLUE_EVENT', (clusterEvent) => {
    if (clusterEvent.originWorkerPid !== process.pid && clusterEvent.payload) {
      fanoutLocal(clusterEvent.payload);
    }
  });
  subscribedTenants.set(tenantId, unsub);
}

export const codeBlueRoutes: FastifyPluginAsync = async (fastify) => {
  const TriggerSchema = z.object({
    codeType: z.enum(['CODE_BLUE', 'CODE_RED', 'CODE_PINK', 'CODE_VIOLET', 'TRAUMA_ALERT']).default('CODE_BLUE'),
    location: z.string().min(1, 'Location is required'),
    wardOrDepartment: z.string().min(1, 'Ward or Department is required'),
    bedNumber: z.string().optional(),
    notes: z.string().optional()
  });

  fastify.post(
    '/api/v1/emergency/code-blue',
    { preHandler: [authenticate, requireRoles('DOCTOR', 'NURSE', 'CHIEF_MEDICAL_OFFICER', 'HOSPITAL_ADMIN', 'SUPER_ADMIN')] },
    async (request, reply) => {
      const parsed = TriggerSchema.safeParse(request.body);
      if (!parsed.success) {
        reply.status(400);
        return { success: false, error: { code: 'INVALID_EMERGENCY_PAYLOAD', details: parsed.error.format() } };
      }

      const session = request.session;
      const tenantId = requireTenantId(request);
      const callerId = session.userId;
      const callerName = session.actorEmail || session.userId;

      const emergencyId = `EMRG-${Date.now()}-${crypto.randomInt(100, 999)}`;
      const event: EmergencyEvent = {
        id: emergencyId,
        tenantId,
        codeType: parsed.data.codeType,
        location: parsed.data.location,
        wardOrDepartment: parsed.data.wardOrDepartment,
        bedNumber: parsed.data.bedNumber,
        initiatedBy: callerId,
        initiatedByName: callerName,
        initiatedAt: new Date().toISOString(),
        status: 'ACTIVE',
        resuscitationTeamDispatched: true
      };

      const existing = await loadTenantEmergencies(tenantId);
      existing.unshift(event);
      await saveTenantEmergencies(tenantId, existing);

      logger.warn(`EMERGENCY BROADCAST TRIGGERED: ${event.codeType} at ${event.location} [Tenant: ${tenantId}]`);
      fanoutLocal(event);
      await horizontalSocketGateway.broadcast(tenantId, 'CODE_BLUE_EVENT', event);

      return {
        success: true,
        data: {
          broadcastId: emergencyId,
          event,
          chimeAlert: true,
          speechAnnouncement: `Emergency Alert: ${event.codeType.replace('_', ' ')} in ${event.location}. Resuscitation team respond immediately.`
        }
      };
    }
  );

  fastify.get('/api/v1/emergency/code-blue/stream', { preHandler: [authenticate] }, async (request: FastifyRequest, reply: FastifyReply) => {
    const tenantId = requireTenantId(request);
    const active = (await loadTenantEmergencies(tenantId)).filter((e) => e.status !== 'RESOLVED');

    reply.raw.setHeader('Content-Type', 'text/event-stream');
    reply.raw.setHeader('Cache-Control', 'no-cache, no-transform');
    reply.raw.setHeader('Connection', 'keep-alive');
    reply.raw.setHeader('X-Accel-Buffering', 'no');
    reply.raw.flushHeaders();

    reply.raw.write(`data: ${JSON.stringify({ type: 'CONNECTED', activeCount: active.length, timestamp: new Date().toISOString() })}\n\n`);

    const client: SseClient = {
      tenantId,
      write: (event: EmergencyEvent) => {
        reply.raw.write(`data: ${JSON.stringify({ type: 'EMERGENCY_BROADCAST', event })}\n\n`);
      }
    };

    sseSubscribers.add(client);
    ensureTenantBus(tenantId);

    request.raw.on('close', () => {
      sseSubscribers.delete(client);
      if (!Array.from(sseSubscribers).some((s) => s.tenantId === tenantId)) {
        const unsub = subscribedTenants.get(tenantId);
        if (unsub) {
          unsub();
          subscribedTenants.delete(tenantId);
        }
      }
    });
  });

  fastify.get('/api/v1/emergency/code-blue/active', { preHandler: [authenticate] }, async (request) => {
    const tenantId = requireTenantId(request);
    const active = (await loadTenantEmergencies(tenantId)).filter((e) => e.status !== 'RESOLVED');
    return {
      success: true,
      data: {
        activeEmergencies: active,
        count: active.length
      }
    };
  });

  const ResolveSchema = z.object({
    emergencyId: z.string().min(1),
    resolutionNotes: z.string().min(3, 'Resolution notes are required')
  });

  fastify.post(
    '/api/v1/emergency/code-blue/resolve',
    { preHandler: [authenticate, requireRoles('DOCTOR', 'NURSE', 'CHIEF_MEDICAL_OFFICER', 'HOSPITAL_ADMIN', 'SUPER_ADMIN')] },
    async (request, reply) => {
      const parsed = ResolveSchema.safeParse(request.body);
      if (!parsed.success) {
        reply.status(400);
        return { success: false, error: { code: 'INVALID_RESOLVE_PAYLOAD', details: parsed.error.format() } };
      }

      const tenantId = requireTenantId(request);
      const events = await loadTenantEmergencies(tenantId);
      const target = events.find((e) => e.id === parsed.data.emergencyId);
      if (!target) {
        reply.status(404);
        return { success: false, error: { code: 'EMERGENCY_NOT_FOUND', message: 'No such emergency alert found for this facility.' } };
      }

      target.status = 'RESOLVED';
      target.resolvedAt = new Date().toISOString();
      target.resolvedBy = request.session.actorEmail || request.session.userId;
      target.resolutionNotes = parsed.data.resolutionNotes;
      await saveTenantEmergencies(tenantId, events);

      logger.info(`Emergency ${target.id} resolved by ${target.resolvedBy}`);
      fanoutLocal(target);
      await horizontalSocketGateway.broadcast(tenantId, 'CODE_BLUE_EVENT', target);

      return {
        success: true,
        data: target
      };
    }
  );
};
