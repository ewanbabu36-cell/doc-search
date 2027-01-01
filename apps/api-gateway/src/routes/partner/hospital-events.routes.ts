import crypto from 'node:crypto';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { createLogger, AppError, ErrorCode } from '@docsearch/shared-core';
import { authenticate, requireRoles } from '../../plugins/auth-guard.js';
import { parseSafeBody } from '../../plugins/request-validation.js';
import { horizontalSocketGateway } from '../../services/realtime/HorizontalSocketGateway.js';
import { env } from '../../config/env.js';

const logger = createLogger('hospital-events-hub');

export interface HospitalEventPayload {
  id?: string | undefined;
  type: string;
  timestamp?: string | undefined;
  sourceModule: string;
  data: any;
  summaryText?: string | undefined;
  tenantId?: string | undefined;
  senderId?: string | undefined;
}

interface SseClient {
  id: string;
  tenantId: string;
  reply: FastifyReply;
  connectedAt: Date;
}

// Per-node SSE socket handles (socket streams cannot serialize to DB; cross-replica fanout runs via Redis Pub/Sub).
const activeClients = new Map<string, SseClient>();
const subscribedTenants = new Map<string, () => void>();

function deliverToLocalClients(event: HospitalEventPayload): number {
  const payloadStr = JSON.stringify({
    ...event,
    id: event.id || `evt-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
    timestamp: event.timestamp || new Date().toISOString()
  });

  const formattedSse = `event: ${event.type}\ndata: ${payloadStr}\n\n`;
  const genericSse = `event: hospital-event\ndata: ${payloadStr}\n\n`;

  let sentCount = 0;
  for (const [clientId, client] of activeClients.entries()) {
    try {
      if (event.tenantId && client.tenantId !== event.tenantId) {
        continue;
      }
      if (event.senderId && event.senderId === clientId) {
        continue;
      }
      client.reply.raw.write(formattedSse);
      client.reply.raw.write(genericSse);
      sentCount++;
    } catch {
      logger.warn(`Failed to write SSE event to client ${clientId}, pruning`);
      activeClients.delete(clientId);
    }
  }
  return sentCount;
}

function ensureTenantSubscription(tenantId: string): void {
  if (subscribedTenants.has(tenantId)) return;
  const unsubscribe = horizontalSocketGateway.subscribe<HospitalEventPayload>(tenantId, 'HOSPITAL_SSE_EVENT', (clusterEvent) => {
    if (clusterEvent.payload && clusterEvent.originWorkerPid !== process.pid) {
      deliverToLocalClients(clusterEvent.payload);
    }
  });
  subscribedTenants.set(tenantId, unsubscribe);
}

function maybeReleaseTenantSubscription(tenantId: string): void {
  const stillHasClients = Array.from(activeClients.values()).some((c) => c.tenantId === tenantId);
  if (!stillHasClients) {
    const unsub = subscribedTenants.get(tenantId);
    if (unsub) {
      unsub();
      subscribedTenants.delete(tenantId);
    }
  }
}

export function broadcastHospitalEvent(event: HospitalEventPayload): number {
  const normalized: HospitalEventPayload = {
    ...event,
    id: event.id || `evt-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
    timestamp: event.timestamp || new Date().toISOString()
  };

  const localCount = deliverToLocalClients(normalized);
  if (normalized.tenantId) {
    void horizontalSocketGateway.broadcast(normalized.tenantId, 'HOSPITAL_SSE_EVENT', normalized);
  }
  return localCount;
}

export const hospitalEventsRoutes: FastifyPluginAsync = async (app) => {
  // 1. SSE Stream: Real-Time Broadcast to Clinic Workstations & Displays (Strict Origin / Tenant Isolation)
  app.get('/api/v1/partner/events/stream', { preHandler: [authenticate] }, async (request: FastifyRequest, reply: FastifyReply) => {
    const session = request.session;
    const query = (request.query as { tenantId?: string; clientId?: string }) || {};
    const clientId = query.clientId || `client-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;

    const isSuperAdmin = session?.roles?.some((r: string) => r === 'SUPER_ADMIN' || r === 'FOUNDER');
    let effectiveTenantId = session?.tenantId || '';
    if (query.tenantId && isSuperAdmin) {
      effectiveTenantId = query.tenantId;
    } else if (query.tenantId && query.tenantId !== session?.tenantId) {
      throw new AppError({
        message: 'Forbidden: Cannot subscribe to events outside your authenticated tenant scope',
        code: ErrorCode.FORBIDDEN,
        statusCode: 403
      });
    }
    if (!effectiveTenantId) {
      throw new AppError({
        message: 'Tenant context required for event stream subscription',
        code: ErrorCode.UNAUTHORIZED,
        statusCode: 401
      });
    }

    // Do NOT emit wildcard Access-Control-Allow-Origin on authenticated SSE streams.
    const origin = request.headers.origin;
    const allowedOrigins = env.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean);
    const headers: Record<string, string> = {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    };
    if (origin && allowedOrigins.includes(origin)) {
      headers['Access-Control-Allow-Origin'] = origin;
      headers['Access-Control-Allow-Credentials'] = 'true';
      headers['Vary'] = 'Origin';
    }

    reply.raw.writeHead(200, headers);
    if (reply.raw.flushHeaders) {
      reply.raw.flushHeaders();
    }

    const client: SseClient = {
      id: clientId,
      tenantId: effectiveTenantId,
      reply,
      connectedAt: new Date()
    };

    activeClients.set(clientId, client);
    ensureTenantSubscription(effectiveTenantId);

    const handshake = JSON.stringify({
      status: 'CONNECTED',
      clientId,
      tenantId: effectiveTenantId,
      timestamp: new Date().toISOString()
    });
    reply.raw.write(`event: connected\ndata: ${handshake}\n\n`);

    const pingInterval = setInterval(() => {
      try {
        reply.raw.write(`: keepalive ${Date.now()}\n\n`);
      } catch {
        clearInterval(pingInterval);
        activeClients.delete(clientId);
        maybeReleaseTenantSubscription(effectiveTenantId);
      }
    }, 15000);

    request.raw.on('close', () => {
      clearInterval(pingInterval);
      activeClients.delete(clientId);
      maybeReleaseTenantSubscription(effectiveTenantId);
    });

    return new Promise(() => {});
  });

  const publishHandler = async (request: FastifyRequest, reply: FastifyReply) => {
    const session = request.session;
    const body = (parseSafeBody<any>(request.body) as HospitalEventPayload) || {};
    if (!body.type || !body.sourceModule) {
      return reply.status(400).send({
        error: { code: 'INVALID_EVENT', message: 'Event type and sourceModule are required' }
      });
    }

    const isSuperAdmin = session?.roles?.some((r: string) => r === 'SUPER_ADMIN' || r === 'FOUNDER');
    let targetTenantId = session?.tenantId;
    if (body.tenantId && isSuperAdmin) {
      targetTenantId = body.tenantId;
    } else if (body.tenantId && body.tenantId !== session?.tenantId) {
      throw new AppError({
        message: 'Forbidden: Cannot publish events for another tenant',
        code: ErrorCode.FORBIDDEN,
        statusCode: 403
      });
    }

    const eventId = body.id || `evt-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    const eventPayload: HospitalEventPayload = {
      id: eventId,
      type: body.type,
      timestamp: body.timestamp || new Date().toISOString(),
      sourceModule: body.sourceModule,
      data: body.data || {},
      summaryText: body.summaryText || `${body.type} from ${body.sourceModule}`,
      tenantId: targetTenantId,
      senderId: body.senderId || session?.userId
    };

    const broadcastCount = broadcastHospitalEvent(eventPayload);

    return reply.status(200).send({
      success: true,
      eventId,
      broadcastCount,
      timestamp: eventPayload.timestamp
    });
  };

  const publishGuard = {
    preHandler: [
      authenticate,
      requireRoles(
        'SUPER_ADMIN',
        'COMPANY_ADMIN',
        'HOSPITAL_ADMIN',
        'CLINIC_ADMIN',
        'BRANCH_MANAGER',
        'CHIEF_MEDICAL_OFFICER',
        'DOCTOR',
        'NURSE',
        'LAB_TECHNICIAN',
        'PHARMACIST',
        'RECEPTIONIST'
      )
    ]
  };

  app.post('/api/v1/partner/events/publish', publishGuard, publishHandler);
  app.post('/api/v1/partner/events', publishGuard, publishHandler);

  app.get('/api/v1/partner/events/status', { preHandler: [authenticate] }, async (request) => {
    const session = request.session;
    const isSuperAdmin = session?.roles?.some((r: string) => r === 'SUPER_ADMIN' || r === 'FOUNDER');
    const filteredClients = Array.from(activeClients.values())
      .filter((c) => isSuperAdmin || c.tenantId === session?.tenantId)
      .map((c) => ({
        id: c.id,
        tenantId: c.tenantId,
        connectedAt: c.connectedAt.toISOString()
      }));

    return {
      status: 'OK',
      activeSubscribers: filteredClients.length,
      clients: filteredClients,
      timestamp: new Date().toISOString()
    };
  });
};
