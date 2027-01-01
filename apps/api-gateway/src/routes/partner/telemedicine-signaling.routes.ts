import crypto from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { createLogger } from '@docsearch/shared-core';
import { getDatabase, sql, withSecurityContext } from '@docsearch/database';
import { authenticate, requireTenantId } from '../../plugins/auth-guard.js';
import { horizontalSocketGateway } from '../../services/realtime/HorizontalSocketGateway.js';
import { env } from '../../config/env.js';

const logger = createLogger('telemedicine-signaling');

export interface TeleSignalPacket {
  id: string;
  senderRole: 'DOCTOR' | 'PATIENT';
  type: 'OFFER' | 'ANSWER' | 'ICE_CANDIDATE' | 'CALL_STATUS' | 'RX_SYNC' | 'END_CALL';
  payload: unknown;
  timestamp: string;
}

function mapRow(r: Record<string, unknown>) {
  return {
    callId: String(r['call_id']),
    tenantId: String(r['tenant_id']),
    doctorName: String(r['doctor_name']),
    patientName: String(r['patient_name']),
    patientPhone: String(r['patient_phone'] || ''),
    mrn: String(r['mrn'] || ''),
    status: String(r['status']),
    startTime: r['start_time'],
    connectedTime: r['connected_time'] ?? null,
    endTime: r['end_time'] ?? null,
    durationSeconds: Number(r['duration_seconds'] || 0),
    signals: Array.isArray(r['signals_json']) ? (r['signals_json'] as TeleSignalPacket[]) : [],
    livePrescription: r['live_prescription_json'] ?? null,
    summaryNotes: r['summary_notes'] ?? null
  };
}

export const telemedicineSignalingRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', authenticate);

  // 1. Initiate or Retrieve Persisted Teleconsultation Session (Zero Pre-Seeded Demo Sessions)
  app.post('/api/v1/telemedicine/session/initiate', async (req, reply) => {
    const tenantId = requireTenantId(req);
    const schema = z.object({
      callId: z.string().trim().min(1).max(128),
      doctorName: z.string().trim().min(1).max(200),
      patientName: z.string().trim().min(1).max(200),
      patientPhone: z.string().trim().max(32).optional(),
      mrn: z.string().trim().max(64).optional()
    });

    const body = schema.parse(req.body || {});
    return withSecurityContext(getDatabase(), req.session, async (tx) => {
      const existing = await tx.execute(sql`
        SELECT * FROM clinical.telemedicine_sessions
        WHERE tenant_id = ${tenantId} AND call_id = ${body.callId}
        LIMIT 1
      `);
      if (existing.rows && existing.rows.length > 0) {
        return reply.status(200).send({ success: true, session: mapRow(existing.rows[0] as Record<string, unknown>) });
      }

      const inserted = await tx.execute(sql`
        INSERT INTO clinical.telemedicine_sessions (
          tenant_id, call_id, doctor_name, patient_name, patient_phone, mrn, status, signals_json
        ) VALUES (
          ${tenantId}, ${body.callId}, ${body.doctorName}, ${body.patientName},
          ${body.patientPhone || ''}, ${body.mrn || ''}, 'WAITING', '[]'::jsonb
        )
        RETURNING *
      `);

      return reply.status(201).send({
        success: true,
        session: mapRow(inserted.rows[0] as Record<string, unknown>)
      });
    });
  });

  // 2. Send WebRTC Signal Packet (PostgreSQL 18 Persisted + Redis Pub/Sub Fan-Out)
  app.post('/api/v1/telemedicine/signal/send', async (req, reply) => {
    const tenantId = requireTenantId(req);
    const schema = z.object({
      callId: z.string().trim().min(1).max(128),
      senderRole: z.enum(['DOCTOR', 'PATIENT']),
      type: z.enum(['OFFER', 'ANSWER', 'ICE_CANDIDATE', 'CALL_STATUS', 'RX_SYNC', 'END_CALL']),
      payload: z.unknown()
    });

    const { callId, senderRole, type, payload } = schema.parse(req.body);
    return withSecurityContext(getDatabase(), req.session, async (tx) => {
      const found = await tx.execute(sql`
        SELECT * FROM clinical.telemedicine_sessions
        WHERE tenant_id = ${tenantId} AND call_id = ${callId}
        LIMIT 1
      `);
      if (!found.rows || found.rows.length === 0) {
        return reply.status(404).send({
          success: false,
          error: { code: 'SESSION_NOT_FOUND', message: `Telemedicine session '${callId}' not found.` }
        });
      }

      const row = found.rows[0] as Record<string, unknown>;
      const currentSignals = Array.isArray(row['signals_json']) ? (row['signals_json'] as TeleSignalPacket[]) : [];

      const packet: TeleSignalPacket = {
        id: `SIG-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
        senderRole,
        type,
        payload,
        timestamp: new Date().toISOString()
      };
      const nextSignals = [...currentSignals, packet].slice(-100);

      let nextStatus = String(row['status']);
      let connectedTime = row['connected_time'] ? new Date(String(row['connected_time'])) : null;
      let endTime = row['end_time'] ? new Date(String(row['end_time'])) : null;
      let nextRx: unknown = row['live_prescription_json'] ?? null;

      if (type === 'CALL_STATUS' && (payload as Record<string, unknown>)?.['status'] === 'CONNECTED') {
        nextStatus = 'CONNECTED';
        connectedTime = connectedTime || new Date();
      } else if (type === 'RX_SYNC') {
        nextRx = payload ?? null;
      } else if (type === 'END_CALL') {
        nextStatus = 'COMPLETED';
        endTime = new Date();
      }

      await tx.execute(sql`
        UPDATE clinical.telemedicine_sessions
        SET signals_json = ${JSON.stringify(nextSignals)}::jsonb,
            status = ${nextStatus},
            connected_time = ${connectedTime},
            end_time = ${endTime},
            live_prescription_json = ${nextRx !== null ? JSON.stringify(nextRx) : null}::jsonb,
            updated_at = NOW()
        WHERE tenant_id = ${tenantId} AND call_id = ${callId}
      `);

      await horizontalSocketGateway.broadcast(tenantId, 'TELEMED_SIGNAL', { callId, packet, status: nextStatus, livePrescription: nextRx });

      return reply.status(200).send({ success: true, packetId: packet.id });
    });
  });

  // 3. Poll Signals (Backward-compatible Fallback Alongside SSE Stream)
  app.get('/api/v1/telemedicine/signal/poll/:callId', async (req, reply) => {
    const tenantId = requireTenantId(req);
    const { callId } = req.params as { callId: string };
    const { role, since } = req.query as { role?: 'DOCTOR' | 'PATIENT'; since?: string };
    return withSecurityContext(getDatabase(), req.session, async (tx) => {
      const found = await tx.execute(sql`
        SELECT * FROM clinical.telemedicine_sessions
        WHERE tenant_id = ${tenantId} AND call_id = ${callId}
        LIMIT 1
      `);
      if (!found.rows || found.rows.length === 0) {
        return reply.status(404).send({ error: { message: 'Teleconsultation session not found' } });
      }

      const session = mapRow(found.rows[0] as Record<string, unknown>);
      const peerRole = role === 'DOCTOR' ? 'PATIENT' : 'DOCTOR';
      let newSignals = session.signals.filter((s) => s.senderRole === peerRole);
      if (since) {
        const sinceMs = new Date(since).getTime();
        if (Number.isFinite(sinceMs)) {
          newSignals = newSignals.filter((s) => new Date(s.timestamp).getTime() > sinceMs);
        }
      }

      return reply.status(200).send({
        success: true,
        status: session.status,
        signals: newSignals,
        livePrescription: session.livePrescription,
        latestTimestamp: new Date().toISOString()
      });
    });
  });

  // 3b. Real-Time SSE Signal Stream (Replaces 800ms Polling Loops)
  app.get('/api/v1/telemedicine/signal/stream/:callId', async (req, reply) => {
    const tenantId = requireTenantId(req);
    const { callId } = req.params as { callId: string };
    const { role } = req.query as { role?: 'DOCTOR' | 'PATIENT' };
    const peerRole = role === 'DOCTOR' ? 'PATIENT' : 'DOCTOR';

    const origin = req.headers.origin;
    const allowedOrigins = env.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean);
    reply.raw.setHeader('Content-Type', 'text/event-stream');
    reply.raw.setHeader('Cache-Control', 'no-cache, no-transform');
    reply.raw.setHeader('Connection', 'keep-alive');
    reply.raw.setHeader('X-Accel-Buffering', 'no');
    if (origin && allowedOrigins.includes(origin)) {
      reply.raw.setHeader('Access-Control-Allow-Origin', origin);
      reply.raw.setHeader('Access-Control-Allow-Credentials', 'true');
      reply.raw.setHeader('Vary', 'Origin');
    }
    reply.raw.flushHeaders();
    reply.raw.write(`event: connected\ndata: ${JSON.stringify({ callId, timestamp: new Date().toISOString() })}\n\n`);

    const unsub = horizontalSocketGateway.subscribe<{ callId?: string; packet?: TeleSignalPacket; status?: string; livePrescription?: unknown }>(tenantId, 'TELEMED_SIGNAL', (evt) => {
      const p = evt.payload || {};
      if (p.callId !== callId) return;
      if (p.packet && p.packet.senderRole === peerRole) {
        reply.raw.write(`event: signal\ndata: ${JSON.stringify(p.packet)}\n\n`);
      }
      if (p.status) {
        reply.raw.write(`event: status\ndata: ${JSON.stringify({ status: p.status, livePrescription: p.livePrescription })}\n\n`);
      }
    });

    const keepalive = setInterval(() => {
      try {
        reply.raw.write(`: keepalive ${Date.now()}\n\n`);
      } catch {
        clearInterval(keepalive);
        unsub();
      }
    }, 15000);

    req.raw.on('close', () => {
      clearInterval(keepalive);
      unsub();
    });

    return new Promise(() => {});
  });

  // 4. End Telemedicine Session (No Fabricated Invoice Number or Fee)
  app.post('/api/v1/telemedicine/session/end', async (req, reply) => {
    const tenantId = requireTenantId(req);
    const schema = z.object({
      callId: z.string().trim().min(1).max(128),
      durationSeconds: z.coerce.number().int().min(0).max(86400).default(0),
      summaryNotes: z.string().max(4000).optional()
    });

    const { callId, durationSeconds, summaryNotes } = schema.parse(req.body);
    return withSecurityContext(getDatabase(), req.session, async (tx) => {
      const upd = await tx.execute(sql`
        UPDATE clinical.telemedicine_sessions
        SET status = 'COMPLETED',
            duration_seconds = ${durationSeconds},
            end_time = NOW(),
            summary_notes = ${summaryNotes ?? null},
            updated_at = NOW()
        WHERE tenant_id = ${tenantId} AND call_id = ${callId}
        RETURNING call_id
      `);
      if (!upd.rows || upd.rows.length === 0) {
        return reply.status(404).send({ success: false, error: { code: 'SESSION_NOT_FOUND', message: 'Telemedicine session not found.' } });
      }

      await horizontalSocketGateway.broadcast(tenantId, 'TELEMED_SIGNAL', { callId, status: 'COMPLETED' });
      logger.info(`Telemedicine session ${callId} completed (${durationSeconds}s)`);

      return reply.status(200).send({
        success: true,
        callId,
        status: 'COMPLETED',
        durationSeconds,
        invoiceGenerated: false
      });
    });
  });

  // 5. List Persisted Teleconsultation Sessions (Tenant Scoped)
  const listHandler = async (req: any, reply: any) => {
    const tenantId = requireTenantId(req);
    return withSecurityContext(getDatabase(), req.session, async (tx) => {
      const res = await tx.execute(sql`
        SELECT * FROM clinical.telemedicine_sessions
        WHERE tenant_id = ${tenantId}
        ORDER BY start_time DESC
        LIMIT 100
      `);
      return reply.status(200).send({
        success: true,
        data: (res.rows || []).map((r) => mapRow(r as Record<string, unknown>))
      });
    });
  };

  app.get('/api/v1/partner/telemedicine/sessions', listHandler);
  app.get('/api/v1/telemedicine/sessions', listHandler);
};
