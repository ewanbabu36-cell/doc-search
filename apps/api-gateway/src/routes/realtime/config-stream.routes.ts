import crypto from 'node:crypto';
import { type FastifyPluginAsync } from 'fastify';
import { horizontalSocketGateway } from '../../services/realtime/HorizontalSocketGateway.js';
import { createLogger, AppError, ErrorCode } from '@docsearch/shared-core';
import { authenticate } from '../../plugins/auth-guard.js';
import { env } from '../../config/env.js';

const logger = createLogger('config-stream-routes');

function isAllowedCorsOrigin(origin: string | undefined): origin is string {
  if (!origin) return false;
  const allowlist = env.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean);
  return allowlist.includes(origin);
}

export const configStreamRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/api/v1/realtime/config-stream', { preHandler: [authenticate] }, async (request, reply) => {
    const session = request.session;
    const query = (request.query || {}) as { tenantId?: string; clientId?: string };
    const isSuperAdmin = session?.roles?.some((r: string) => r === 'SUPER_ADMIN' || r === 'FOUNDER');

    let tenantId = session?.tenantId || '*';
    if (query.tenantId && isSuperAdmin) {
      tenantId = query.tenantId;
    } else if (query.tenantId && query.tenantId !== session?.tenantId) {
      throw new AppError({
        message: 'Forbidden: Cannot subscribe to config-stream of other tenants',
        code: ErrorCode.FORBIDDEN,
        statusCode: 403
      });
    }

    const clientId = query.clientId || `client-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

    // Set SSE headers with strict CORS allowlist (never emit wildcard * on authenticated stream)
    const origin = request.headers.origin;
    const sseHeaders: Record<string, string> = {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no'
    };
    if (isAllowedCorsOrigin(origin)) {
      sseHeaders['Access-Control-Allow-Origin'] = origin;
      sseHeaders['Access-Control-Allow-Credentials'] = 'true';
      sseHeaders['Vary'] = 'Origin';
    }
    reply.raw.writeHead(200, sseHeaders);

    if (reply.raw.flushHeaders) {
      reply.raw.flushHeaders();
    }

    logger.info(`[CONFIG_STREAM] Client ${clientId} subscribed to config-stream (tenant: ${tenantId})`);

    // Send initial handshake
    reply.raw.write(
      `event: connected\ndata: ${JSON.stringify({
        status: 'CONNECTED',
        clientId,
        tenantId,
        timestamp: new Date().toISOString()
      })}\n\n`
    );

    // Keepalive ping every 15s
    const pingInterval = setInterval(() => {
      try {
        reply.raw.write(`: keepalive ${Date.now()}\n\n`);
      } catch {
        clearInterval(pingInterval);
      }
    }, 15000);

    // Subscribe to horizontal pubsub for PARTNER_CONFIG_MUTATED
    const unsubscribe = horizontalSocketGateway.subscribe(
      tenantId,
      'PARTNER_CONFIG_MUTATED',
      (event) => {
        try {
          reply.raw.write(
            `event: config_mutation\ndata: ${JSON.stringify(event.payload)}\n\n`
          );
        } catch (err: any) {
          logger.warn(`[CONFIG_STREAM] Failed to write SSE message to ${clientId}: ${err?.message}`);
        }
      }
    );

    request.raw.on('close', () => {
      clearInterval(pingInterval);
      unsubscribe();
      logger.info(`[CONFIG_STREAM] Client ${clientId} disconnected from config-stream`);
    });
  });
};
