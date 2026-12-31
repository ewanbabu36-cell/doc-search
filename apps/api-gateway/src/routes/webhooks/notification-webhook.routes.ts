/**
 * DocSearch Notification Delivery & DLT Webhook Routes
 * ----------------------------------------------------
 * Receives Inbound DLRs (Delivery Receipts) from:
 * - Gupshup Enterprise DLT
 * - MSG91 DLT Webhooks
 * - Twilio Message Status Callbacks
 * - Meta WhatsApp Cloud API v18 Webhooks
 */

import crypto from 'node:crypto';
import { type FastifyPluginAsync } from 'fastify';
import {
  notificationDispatchService,
  type NotificationProvider
} from '../../services/notification-dispatch.service.js';
import { createLogger } from '@docsearch/shared-core';
import { authenticate, requireRoles } from '../../plugins/auth-guard.js';

const logger = createLogger('notification-webhook-routes');
const NOTIFICATION_DISPATCH_ROLES = [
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
] as const;

export const notificationWebhookRoutes: FastifyPluginAsync = async (fastify) => {
  // 1. Inbound Delivery Status Callback for all supported providers
  fastify.post('/api/v1/webhooks/notifications/:provider', async (request: any, reply: any) => {
    const configuredSecret = process.env['NOTIFICATION_WEBHOOK_SECRET'];
    if (process.env['NODE_ENV'] === 'production' && !configuredSecret) {
      return reply.status(503).send({
        success: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Notification webhook ingestion is disabled until NOTIFICATION_WEBHOOK_SECRET is configured.'
        }
      });
    }
    if (configuredSecret) {
      const provided = String(
        request.headers['x-webhook-secret'] ||
          request.headers['x-notification-secret'] ||
          ''
      );
      const sigHeader = String(request.headers['x-webhook-signature'] || '');
      const rawBody = (request as any).rawBody || JSON.stringify(request.body || {});
      const expectedHmac = crypto.createHmac('sha256', configuredSecret).update(rawBody).digest('hex');

      const secretOk =
        provided.length > 0 &&
        crypto.timingSafeEqual(
          crypto.createHash('sha256').update(provided).digest(),
          crypto.createHash('sha256').update(configuredSecret).digest()
        );
      const hmacOk =
        sigHeader.length > 0 &&
        sigHeader.length === expectedHmac.length &&
        crypto.timingSafeEqual(Buffer.from(sigHeader), Buffer.from(expectedHmac));

      if (!secretOk && !hmacOk) {
        return reply.status(401).send({
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'Invalid notification webhook credentials' }
        });
      }
    }

    const rawProvider = (request.params?.provider || '').toUpperCase();
    let provider: NotificationProvider = 'LOCAL_MOCK_FALLBACK';

    if (rawProvider.includes('GUPSHUP')) provider = 'GUPSHUP_DLT';
    else if (rawProvider.includes('MSG91')) provider = 'MSG91_DLT';
    else if (rawProvider.includes('TWILIO')) provider = 'TWILIO';
    else if (rawProvider.includes('META')) provider = 'META_WHATSAPP';

    const payload = request.body || {};
    const status = notificationDispatchService.processDeliveryWebhook(provider, payload);
    logger.info('Received notification delivery webhook', {
      provider,
      status: status.status,
      messageId: status.messageId
    });

    return reply.status(200).send({
      success: true,
      provider,
      status: status.status,
      messageId: status.messageId,
      timestamp: status.timestamp
    });
  });

  // 2. Dispatch Trigger API Endpoint (🛡️ Authenticated + Staff Role Guarded)
  fastify.post(
    '/api/v1/notifications/dispatch',
    { preHandler: [authenticate, requireRoles(...NOTIFICATION_DISPATCH_ROLES)] },
    async (request: any, reply: any) => {
    const { recipientPhone, channel, templateId, params, preferredProvider } = request.body || {};

    if (!recipientPhone || !channel || !templateId) {
      return reply.status(400).send({
        success: false,
        error: {
          code: 'INVALID_PARAMETERS',
          message: 'Missing required parameters: recipientPhone, channel, templateId'
        }
      });
    }

    try {
      const result = await notificationDispatchService.dispatch({
        recipientPhone,
        channel,
        templateId,
        params: params || {},
        preferredProvider
      });

      return reply.status(result.success ? 200 : 500).send(result);
    } catch (err: any) {
      logger.error('Failed to dispatch notification', { error: err.message });
      return reply.status(500).send({
        success: false,
        error: {
          code: 'DISPATCH_ERROR',
          message: err.message
        }
      });
    }
  });
};
