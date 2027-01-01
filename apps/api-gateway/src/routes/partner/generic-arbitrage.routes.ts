import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { getDatabase, sql } from '@docsearch/database';
import { authenticate, requireRoles } from '../../plugins/auth-guard.js';
import { parseWithSchema } from '../../plugins/request-validation.js';

const SubstituteSchema = z.object({
  items: z.array(
    z.object({
      brandName: z.string().trim().min(1).max(200),
      quantity: z.coerce.number().int().positive().max(10000),
      unitBrandPrice: z.coerce.number().finite().positive().max(1000000).optional()
    })
  ).min(1).max(200),
  patientPhone: z.string().trim().max(32).optional(),
  patientName: z.string().trim().max(200).optional()
});

export const genericArbitrageRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', authenticate);

  // 1. Search Jan Aushadhi Catalog & Molecule Matching (Fail-Closed DB Read)
  fastify.get(
    '/api/v1/partner/generic-arbitrage/search',
    { preHandler: [requireRoles('SUPER_ADMIN', 'COMPANY_ADMIN', 'HOSPITAL_ADMIN', 'CLINIC_ADMIN', 'PHARMACIST', 'DOCTOR', 'NURSE')] },
    async (request, reply) => {
      const { query } = request.query as { query?: string };
      const db = getDatabase();
      const searchQuery = query ? `%${query.trim().toLowerCase()}%` : '%';

      const res = await db.execute(sql`
        SELECT
          id, branded_name, generic_molecule, dosage_form, strength,
          brand_mrp, jan_aushadhi_price, savings_pct, manufacturer_generic, is_cdsco_approved
        FROM jan_aushadhi_catalog
        WHERE LOWER(branded_name) LIKE ${searchQuery}
           OR LOWER(generic_molecule) LIKE ${searchQuery}
        ORDER BY savings_pct DESC
        LIMIT 25
      `);

      return reply.send({
        success: true,
        data: res.rows || []
      });
    }
  );

  // 2. Compute Generic Substitution from Real Jan Aushadhi Catalog Only (Zero Fabricated Savings)
  fastify.post(
    '/api/v1/partner/generic-arbitrage/substitute',
    { preHandler: [requireRoles('SUPER_ADMIN', 'COMPANY_ADMIN', 'HOSPITAL_ADMIN', 'CLINIC_ADMIN', 'PHARMACIST', 'DOCTOR')] },
    async (request, reply) => {
      const body = parseWithSchema<z.infer<typeof SubstituteSchema>>(SubstituteSchema, request.body, 'generic substitution request');
      const db = getDatabase();

      let totalBrandedMatched = 0;
      let totalGenericMatched = 0;
      let matchedCount = 0;
      let unmatchedCount = 0;

      const itemSubstitutions: Array<{
        originalBrand: string;
        matched: boolean;
        genericSubstitute: string | null;
        quantity: number;
        brandCost: number | null;
        genericCost: number | null;
        savings: number | null;
        savingsPct: number | null;
        isCdscoApproved: boolean | null;
      }> = [];

      for (const it of body.items) {
        const res = await db.execute(sql`
          SELECT branded_name, generic_molecule, strength, brand_mrp, jan_aushadhi_price, is_cdsco_approved
          FROM jan_aushadhi_catalog
          WHERE LOWER(branded_name) LIKE ${'%' + it.brandName.toLowerCase().trim() + '%'}
          LIMIT 1
        `);
        const match = (res.rows?.[0] || null) as Record<string, unknown> | null;

        if (!match) {
          unmatchedCount++;
          itemSubstitutions.push({
            originalBrand: it.brandName,
            matched: false,
            genericSubstitute: null,
            quantity: it.quantity,
            brandCost: it.unitBrandPrice ? Number((it.unitBrandPrice * it.quantity).toFixed(2)) : null,
            genericCost: null,
            savings: null,
            savingsPct: null,
            isCdscoApproved: null
          });
          continue;
        }

        matchedCount++;
        const brandPrice = Number(match['brand_mrp']);
        const genPrice = Number(match['jan_aushadhi_price']);
        const brandTotal = Number((brandPrice * it.quantity).toFixed(2));
        const genTotal = Number((genPrice * it.quantity).toFixed(2));
        const savings = Number((brandTotal - genTotal).toFixed(2));
        const savingsPct = brandTotal > 0 ? Number(((savings / brandTotal) * 100).toFixed(1)) : 0;

        totalBrandedMatched += brandTotal;
        totalGenericMatched += genTotal;

        itemSubstitutions.push({
          originalBrand: it.brandName,
          matched: true,
          genericSubstitute: `${String(match['generic_molecule'])} (${String(match['strength'])})`,
          quantity: it.quantity,
          brandCost: brandTotal,
          genericCost: genTotal,
          savings,
          savingsPct,
          isCdscoApproved: Boolean(match['is_cdsco_approved'])
        });
      }

      const netSavings = Number((totalBrandedMatched - totalGenericMatched).toFixed(2));
      const overallSavingsPct =
        totalBrandedMatched > 0 ? Number(((netSavings / totalBrandedMatched) * 100).toFixed(1)) : null;

      return reply.status(200).send({
        success: true,
        message:
          matchedCount > 0
            ? `Jan Aushadhi catalog lookup complete (${matchedCount} matched, ${unmatchedCount} unmatched).`
            : 'No matching Jan Aushadhi generic equivalents found in catalog.',
        data: {
          matchedCount,
          unmatchedCount,
          totalBrandedAmount: matchedCount > 0 ? Number(totalBrandedMatched.toFixed(2)) : null,
          totalGenericAmount: matchedCount > 0 ? Number(totalGenericMatched.toFixed(2)) : null,
          totalPatientSavings: matchedCount > 0 ? netSavings : null,
          savingsPercentage: overallSavingsPct,
          thermalReceiptHighlightedNotice:
            matchedCount > 0 && netSavings > 0
              ? `Verified catalog comparison: ₹${netSavings.toFixed(2)} (${overallSavingsPct}%) potential savings across ${matchedCount} matched item(s). Pharmacist confirmation required.`
              : null,
          items: itemSubstitutions
        }
      });
    }
  );
};
