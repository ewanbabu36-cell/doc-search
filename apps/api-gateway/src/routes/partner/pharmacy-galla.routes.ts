import type { FastifyPluginAsync } from 'fastify';
import crypto from 'node:crypto';
import { z } from 'zod';
import {
  getDatabase,
  withSecurityContext,
  pharmacyGallaHandovers,
  eq,
  and,
  desc
} from '@docsearch/database';
import { AppError, ErrorCode } from '@docsearch/shared-core';
import { authenticate, requirePermission } from '../../plugins/auth-guard.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DenominationSchema = z.object({
  n500: z.coerce.number().int().min(0).default(0),
  n200: z.coerce.number().int().min(0).default(0),
  n100: z.coerce.number().int().min(0).default(0),
  n50: z.coerce.number().int().min(0).default(0),
  n20: z.coerce.number().int().min(0).default(0),
  n10: z.coerce.number().int().min(0).default(0),
  coins: z.coerce.number().finite().min(0).default(0)
});

const CreateGallaHandoverSchema = z.object({
  branchId: z.string().uuid().nullable().optional(),
  shiftType: z.enum(['MORNING', 'EVENING', 'NIGHT', 'FULL_DAY']).default('FULL_DAY'),
  shiftLabel: z.string().trim().min(1).max(120).optional().default('Full Day Shift'),
  handoverDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD handoverDate'),
  outgoingPharmacistName: z.string().trim().min(1).max(200),
  outgoingPharmacistRegNo: z.string().trim().max(100).optional(),
  incomingPharmacistName: z.string().trim().max(200).optional(),
  incomingPharmacistRegNo: z.string().trim().max(100).optional(),
  openingDrawerFloat: z.coerce.number().finite().min(0).default(0),
  cashSalesInflow: z.coerce.number().finite().min(0).default(0),
  upiSalesInflow: z.coerce.number().finite().min(0).default(0),
  cardSalesInflow: z.coerce.number().finite().min(0).default(0),
  khataSalesInflow: z.coerce.number().finite().min(0).default(0),
  shiftInvoiceCount: z.coerce.number().int().min(0).default(0),
  pettyCashOutflow: z.coerce.number().finite().min(0).default(0),
  pettyCashRemarks: z.string().trim().max(1000).optional(),
  denominationBreakup: DenominationSchema,
  notes: z.string().trim().max(1000).optional()
});

export const pharmacyGallaRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', authenticate);

  fastify.get(
    '/api/v1/partner/pharmacy/galla/handovers',
    { preHandler: [requirePermission('pharmacy:inventory', 'read')] },
    async (request) => {
      const q = (request.query || {}) as { date?: string; branchId?: string };
      const rows = await withSecurityContext(getDatabase(), request.session, async (tx) => {
        const conds: any[] = [eq(pharmacyGallaHandovers.tenantId, request.session.tenantId)];
        if (q.date && /^\d{4}-\d{2}-\d{2}$/.test(q.date)) {
          conds.push(eq(pharmacyGallaHandovers.handoverDate, q.date));
        }
        if (q.branchId && UUID_REGEX.test(q.branchId)) {
          conds.push(eq(pharmacyGallaHandovers.branchId, q.branchId));
        }
        return tx
          .select()
          .from(pharmacyGallaHandovers)
          .where(and(...conds))
          .orderBy(desc(pharmacyGallaHandovers.handoverTimestamp));
      });
      return { success: true, data: rows };
    }
  );

  fastify.post(
    '/api/v1/partner/pharmacy/galla/handovers',
    { preHandler: [requirePermission('pharmacy:inventory', 'create')] },
    async (request, reply) => {
      const parsed = CreateGallaHandoverSchema.safeParse(request.body || {});
      if (!parsed.success) {
        throw new AppError({
          code: ErrorCode.VALIDATION_ERROR,
          statusCode: 400,
          message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
        });
      }
      const d = parsed.data;
      const den = d.denominationBreakup;
      // Server-authoritative cash count & discrepancy computation — never trust client-submitted variance!
      const actualCountedCash = Math.round(
        (den.n500 * 500 + den.n200 * 200 + den.n100 * 100 + den.n50 * 50 + den.n20 * 20 + den.n10 * 10 + den.coins) * 100
      ) / 100;
      const expectedDrawerCash = Math.round((d.openingDrawerFloat + d.cashSalesInflow - d.pettyCashOutflow) * 100) / 100;
      const grossShiftRevenue = Math.round((d.cashSalesInflow + d.upiSalesInflow + d.cardSalesInflow + d.khataSalesInflow) * 100) / 100;
      const discrepancy = Math.round((actualCountedCash - expectedDrawerCash) * 100) / 100;
      const discrepancyStatus =
        Math.abs(discrepancy) < 0.01 ? 'BALANCED' : discrepancy < 0 ? 'SHORTAGE' : 'SURPLUS';
      const handoverNumber = `GLA-${d.handoverDate.replaceAll('-', '')}-${crypto.randomInt(100, 999)}`;

      const created = await withSecurityContext(getDatabase(), request.session, async (tx) => {
        const [row] = await tx
          .insert(pharmacyGallaHandovers)
          .values({
            id: crypto.randomUUID(),
            tenantId: request.session.tenantId,
            branchId: d.branchId ?? request.session.branchId ?? null,
            handoverNumber,
            shiftType: d.shiftType,
            shiftLabel: d.shiftLabel,
            handoverDate: d.handoverDate,
            outgoingPharmacistName: d.outgoingPharmacistName,
            outgoingPharmacistRegNo: d.outgoingPharmacistRegNo || null,
            incomingPharmacistName: d.incomingPharmacistName || null,
            incomingPharmacistRegNo: d.incomingPharmacistRegNo || null,
            openingDrawerFloat: d.openingDrawerFloat.toFixed(2),
            cashSalesInflow: d.cashSalesInflow.toFixed(2),
            upiSalesInflow: d.upiSalesInflow.toFixed(2),
            cardSalesInflow: d.cardSalesInflow.toFixed(2),
            khataSalesInflow: d.khataSalesInflow.toFixed(2),
            grossShiftRevenue: grossShiftRevenue.toFixed(2),
            shiftInvoiceCount: d.shiftInvoiceCount,
            pettyCashOutflow: d.pettyCashOutflow.toFixed(2),
            pettyCashRemarks: d.pettyCashRemarks || null,
            expectedDrawerCash: expectedDrawerCash.toFixed(2),
            actualCountedCash: actualCountedCash.toFixed(2),
            denominationBreakup: den,
            discrepancy: discrepancy.toFixed(2),
            discrepancyStatus,
            notes: d.notes || null,
            createdBy: request.session.userId
          } as any)
          .returning();
        return row;
      });

      return reply.status(201).send({ success: true, data: created });
    }
  );
};
