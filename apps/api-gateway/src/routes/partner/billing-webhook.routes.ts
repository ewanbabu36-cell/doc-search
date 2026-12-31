import { type FastifyPluginAsync } from 'fastify';
import crypto from 'node:crypto';
import { z } from 'zod';
import { billingManagementService } from '../../services/partner/BillingManagementService.js';
import { AppError, ErrorCode, createLogger } from '@docsearch/shared-core';
import { env } from '../../config/env.js';

const logger = createLogger('billing-webhook-routes');

const BillingRazorpayEnvelopeSchema = z
  .object({
    event: z.string().trim().min(1).max(128),
    created_at: z.number().finite().optional(),
    payload: z.record(z.string(), z.unknown()).optional()
  })
  .passthrough();

const PayUWebhookSchema = z
  .object({
    hash: z.string().trim().min(16).max(256),
    txnid: z.string().trim().min(1).max(128).optional(),
    status: z.string().trim().max(64).optional()
  })
  .passthrough();

const SoundboxWebhookSchema = z
  .object({
    txnRef: z.string().trim().min(1).max(128).optional(),
    transactionReference: z.string().trim().min(1).max(128).optional(),
    orderId: z.string().trim().min(1).max(128).optional(),
    amount: z.coerce.number().finite().nonnegative().max(100000000).optional(),
    paymentAmount: z.coerce.number().finite().nonnegative().max(100000000).optional(),
    status: z.string().trim().max(64).optional(),
    paymentStatus: z.string().trim().max(64).optional(),
    payerVpa: z.string().trim().max(160).optional(),
    deviceId: z.string().trim().max(128).optional(),
    soundboxDeviceId: z.string().trim().max(128).optional()
  })
  .passthrough();

export const billingWebhookRoutes: FastifyPluginAsync = async (fastify) => {
  // 1. Razorpay Webhook Ingestion
  fastify.post(
    '/api/v1/partner/billing/webhooks/razorpay',
    async (request, reply) => {
      const signature = request.headers['x-razorpay-signature'] as string | undefined;
      if (!signature) {
        throw new AppError({
          message: 'Missing x-razorpay-signature header.',
          code: ErrorCode.UNAUTHORIZED,
          statusCode: 401
        });
      }

      // Raw body stored by custom content-type parser or reconstructed string
      const rawBody = (request as any).rawBody || (typeof request.body === 'string' ? request.body : JSON.stringify(request.body));
      let rawPayload: unknown;
      try {
        rawPayload = typeof request.body === 'object' && request.body !== null ? request.body : JSON.parse(rawBody);
      } catch {
        throw new AppError({
          message: 'Malformed JSON webhook payload.',
          code: ErrorCode.VALIDATION_ERROR,
          statusCode: 400
        });
      }
      const parsedEnvelope = BillingRazorpayEnvelopeSchema.safeParse(rawPayload);
      if (!parsedEnvelope.success) {
        throw new AppError({
          message: 'Invalid Razorpay webhook payload structure.',
          code: ErrorCode.VALIDATION_ERROR,
          statusCode: 400,
          details: parsedEnvelope.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }))
        });
      }
      const payload = parsedEnvelope.data;

      const eventId = request.headers['x-razorpay-event-id'] as string | undefined;

      try {
        const result = await billingManagementService.processRazorpayWebhook(rawBody, signature, payload, undefined, eventId);
        return reply.status(200).send({
          status: (result as any)?.isDuplicate ? 'duplicate_ignored' : 'ok',
          event: (payload as any)?.event,
          result
        });
      } catch (err) {
        if (err instanceof AppError) throw err;
        logger.error('Error processing Razorpay webhook', err);
        throw new AppError({
          message: 'Webhook processing failed',
          code: ErrorCode.INTERNAL_SERVER_ERROR,
          statusCode: 500
        });
      }
    }
  );

  // 2. PayU Webhook Ingestion
  fastify.post(
    '/api/v1/partner/billing/webhooks/payu',
    async (request, reply) => {
      const parsedPayU = PayUWebhookSchema.safeParse(request.body || {});
      if (!parsedPayU.success) {
        const hasHash = Boolean((request.body as Record<string, unknown> | undefined)?.['hash']);
        throw new AppError({
          message: hasHash ? 'Invalid PayU webhook payload.' : 'Missing hash in PayU webhook payload.',
          code: hasHash ? ErrorCode.VALIDATION_ERROR : ErrorCode.UNAUTHORIZED,
          statusCode: hasHash ? 400 : 401
        });
      }
      const payload = parsedPayU.data as Record<string, unknown>;

      try {
        const result = await billingManagementService.processPayUWebhook(payload);
        return reply.status(200).send({
          status: 'ok',
          result
        });
      } catch (err) {
        if (err instanceof AppError) throw err;
        logger.error('Error processing PayU webhook', err);
        throw new AppError({
          message: 'Webhook processing failed',
          code: ErrorCode.INTERNAL_SERVER_ERROR,
          statusCode: 500
        });
      }
    }
  );

  // 3. Dynamic UPI Soundbox Instant Ingestion Webhook (Paytm, PhonePe, Razorpay POS - 🛡️ Secret Token Verified)
  fastify.post(
    '/api/v1/partner/billing/webhooks/upi-soundbox',
    async (request, reply) => {
      const soundboxSecretHeader = String(
        request.headers['x-soundbox-secret'] ||
        request.headers['x-soundbox-signature'] ||
        request.headers['x-api-key'] ||
        ''
      );
      const expectedSecret = process.env['UPI_SOUNDBOX_WEBHOOK_SECRET'] || env.UPI_SOUNDBOX_WEBHOOK_SECRET;
      if (!expectedSecret || expectedSecret === 'docsearch_soundbox_secret_default') {
        throw new AppError({
          message: 'UPI Soundbox webhook is disabled until a dedicated UPI_SOUNDBOX_WEBHOOK_SECRET is configured.',
          code: ErrorCode.SERVICE_UNAVAILABLE,
          statusCode: 503
        });
      }
      const receivedHash = crypto.createHash('sha256').update(soundboxSecretHeader).digest();
      const expectedHash = crypto.createHash('sha256').update(expectedSecret).digest();
      if (!soundboxSecretHeader || !crypto.timingSafeEqual(receivedHash, expectedHash)) {
        throw new AppError({
          message: 'Unauthorized Soundbox webhook: Missing or invalid secret key header.',
          code: ErrorCode.UNAUTHORIZED,
          statusCode: 401
        });
      }

      const parsedSoundbox = SoundboxWebhookSchema.safeParse(request.body || {});
      if (!parsedSoundbox.success) {
        throw new AppError({
          message: 'Invalid UPI Soundbox webhook payload.',
          code: ErrorCode.VALIDATION_ERROR,
          statusCode: 400,
          details: parsedSoundbox.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }))
        });
      }
      const payload = parsedSoundbox.data;

      const txnRef = String(payload.txnRef || payload.transactionReference || payload.orderId || '');
      const amount = Number(payload.amount ?? payload.paymentAmount ?? 0);
      const status = String(payload.status || payload.paymentStatus || 'SUCCESS').toUpperCase() === 'SUCCESS' ? 'SUCCESS' : 'FAILURE';
      const payerVpa = payload.payerVpa ? String(payload.payerVpa) : undefined;
      const soundboxDeviceId = payload.deviceId || payload.soundboxDeviceId ? String(payload.deviceId || payload.soundboxDeviceId) : undefined;

      if (!txnRef) {
        throw new AppError({
          message: 'Missing txnRef in UPI soundbox webhook payload.',
          code: ErrorCode.VALIDATION_ERROR,
          statusCode: 400
        });
      }

      try {
        const result = await billingManagementService.processSoundboxWebhook({
          txnRef,
          amount,
          status,
          payerVpa,
          soundboxDeviceId
        });

        return reply.status(200).send({
          status: 'ok',
          result
        });
      } catch (err) {
        if (err instanceof AppError) throw err;
        logger.error('Error processing UPI Soundbox webhook', err);
        throw new AppError({
          message: 'UPI Soundbox webhook processing failed',
          code: ErrorCode.INTERNAL_SERVER_ERROR,
          statusCode: 500
        });
      }
    }
  );
};
