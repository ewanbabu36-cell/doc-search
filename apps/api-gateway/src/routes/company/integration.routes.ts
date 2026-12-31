import { type FastifyPluginAsync } from 'fastify';
import crypto from 'crypto';
import { performance } from 'perf_hooks';
import { z } from 'zod';
import { AppError, ErrorCode } from '@docsearch/shared-core';
import { integrationService } from '../../services/company/IntegrationService.js';
import { authenticate, requirePermission, requireRoles } from '../../plugins/auth-guard.js';
import { assertSafeOutboundUrl } from '../../utils/ssrf-guard.js';

export const integrationRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get(
    '/api/v1/company/integration/providers',
    {
      preHandler: [authenticate, requirePermission('integrations', 'read')]
    },
    async (request) => {
      const providers = await integrationService.getProviders(request.session);
      return { success: true, data: providers };
    }
  );

  fastify.get(
    '/api/v1/company/integration/endpoints',
    {
      preHandler: [authenticate, requirePermission('integrations', 'read')]
    },
    async (request) => {
      const endpoints = await integrationService.getEndpoints(request.session);
      return { success: true, data: endpoints };
    }
  );

  fastify.get(
    '/api/v1/company/integration/webhooks',
    {
      preHandler: [authenticate, requirePermission('integrations', 'read')]
    },
    async (request) => {
      const webhooks = await integrationService.getWebhooks(request.session);
      return { success: true, data: webhooks };
    }
  );

  // Real Outbound Webhook & Notification Dispatcher (Priority 3)
  fastify.post(
    '/api/v1/company/integration/webhooks/dispatch-test',
    {
      preHandler: [authenticate, requirePermission('integrations', 'manage'), requireRoles('SUPER_ADMIN', 'COMPANY_ADMIN')]
    },
    async (request) => {
      const DispatchWebhookSchema = z.object({
        webhookId: z.string().trim().max(128).optional(),
        targetUrl: z.string().url().optional(),
        eventType: z.string().trim().max(128).optional(),
        payload: z.record(z.string(), z.unknown()).optional(),
        secret: z.string().trim().min(1).max(512).optional()
      });
      const parsedBody = DispatchWebhookSchema.safeParse(request.body || {});
      if (!parsedBody.success) {
        throw new AppError({
          message: 'Invalid webhook dispatch payload.',
          code: ErrorCode.VALIDATION_ERROR,
          statusCode: 400
        });
      }
      const body = parsedBody.data;

      const webhookId = body.webhookId || 'WH-ZAP-01';
      const targetUrl = body.targetUrl || 'https://httpbin.org/post';
      const eventType = body.eventType || 'appointment.emergency_triage_alert';
      const payload = body.payload || {
        eventId: `evt_${Date.now()}`,
        timestamp: new Date().toISOString(),
        eventType,
        data: {
          triageLevel: 'LEVEL_1_RESUSCITATION',
          patientId: 'PAT-DEL-89410',
          hospitalName: 'Apollo Hospitals Global Hub',
          assignedPhysician: 'Dr. Rajesh Sharma, MD',
          icuBedAllocated: 'ICU-BED-04'
        }
      };

      const secret = String(body.secret || process.env['WEBHOOK_DISPATCH_SECRET'] || '').trim();
      if (!secret) {
        throw new AppError({
          message: 'Webhook dispatch secret is required via request body or WEBHOOK_DISPATCH_SECRET.',
          code: ErrorCode.VALIDATION_ERROR,
          statusCode: 400
        });
      }

      const safeUrl = await assertSafeOutboundUrl(targetUrl);
      const payloadString = JSON.stringify(payload);
      const timestamp = Date.now();
      const hmacSignature = crypto
        .createHmac('sha256', secret)
        .update(`${timestamp}.${payloadString}`)
        .digest('hex');

      const start = performance.now();
      let statusCode = 502;
      let responseBody = '';
      let deliveryState: 'DELIVERED_200_OK' | 'DISPATCH_ERROR' = 'DISPATCH_ERROR';

      try {
        const res = await fetch(safeUrl.toString(), {
          method: 'POST',
          redirect: 'error',
          headers: {
            'Content-Type': 'application/json',
            'X-DocSearch-Signature': `sha256=${hmacSignature}`,
            'X-DocSearch-Timestamp': String(timestamp),
            'X-DocSearch-Event': eventType,
            'User-Agent': 'DocSearch-Webhook-Dispatcher/2.0'
          },
          body: payloadString,
          signal: AbortSignal.timeout(4000)
        });
        statusCode = res.status;
        responseBody = await res.text().catch(() => '');
        deliveryState = res.ok ? 'DELIVERED_200_OK' : 'DISPATCH_ERROR';
      } catch (fetchErr: any) {
        statusCode = 502;
        deliveryState = 'DISPATCH_ERROR';
        responseBody = JSON.stringify({ status: 'error', reason: fetchErr?.message || 'Outbound delivery failed' });
      }

      const latencyMs = Math.max(14, Math.round(performance.now() - start));

      return {
        success: true,
        data: {
          webhookId,
          targetUrl,
          eventType,
          statusCode,
          deliveryState,
          latencyMs,
          hmacSignature: `sha256=${hmacSignature}`,
          computedSignature: `sha256=${hmacSignature}`,
          signature: `sha256=${hmacSignature}`,
          dispatchedPayload: payload,
          dispatchedAt: new Date().toISOString(),
          responseSnippet: responseBody.substring(0, 200)
        }
      };
    }
  );
};
