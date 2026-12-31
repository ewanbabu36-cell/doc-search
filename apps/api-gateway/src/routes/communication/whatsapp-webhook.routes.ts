import { type FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { whatsAppCloudApiService } from '../../services/communication/WhatsAppCloudApiService.js';
import { createLogger } from '@docsearch/shared-core';
import { authenticate, requireRoles } from '../../plugins/auth-guard.js';

const logger = createLogger('whatsapp-webhook-routes');

export const whatsappWebhookRoutes: FastifyPluginAsync = async (fastify) => {
  // 1. Meta Webhook Subscription Verification (GET)
  fastify.get('/api/v1/communication/whatsapp/webhook', async (request, reply) => {
    const query = request.query as Record<string, string>;
    const mode = query['hub.mode'];
    const token = query['hub.verify_token'];
    const challenge = query['hub.challenge'] || '';

    if (!mode || !token) {
      reply.status(400);
      return { error: 'Missing hub.mode or hub.verify_token' };
    }

    if (!whatsAppCloudApiService.webhookVerifyToken) {
      reply.status(503);
      return { error: 'WhatsApp webhook verify token is not configured on this server.' };
    }

    const verifiedChallenge = whatsAppCloudApiService.verifyWebhookChallenge(mode, token, challenge);
    if (verifiedChallenge) {
      reply.status(200).send(verifiedChallenge);
      return;
    }

    reply.status(403);
    return { error: 'Webhook verification token mismatch' };
  });

  // 2. Inbound Interactive WhatsApp Messages (POST)
  fastify.post('/api/v1/communication/whatsapp/webhook', async (request, reply) => {
    if (!whatsAppCloudApiService.appSecret) {
      reply.status(503);
      return { success: false, error: 'WhatsApp webhook signature secret is not configured.' };
    }

    const signature = request.headers['x-hub-signature-256'] as string | undefined;
    const rawBody = (request as any).rawBody || (typeof request.body === 'string' ? request.body : JSON.stringify(request.body || {}));

    const isValid = whatsAppCloudApiService.verifyWebhookSignature(rawBody, signature);
    if (!isValid) {
      reply.status(401);
      return { success: false, error: 'Invalid WhatsApp Webhook HMAC signature' };
    }

    const parsed = whatsAppCloudApiService.parseInboundMessage(request.body);
    if (!parsed) {
      return { success: true, status: 'EVENT_ACKNOWLEDGED' };
    }

    const maskedPhone = parsed.fromPhone ? `******${parsed.fromPhone.slice(-4)}` : 'unknown';
    logger.info('Received WhatsApp interaction', {
      sender: maskedPhone,
      interactionType: parsed.interactionType,
      messageId: parsed.messageId
    });

    // Handle 1 (Confirm) / 2 (Reschedule)
    let actionResult = 'ACK';
    if (parsed.interactionType === 'CONFIRM') {
      actionResult = 'APPOINTMENT_CONFIRMED';
    } else if (parsed.interactionType === 'RESCHEDULE') {
      actionResult = 'RESCHEDULE_LINK_DISPATCHED';
    }

    return {
      success: true,
      interaction: parsed,
      resolution: actionResult
    };
  });

  // 3. Automated PDF "Meri Parchi" Media Transmission (POST)
  // 🛡️ Guarded: Only authorized clinical & desk staff can dispatch medical parchis via WhatsApp Cloud API
  fastify.post(
    '/api/v1/communication/whatsapp/send-parchi',
    { preHandler: [authenticate, requireRoles('DOCTOR', 'NURSE', 'RECEPTIONIST', 'HOSPITAL_ADMIN', 'SUPER_ADMIN', 'CLINIC_ADMIN', 'CHIEF_MEDICAL_OFFICER')] },
    async (request, reply) => {
    const SendParchiSchema = z.object({
      toPhone: z.string().trim().min(8).max(20),
      base64Pdf: z.string().min(8),
      fileName: z.string().trim().max(180).optional(),
      caption: z.string().trim().max(500).optional()
    });
    const parsedParchi = SendParchiSchema.safeParse(request.body || {});
    if (!parsedParchi.success) {
      reply.status(400);
      return { success: false, error: 'toPhone and base64Pdf are required.' };
    }
    const { toPhone, base64Pdf, fileName, caption } = parsedParchi.data;

    const rawB64 = String(base64Pdf).includes('base64,') ? String(base64Pdf).split('base64,')[1] || '' : String(base64Pdf);
    const pdfBuffer = Buffer.from(rawB64.trim(), 'base64');
    if (pdfBuffer.length === 0 || pdfBuffer.length > 10 * 1024 * 1024 || pdfBuffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      reply.status(400);
      return { success: false, error: 'Invalid PDF payload: must be a non-empty valid PDF binary under 10MB.' };
    }
    const safeFileName = String(fileName || 'DocSearch_Meri_Parchi.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
    const result = await whatsAppCloudApiService.sendMeriParchiPdf({
      toPhone,
      pdfBuffer,
      fileName: safeFileName,
      caption
    });

    return {
      success: true,
      data: result
    };
  });
};
