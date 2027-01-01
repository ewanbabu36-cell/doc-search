import { type FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { getDatabase, sql } from '@docsearch/database';
import { asc606RevenueRecognitionService } from '../../services/finance/Asc606RevenueRecognitionService.js';
import { smartDunningRecoveryService } from '../../services/finance/SmartDunningRecoveryService.js';
import { env } from '../../config/env.js';
import { authenticate, requireRoles } from '../../plugins/auth-guard.js';

const FINANCE_ROLES = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'FINANCE_MANAGER'] as const;

export const revenueComplianceRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', authenticate);
  fastify.addHook('preHandler', requireRoles(...FINANCE_ROLES));

  // 1. ASC 606 / Ind AS 115 Revenue Waterfall
  fastify.get('/api/v1/company/finance/asc606/waterfall', async (request) => {
    const query = (request.query as Record<string, string>) || {};
    const summary = asc606RevenueRecognitionService.getWaterfallSummary({
      plan: query['plan'],
      term: query['term']
    });
    return {
      success: true,
      data: summary
    };
  });

  // 2. Smart Dunning Queue
  fastify.get('/api/v1/company/finance/dunning/queue', async (request) => {
    const query = (request.query as Record<string, string>) || {};
    const queue = smartDunningRecoveryService.getQueue(query['stage']);
    return {
      success: true,
      data: queue
    };
  });

  // 3. Smart Dunning Analytics
  fastify.get('/api/v1/company/finance/dunning/analytics', async () => {
    const analytics = smartDunningRecoveryService.getAnalytics();
    return {
      success: true,
      data: analytics
    };
  });

  // 4. Retry Dunning Charge Now
  const RetrySchema = z.object({
    invoiceId: z.string()
  });

  fastify.post('/api/v1/company/finance/dunning/retry-now', async (request) => {
    const parsed = RetrySchema.parse(request.body || {});
    const result = smartDunningRecoveryService.retryPaymentNow(parsed.invoiceId);
    return {
      success: result.success,
      data: result
    };
  });

  // 5. Apply Hardship Promo / Waiver
  const WaiverSchema = z.object({
    invoiceId: z.string(),
    waiverPercent: z.number().min(1).max(100)
  });

  fastify.post('/api/v1/company/finance/dunning/apply-waiver', async (request) => {
    const parsed = WaiverSchema.parse(request.body || {});
    const result = smartDunningRecoveryService.applyHardshipPromo(parsed.invoiceId, parsed.waiverPercent);
    return {
      success: result.success,
      data: result
    };
  });

  // 6. Real DB-Backed GST E-Invoices List (Company Invoices Ledger)
  fastify.get('/api/v1/company/finance/gst-invoices', async () => {
    const db = getDatabase();
    const res = await db.execute(sql`
      SELECT
        i.id,
        i.invoice_number,
        COALESCE(p.business_name, p.legal_name, 'Partner Account') AS partner_name,
        COALESCE(p.gstin, 'URP') AS gstin,
        COALESCE(i.subtotal_amount, 0) AS taxable_amount,
        COALESCE(i.tax_amount, 0) AS tax_amount,
        COALESCE(i.total_amount, 0) AS total_amount,
        COALESCE(i.status, 'PENDING') AS status,
        i.metadata,
        i.created_at
      FROM company.invoices i
      LEFT JOIN company.billing_accounts ba ON ba.id = i.billing_account_id
      LEFT JOIN company.partner_profiles p ON p.id = ba.partner_id
      ORDER BY i.created_at DESC
      LIMIT 100
    `);

    const rows = ((res.rows || []) as Array<Record<string, unknown>>).map((r) => {
      const meta = (r['metadata'] || {}) as Record<string, unknown>;
      const tax = Number(r['tax_amount'] || 0);
      const irn = typeof meta['irpIrn'] === 'string' ? meta['irpIrn'] : null;
      return {
        id: String(r['id']),
        invoiceNumber: String(r['invoice_number'] || r['id']),
        partnerName: String(r['partner_name'] || 'Partner Account'),
        gstin: String(r['gstin'] || 'URP'),
        taxableAmount: Number(r['taxable_amount'] || 0),
        cgst: Number((tax / 2).toFixed(2)),
        sgst: Number((tax / 2).toFixed(2)),
        igst: 0,
        totalAmount: Number(r['total_amount'] || 0),
        irnStatus: irn ? 'GOVT_IRP_ACKNOWLEDGED' : 'PENDING_IRP_SYNC',
        irnNumber: irn,
        issuedDate: String(r['created_at'] || '').slice(0, 10)
      };
    });

    const irpConfigured = Boolean(
      (env.GST_IRP_BASE_URL || process.env['GST_IRP_BASE_URL']) &&
      (env.GST_IRP_AUTH_TOKEN || process.env['GST_IRP_AUTH_TOKEN'])
    );

    return {
      success: true,
      irpConfigured,
      data: rows
    };
  });

  // 7. Submit Invoice to Live GST NIC IRP / GSP Gateway (Fail-Closed — Never Mint Fake IRN)
  fastify.post('/api/v1/company/finance/gst-invoices/:id/submit-irp', async (_request, reply) => {
    const baseUrl = env.GST_IRP_BASE_URL || process.env['GST_IRP_BASE_URL'];
    const authToken = env.GST_IRP_AUTH_TOKEN || process.env['GST_IRP_AUTH_TOKEN'];
    if (!baseUrl || !authToken) {
      return reply.status(503).send({
        success: false,
        error: {
          code: 'GATEWAY_NOT_CONFIGURED',
          message:
            'GST NIC IRP / GSP credentials (GST_IRP_BASE_URL, GST_IRP_AUTH_TOKEN) are not configured. Fake IRN generation is disabled.'
        }
      });
    }
    return reply.status(501).send({
      success: false,
      error: {
        code: 'IRP_ADAPTER_PENDING_CERTIFICATION',
        message: 'Live ASP/GSP IRP transport requires your whitelisted GSP payload signing certificate.'
      }
    });
  });
};
