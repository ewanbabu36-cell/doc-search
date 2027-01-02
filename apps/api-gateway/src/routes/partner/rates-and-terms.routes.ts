import type { FastifyPluginAsync } from 'fastify';
import crypto from 'node:crypto';
import { z } from 'zod';
import {
  getDatabase,
  withSecurityContext,
  tenants,
  operationalPartners,
  operationalFacilities,
  billingPriceLists,
  billingPriceListItems,
  billingServiceCatalog,
  consultationFeeMatrices,
  investigationCatalog,
  radiologyProcedureCatalog,
  eq,
  and,
  desc
} from '@docsearch/database';
import { AppError, ErrorCode } from '@docsearch/shared-core';
import { authenticate, requirePermission, requireRoles } from '../../plugins/auth-guard.js';
import {
  priceResolutionEngine,
  resolveIndianStateCode,
  INDIAN_GST_STATE_CODES
} from '../../services/partner/PriceResolutionEngine.js';
import {
  termsPolicyEngine,
  type PolicyScope
} from '../../services/partner/TermsPolicyEngine.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GSTIN_REGEX = /^\d{2}[A-Z]{5}\d{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/i;

const POLICY_SCOPE_ENUM = z.enum([
  'GLOBAL',
  'OPD',
  'IPD',
  'LAB',
  'PHARMACY',
  'RADIOLOGY',
  'HOME_COLLECTION',
  'TELECONSULT',
  'WHOLESALE'
]);

const TaxProfilePatchSchema = z.object({
  gstin: z.string().trim().max(20).nullable().optional(),
  stateCode: z.string().trim().max(4).nullable().optional(),
  city: z.string().trim().max(120).nullable().optional(),
  state: z.string().trim().max(120).nullable().optional(),
  cityTier: z.enum(['TIER_1', 'TIER_2', 'TIER_3', 'METRO', 'RURAL']).nullable().optional(),
  defaultCurrency: z.string().trim().min(3).max(10).optional(),
  defaultPriceListId: z.string().uuid().nullable().optional(),
  nablAccredited: z.boolean().optional(),
  nablCertNumber: z.string().trim().max(80).nullable().optional(),
  drugLicense20b: z.string().trim().max(100).nullable().optional(),
  drugLicense21b: z.string().trim().max(100).nullable().optional(),
  aerbLicenseNumber: z.string().trim().max(100).nullable().optional(),
  pcpndtRegNumber: z.string().trim().max(100).nullable().optional(),
  offersUltrasound: z.boolean().optional()
});

const PriceListItemInputSchema = z.object({
  serviceCatalogId: z.string().uuid(),
  branchId: z.string().uuid().nullable().optional(),
  unitPrice: z.coerce.number().finite().nonnegative(),
  emergencySurchargePct: z.coerce.number().finite().min(0).max(200).optional().default(0),
  nightSurchargePct: z.coerce.number().finite().min(0).max(200).optional().default(0),
  discountCapPct: z.coerce.number().finite().min(0).max(100).nullable().optional(),
  copayPct: z.coerce.number().finite().min(0).max(100).nullable().optional(),
  discountEligible: z.boolean().optional().default(true),
  effectiveFrom: z.string().datetime().optional(),
  effectiveTo: z.string().datetime().nullable().optional()
});

const BulkPriceListItemsSchema = z.object({
  items: z.array(PriceListItemInputSchema).min(1).max(200)
});

const ClonePriceListSchema = z.object({
  name: z.string().trim().min(2).max(200),
  priceListCode: z.string().trim().min(2).max(64).optional(),
  branchId: z.string().uuid().nullable().optional(),
  cityCode: z.string().trim().max(40).nullable().optional(),
  stateCode: z.string().trim().max(4).nullable().optional(),
  payerCategory: z.string().trim().max(50).optional(),
  multiplierPct: z.coerce.number().finite().min(-90).max(500).optional().default(0),
  isDefault: z.boolean().optional().default(false)
});

const ImportCsvPriceListSchema = z.object({
  csvText: z.string().trim().min(5).max(500000),
  branchId: z.string().uuid().nullable().optional()
});

const ResolveQuoteSchema = z.object({
  branchId: z.string().uuid().nullable().optional(),
  priceListId: z.string().uuid().nullable().optional(),
  payerCategory: z.string().trim().max(50).optional(),
  domain: z.enum(['CONSULTATION', 'LAB', 'RADIOLOGY', 'PHARMACY', 'IPD_BED', 'COSMETIC', 'PROCEDURE', 'GENERAL']),
  serviceCode: z.string().trim().max(100).optional(),
  serviceName: z.string().trim().max(255).optional(),
  doctorId: z.string().uuid().nullable().optional(),
  specialtyCode: z.string().trim().max(100).nullable().optional(),
  patientId: z.string().uuid().nullable().optional(),
  consultationType: z.enum(['NEW_PATIENT', 'FOLLOW_UP', 'EMERGENCY', 'TELECONSULTATION', 'SECOND_OPINION']).optional(),
  quantity: z.coerce.number().finite().positive().max(10000).optional().default(1),
  unitPriceOverride: z.coerce.number().finite().nonnegative().optional(),
  perDayRoomRate: z.coerce.number().finite().nonnegative().optional(),
  isIcuRoom: z.boolean().optional(),
  isCosmetic: z.boolean().optional(),
  isEmergency: z.boolean().optional(),
  isNightShift: z.boolean().optional(),
  requiresContrast: z.boolean().optional(),
  includeFilm: z.boolean().optional(),
  includeHomeCollection: z.boolean().optional(),
  isGstInclusive: z.boolean().optional(),
  gstRateOverride: z.coerce.number().finite().min(0).max(28).optional(),
  hsnSacCodeOverride: z.string().trim().max(32).optional(),
  buyerState: z.string().trim().max(120).nullable().optional(),
  buyerGstin: z.string().trim().max(20).nullable().optional()
});

const TermsRulesSchema = z.object({
  cancellationCutoffMinutes: z.coerce.number().finite().min(0).max(43200).optional(),
  cancellationRefundPct: z.coerce.number().finite().min(0).max(100).optional(),
  rescheduleCutoffMinutes: z.coerce.number().finite().min(0).max(43200).optional(),
  maxReschedules: z.coerce.number().int().min(0).max(20).optional(),
  lateArrivalGraceMinutes: z.coerce.number().int().min(0).max(240).optional(),
  noShowFeeAmount: z.coerce.number().finite().min(0).optional(),
  followUpValidityDays: z.coerce.number().int().min(0).max(365).optional(),
  followUpFreeVisits: z.coerce.number().int().min(0).max(10).optional(),
  ipdDepositPercent: z.coerce.number().finite().min(0).max(100).optional(),
  minAdvanceByWard: z.record(z.string(), z.coerce.number().finite().min(0)).optional(),
  dischargeRequiresZeroDues: z.boolean().optional(),
  emergencySurchargePct: z.coerce.number().finite().min(0).max(200).optional(),
  nightSurchargePct: z.coerce.number().finite().min(0).max(200).optional(),
  nightShiftStartHour: z.coerce.number().int().min(0).max(23).optional(),
  nightShiftEndHour: z.coerce.number().int().min(0).max(23).optional(),
  pharmacyReturnWindowDays: z.coerce.number().int().min(0).max(90).optional(),
  pharmacyColdChainNonReturnable: z.boolean().optional(),
  pharmacyCutStripPolicy: z.enum(['ALLOW', 'RESTOCK_FEE', 'DENY']).optional(),
  pharmacyMaxDiscountPct: z.coerce.number().finite().min(0).max(100).optional(),
  pharmacyDeliveryFee: z.coerce.number().finite().min(0).optional(),
  pharmacyFreeDeliveryAbove: z.coerce.number().finite().min(0).optional(),
  pharmacyMinOrderValue: z.coerce.number().finite().min(0).optional(),
  labHomeCollectionFee: z.coerce.number().finite().min(0).optional(),
  labFreeHomeCollectionAbove: z.coerce.number().finite().min(0).optional(),
  labRoutineTatHours: z.coerce.number().int().min(1).max(720).optional(),
  labStatTatHours: z.coerce.number().int().min(1).max(72).optional(),
  labFreeRetestOnSpecimenReject: z.boolean().optional(),
  radiologyFilmFee: z.coerce.number().finite().min(0).optional(),
  radiologyCdFee: z.coerce.number().finite().min(0).optional(),
  radiologyContrastAddonDefault: z.coerce.number().finite().min(0).optional(),
  radiologyStatSurchargePct: z.coerce.number().finite().min(0).max(200).optional(),
  creditLimitAmount: z.coerce.number().finite().min(0).optional(),
  creditTermsDays: z.coerce.number().int().min(0).max(365).optional(),
  lateFeeInterestPctPerMonth: z.coerce.number().finite().min(0).max(10).optional(),
  nablDisclaimer: z.string().trim().max(2000).optional(),
  pcpndtNotice: z.string().trim().max(2000).optional(),
  teleconsultConsentText: z.string().trim().max(4000).optional(),
  invoiceFooterTerms: z.string().trim().max(2000).optional()
});

const PublishTermsSchema = z.object({
  branchId: z.string().uuid().nullable().optional(),
  policyScope: POLICY_SCOPE_ENUM,
  title: z.string().trim().min(3).max(255),
  contentMarkdown: z.string().trim().min(10).max(50000),
  rulesJson: TermsRulesSchema.optional().default({}),
  effectiveFrom: z.string().datetime().optional(),
  effectiveTo: z.string().datetime().nullable().optional()
});

const AcceptTermsSchema = z.object({
  branchId: z.string().uuid().nullable().optional(),
  patientId: z.string().uuid().nullable().optional(),
  referenceType: z.enum(['BOOKING', 'ADMISSION', 'INVOICE', 'TELECONSULT', 'LAB_ORDER', 'RADIOLOGY_ORDER', 'PHARMACY_ORDER']),
  referenceId: z.string().trim().min(1).max(128),
  termsVersionId: z.string().uuid(),
  contentSha256: z.string().trim().length(64),
  channel: z.enum(['PORTAL', 'KIOSK', 'PATIENT_APP', 'WHATSAPP', 'CASHIER_DESK']).optional().default('PORTAL')
});

export const ratesAndTermsRoutes: FastifyPluginAsync = async (fastify) => {
  // 1. State/GST reference list (public authenticated reference)
  fastify.get(
    '/api/v1/partner/billing/rate-cards/gst-states',
    { preHandler: [authenticate] },
    async () => {
      const states = Object.entries(INDIAN_GST_STATE_CODES).map(([code, name]) => ({ code, name }));
      return { success: true, data: states };
    }
  );

  // 2. Branch/Facility Tax, Geo & Regulatory Profile
  fastify.get(
    '/api/v1/partner/facilities',
    { preHandler: [authenticate, requirePermission('billing:invoices', 'read')] },
    async (request) => {
      const rows = await withSecurityContext(getDatabase(), request.session, (tx) =>
        tx
          .select()
          .from(operationalFacilities)
          .where(eq(operationalFacilities.tenantId, request.session.tenantId))
          .orderBy(desc(operationalFacilities.createdAt))
      );
      return { success: true, data: rows };
    }
  );

  fastify.get(
    '/api/v1/partner/facilities/:branchId/tax-profile',
    { preHandler: [authenticate, requirePermission('billing:invoices', 'read')] },
    async (request) => {
      const { branchId } = request.params as { branchId: string };
      if (!UUID_REGEX.test(branchId)) {
        throw new AppError({ code: ErrorCode.VALIDATION_ERROR, statusCode: 400, message: 'Invalid branchId UUID.' });
      }
      const [facility] = await withSecurityContext(getDatabase(), request.session, (tx) =>
        tx
          .select()
          .from(operationalFacilities)
          .where(and(eq(operationalFacilities.tenantId, request.session.tenantId), eq(operationalFacilities.id, branchId)))
          .limit(1)
      );
      if (!facility) {
        throw new AppError({ code: ErrorCode.NOT_FOUND, statusCode: 404, message: 'Facility branch not found.' });
      }
      return { success: true, data: facility };
    }
  );

  fastify.patch(
    '/api/v1/partner/facilities/:branchId/tax-profile',
    { preHandler: [authenticate, requirePermission('billing:invoices', 'update')] },
    async (request) => {
      const { branchId } = request.params as { branchId: string };
      if (!UUID_REGEX.test(branchId)) {
        throw new AppError({ code: ErrorCode.VALIDATION_ERROR, statusCode: 400, message: 'Invalid branchId UUID.' });
      }
      const parsed = TaxProfilePatchSchema.safeParse(request.body || {});
      if (!parsed.success) {
        throw new AppError({
          code: ErrorCode.VALIDATION_ERROR,
          statusCode: 400,
          message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
        });
      }
      const data = parsed.data;
      if (data.gstin && !GSTIN_REGEX.test(data.gstin)) {
        throw new AppError({
          code: ErrorCode.VALIDATION_ERROR,
          statusCode: 400,
          message: 'Invalid Indian GSTIN format (expected 15-character alphanumeric GSTIN).'
        });
      }

      const derivedStateCode = resolveIndianStateCode(data.stateCode || data.state || null, data.gstin || null);
      if (data.gstin && data.stateCode && data.gstin.slice(0, 2) !== data.stateCode.padStart(2, '0')) {
        throw new AppError({
          code: ErrorCode.VALIDATION_ERROR,
          statusCode: 400,
          message: 'GSTIN state prefix does not match supplied stateCode.'
        });
      }

      const patchPayload: Record<string, unknown> = { updatedAt: new Date() };
      if (data.gstin !== undefined) patchPayload['gstin'] = data.gstin ? data.gstin.toUpperCase() : null;
      if (derivedStateCode) patchPayload['stateCode'] = derivedStateCode;
      else if (data.stateCode !== undefined) patchPayload['stateCode'] = data.stateCode;
      if (data.city !== undefined) patchPayload['addressCity'] = data.city;
      if (data.state !== undefined) patchPayload['addressState'] = data.state;
      if (data.cityTier !== undefined) patchPayload['cityTier'] = data.cityTier;
      if (data.defaultCurrency !== undefined) patchPayload['defaultCurrency'] = data.defaultCurrency.toUpperCase();
      if (data.defaultPriceListId !== undefined) patchPayload['defaultPriceListId'] = data.defaultPriceListId;
      if (data.nablAccredited !== undefined) patchPayload['nablAccredited'] = data.nablAccredited;
      if (data.nablCertNumber !== undefined) patchPayload['nablCertNumber'] = data.nablCertNumber;
      if (data.drugLicense20b !== undefined) patchPayload['drugLicense20b'] = data.drugLicense20b;
      if (data.drugLicense21b !== undefined) patchPayload['drugLicense21b'] = data.drugLicense21b;
      if (data.aerbLicenseNumber !== undefined) patchPayload['aerbLicenseNumber'] = data.aerbLicenseNumber;
      if (data.pcpndtRegNumber !== undefined) patchPayload['pcpndtRegNumber'] = data.pcpndtRegNumber;
      if (data.offersUltrasound !== undefined) patchPayload['offersUltrasound'] = data.offersUltrasound;

      const updated = await withSecurityContext(getDatabase(), request.session, async (tx) => {
        if (data.defaultPriceListId) {
          const [pl] = await tx
            .select({ id: billingPriceLists.id })
            .from(billingPriceLists)
            .where(and(eq(billingPriceLists.tenantId, request.session.tenantId), eq(billingPriceLists.id, data.defaultPriceListId)))
            .limit(1);
          if (!pl) {
            throw new AppError({ code: ErrorCode.NOT_FOUND, statusCode: 404, message: 'defaultPriceListId not found for tenant.' });
          }
        }
        const [row] = await tx
          .update(operationalFacilities)
          .set(patchPayload as any)
          .where(and(eq(operationalFacilities.tenantId, request.session.tenantId), eq(operationalFacilities.id, branchId)))
          .returning();
        if (!row) {
          throw new AppError({ code: ErrorCode.NOT_FOUND, statusCode: 404, message: 'Facility branch not found.' });
        }
        return row;
      });

      return { success: true, data: updated };
    }
  );

  // 3. Price List Item Overrides (real DB persistence in clinical.billing_price_list_items)
  fastify.get(
    '/api/v1/partner/billing/rate-cards/price-lists/:id/items',
    { preHandler: [authenticate, requirePermission('billing:invoices', 'read')] },
    async (request) => {
      const { id } = request.params as { id: string };
      if (!UUID_REGEX.test(id)) {
        throw new AppError({ code: ErrorCode.VALIDATION_ERROR, statusCode: 400, message: 'Invalid price list UUID.' });
      }
      const query = (request.query || {}) as { branchId?: string };
      const rows = await withSecurityContext(getDatabase(), request.session, async (tx) => {
        const [pl] = await tx
          .select({ id: billingPriceLists.id })
          .from(billingPriceLists)
          .where(and(eq(billingPriceLists.tenantId, request.session.tenantId), eq(billingPriceLists.id, id)))
          .limit(1);
        if (!pl) {
          throw new AppError({ code: ErrorCode.NOT_FOUND, statusCode: 404, message: 'Price list not found.' });
        }
        const items = await tx
          .select({
            id: billingPriceListItems.id,
            priceListId: billingPriceListItems.priceListId,
            branchId: billingPriceListItems.branchId,
            serviceCatalogId: billingPriceListItems.serviceCatalogId,
            serviceCode: billingServiceCatalog.serviceCode,
            serviceName: billingServiceCatalog.serviceName,
            category: billingServiceCatalog.category,
            hsnSacCode: billingServiceCatalog.hsnSacCode,
            basePrice: billingServiceCatalog.basePrice,
            unitPrice: billingPriceListItems.unitPrice,
            emergencySurchargePct: billingPriceListItems.emergencySurchargePct,
            nightSurchargePct: billingPriceListItems.nightSurchargePct,
            discountCapPct: billingPriceListItems.discountCapPct,
            copayPct: billingPriceListItems.copayPct,
            discountAllowed: billingPriceListItems.discountAllowed,
            effectiveFrom: billingPriceListItems.effectiveFrom,
            effectiveTo: billingPriceListItems.effectiveTo
          })
          .from(billingPriceListItems)
          .innerJoin(billingServiceCatalog, eq(billingPriceListItems.serviceCatalogId, billingServiceCatalog.id))
          .where(and(eq(billingPriceListItems.tenantId, request.session.tenantId), eq(billingPriceListItems.priceListId, id)));
        return query.branchId
          ? items.filter((it: any) => !it.branchId || it.branchId === query.branchId)
          : items;
      });
      return { success: true, data: rows };
    }
  );

  fastify.post(
    '/api/v1/partner/billing/rate-cards/price-lists/:id/items',
    { preHandler: [authenticate, requirePermission('billing:invoices', 'update')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!UUID_REGEX.test(id)) {
        throw new AppError({ code: ErrorCode.VALIDATION_ERROR, statusCode: 400, message: 'Invalid price list UUID.' });
      }
      const rawBody = request.body as Record<string, unknown>;
      const normalized = Array.isArray(rawBody?.['items']) ? rawBody : { items: [rawBody] };
      const parsed = BulkPriceListItemsSchema.safeParse(normalized);
      if (!parsed.success) {
        throw new AppError({
          code: ErrorCode.VALIDATION_ERROR,
          statusCode: 400,
          message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
        });
      }

      const saved = await withSecurityContext(getDatabase(), request.session, async (tx) => {
        const [pl] = await tx
          .select()
          .from(billingPriceLists)
          .where(and(eq(billingPriceLists.tenantId, request.session.tenantId), eq(billingPriceLists.id, id)))
          .limit(1);
        if (!pl) {
          throw new AppError({ code: ErrorCode.NOT_FOUND, statusCode: 404, message: 'Price list not found.' });
        }

        const results: any[] = [];
        const now = new Date();
        for (const item of parsed.data.items) {
          const [svc] = await tx
            .select({ id: billingServiceCatalog.id })
            .from(billingServiceCatalog)
            .where(and(eq(billingServiceCatalog.tenantId, request.session.tenantId), eq(billingServiceCatalog.id, item.serviceCatalogId)))
            .limit(1);
          if (!svc) {
            throw new AppError({
              code: ErrorCode.NOT_FOUND,
              statusCode: 404,
              message: `serviceCatalogId ${item.serviceCatalogId} not found for tenant.`
            });
          }

          const existingRows = await tx
            .select()
            .from(billingPriceListItems)
            .where(
              and(
                eq(billingPriceListItems.tenantId, request.session.tenantId),
                eq(billingPriceListItems.priceListId, id),
                eq(billingPriceListItems.serviceCatalogId, item.serviceCatalogId)
              )
            );
          const match = existingRows.find((r: any) => (r.branchId || null) === (item.branchId || null));

          if (match) {
            const [updated] = await tx
              .update(billingPriceListItems)
              .set({
                unitPrice: item.unitPrice.toFixed(2),
                emergencySurchargePct: item.emergencySurchargePct.toFixed(2),
                nightSurchargePct: item.nightSurchargePct.toFixed(2),
                discountCapPct: item.discountCapPct !== undefined && item.discountCapPct !== null ? item.discountCapPct.toFixed(2) : null,
                copayPct: item.copayPct !== undefined && item.copayPct !== null ? item.copayPct.toFixed(2) : null,
                discountAllowed: item.discountEligible,
                effectiveFrom: item.effectiveFrom ? new Date(item.effectiveFrom) : match.effectiveFrom,
                effectiveTo: item.effectiveTo !== undefined ? (item.effectiveTo ? new Date(item.effectiveTo) : null) : match.effectiveTo,
                updatedAt: now
              } as any)
              .where(eq(billingPriceListItems.id, match.id))
              .returning();
            results.push(updated);
          } else {
            const [created] = await tx
              .insert(billingPriceListItems)
              .values({
                id: crypto.randomUUID(),
                tenantId: request.session.tenantId,
                priceListId: id,
                branchId: item.branchId || null,
                serviceCatalogId: item.serviceCatalogId,
                unitPrice: item.unitPrice.toFixed(2),
                emergencySurchargePct: item.emergencySurchargePct.toFixed(2),
                nightSurchargePct: item.nightSurchargePct.toFixed(2),
                discountCapPct: item.discountCapPct !== undefined && item.discountCapPct !== null ? item.discountCapPct.toFixed(2) : null,
                copayPct: item.copayPct !== undefined && item.copayPct !== null ? item.copayPct.toFixed(2) : null,
                discountAllowed: item.discountEligible,
                effectiveFrom: item.effectiveFrom ? new Date(item.effectiveFrom) : now,
                effectiveTo: item.effectiveTo ? new Date(item.effectiveTo) : null,
                createdAt: now,
                updatedAt: now
              } as any)
              .returning();
            results.push(created);
          }
        }
        return results;
      });

      return reply.status(201).send({ success: true, data: saved });
    }
  );

  fastify.delete(
    '/api/v1/partner/billing/rate-cards/price-lists/:id/items/:itemId',
    { preHandler: [authenticate, requirePermission('billing:invoices', 'update')] },
    async (request) => {
      const { id, itemId } = request.params as { id: string; itemId: string };
      if (!UUID_REGEX.test(id) || !UUID_REGEX.test(itemId)) {
        throw new AppError({ code: ErrorCode.VALIDATION_ERROR, statusCode: 400, message: 'Invalid UUID parameter.' });
      }
      const deleted = await withSecurityContext(getDatabase(), request.session, (tx) =>
        tx
          .delete(billingPriceListItems)
          .where(
            and(
              eq(billingPriceListItems.tenantId, request.session.tenantId),
              eq(billingPriceListItems.priceListId, id),
              eq(billingPriceListItems.id, itemId)
            )
          )
          .returning()
      );
      if (!deleted[0]) {
        throw new AppError({ code: ErrorCode.NOT_FOUND, statusCode: 404, message: 'Price list item override not found.' });
      }
      return { success: true, data: deleted[0] };
    }
  );

  // 3b. Clone Rate Card to Another City / Branch (with multiplier inheritance)
  fastify.post(
    '/api/v1/partner/billing/rate-cards/price-lists/:id/clone',
    { preHandler: [authenticate, requirePermission('billing:invoices', 'create')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!UUID_REGEX.test(id)) {
        throw new AppError({ code: ErrorCode.VALIDATION_ERROR, statusCode: 400, message: 'Invalid source price list UUID.' });
      }
      const parsed = ClonePriceListSchema.safeParse(request.body || {});
      if (!parsed.success) {
        throw new AppError({
          code: ErrorCode.VALIDATION_ERROR,
          statusCode: 400,
          message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
        });
      }
      const data = parsed.data;
      const mult = Number(data.multiplierPct || 0);
      const factor = 1 + mult / 100;

      const result = await withSecurityContext(getDatabase(), request.session, async (tx) => {
        const [src] = await tx
          .select()
          .from(billingPriceLists)
          .where(and(eq(billingPriceLists.tenantId, request.session.tenantId), eq(billingPriceLists.id, id)))
          .limit(1);
        if (!src) {
          throw new AppError({ code: ErrorCode.NOT_FOUND, statusCode: 404, message: 'Source price list not found.' });
        }

        const now = new Date();
        const newListId = crypto.randomUUID();
        const [clonedList] = await tx
          .insert(billingPriceLists)
          .values({
            id: newListId,
            tenantId: request.session.tenantId,
            partnerId: src.partnerId,
            organizationId: src.organizationId,
            branchId: data.branchId ?? null,
            priceListCode: (data.priceListCode || `${src.priceListCode}-${data.cityCode || 'CLONE'}-${Date.now().toString(36).slice(-4)}`).toUpperCase(),
            name: data.name,
            currency: src.currency,
            payerCategory: (data.payerCategory || (src as any).payerCategory || 'SELF_PAY').toUpperCase(),
            cityCode: data.cityCode ? data.cityCode.toUpperCase() : null,
            stateCode: data.stateCode ? data.stateCode.padStart(2, '0') : null,
            priority: Number((src as any).priority || 100),
            multiplierPct: mult.toFixed(2),
            parentPriceListId: src.id,
            isDefault: Boolean(data.isDefault),
            status: 'DRAFT',
            version: 1,
            effectiveFrom: now,
            metadata: {
              clonedFromPriceListId: src.id,
              clonedFromCode: src.priceListCode,
              inheritedMultiplierPct: mult
            }
          } as any)
          .returning();

        const srcItems = await tx
          .select()
          .from(billingPriceListItems)
          .where(and(eq(billingPriceListItems.tenantId, request.session.tenantId), eq(billingPriceListItems.priceListId, src.id)));

        let clonedItemsCount = 0;
        for (const item of srcItems) {
          const adjustedUnitPrice = Math.max(0, Math.round(Number(item.unitPrice) * factor * 100) / 100);
          await tx.insert(billingPriceListItems).values({
            id: crypto.randomUUID(),
            tenantId: request.session.tenantId,
            priceListId: newListId,
            branchId: data.branchId ?? null,
            serviceCatalogId: item.serviceCatalogId,
            unitPrice: adjustedUnitPrice.toFixed(2),
            discountAllowed: item.discountAllowed,
            emergencySurchargePct: item.emergencySurchargePct,
            nightSurchargePct: item.nightSurchargePct,
            discountCapPct: item.discountCapPct,
            copayPct: item.copayPct,
            effectiveFrom: now,
            effectiveTo: item.effectiveTo,
            createdAt: now,
            updatedAt: now
          } as any);
          clonedItemsCount++;
        }

        return { priceList: clonedList, clonedItemsCount, multiplierAppliedPct: mult };
      });

      return reply.status(201).send({ success: true, data: result });
    }
  );

  // 3c. Bulk CSV Rate Card Import (strict validation, honest unmatched/error report)
  fastify.post(
    '/api/v1/partner/billing/rate-cards/price-lists/:id/import-csv',
    { preHandler: [authenticate, requirePermission('billing:invoices', 'update')] },
    async (request) => {
      const { id } = request.params as { id: string };
      if (!UUID_REGEX.test(id)) {
        throw new AppError({ code: ErrorCode.VALIDATION_ERROR, statusCode: 400, message: 'Invalid price list UUID.' });
      }
      const parsed = ImportCsvPriceListSchema.safeParse(request.body || {});
      if (!parsed.success) {
        throw new AppError({
          code: ErrorCode.VALIDATION_ERROR,
          statusCode: 400,
          message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
        });
      }

      const lines = parsed.data.csvText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) {
        throw new AppError({
          code: ErrorCode.VALIDATION_ERROR,
          statusCode: 400,
          message: 'CSV must include header row (serviceCode,unitPrice,...) and at least one data row.'
        });
      }

      const header = (lines[0] || '').split(',').map((h) => h.trim().toLowerCase());
      const codeIdx = header.indexOf('servicecode');
      const priceIdx = header.indexOf('unitprice');
      if (codeIdx === -1 || priceIdx === -1) {
        throw new AppError({
          code: ErrorCode.VALIDATION_ERROR,
          statusCode: 400,
          message: 'CSV header must contain serviceCode and unitPrice columns.'
        });
      }
      const emergIdx = header.indexOf('emergencysurchargepct');
      const nightIdx = header.indexOf('nightsurchargepct');
      const discIdx = header.indexOf('discountcappct');
      const copayIdx = header.indexOf('copaypct');

      const summary = await withSecurityContext(getDatabase(), request.session, async (tx) => {
        const [pl] = await tx
          .select()
          .from(billingPriceLists)
          .where(and(eq(billingPriceLists.tenantId, request.session.tenantId), eq(billingPriceLists.id, id)))
          .limit(1);
        if (!pl) {
          throw new AppError({ code: ErrorCode.NOT_FOUND, statusCode: 404, message: 'Price list not found.' });
        }

        const catalogRows = await tx
          .select({ id: billingServiceCatalog.id, serviceCode: billingServiceCatalog.serviceCode })
          .from(billingServiceCatalog)
          .where(eq(billingServiceCatalog.tenantId, request.session.tenantId));
        const catalogByCode = new Map<string, string>();
        for (const c of catalogRows) {
          catalogByCode.set(String(c.serviceCode).toUpperCase(), c.id);
        }

        const existingItems = await tx
          .select()
          .from(billingPriceListItems)
          .where(and(eq(billingPriceListItems.tenantId, request.session.tenantId), eq(billingPriceListItems.priceListId, id)));

        const targetBranch = parsed.data.branchId ?? null;
        const now = new Date();
        let inserted = 0;
        let updated = 0;
        const unmatched: string[] = [];
        const errors: Array<{ row: number; reason: string }> = [];

        for (let r = 1; r < lines.length; r++) {
          const cols = (lines[r] || '').split(',').map((c) => c.trim());
          const serviceCode = String(cols[codeIdx] || '').toUpperCase();
          const unitPrice = Number(cols[priceIdx]);
          if (!serviceCode || !Number.isFinite(unitPrice) || unitPrice < 0) {
            errors.push({ row: r + 1, reason: `Invalid serviceCode or negative/non-numeric unitPrice` });
            continue;
          }
          const catalogId = catalogByCode.get(serviceCode);
          if (!catalogId) {
            unmatched.push(serviceCode);
            continue;
          }
          const emerg = emergIdx >= 0 && cols[emergIdx] !== '' ? Math.max(0, Number(cols[emergIdx])) : 0;
          const night = nightIdx >= 0 && cols[nightIdx] !== '' ? Math.max(0, Number(cols[nightIdx])) : 0;
          const discCap = discIdx >= 0 && cols[discIdx] !== '' && Number.isFinite(Number(cols[discIdx])) ? Number(cols[discIdx]) : null;
          const copay = copayIdx >= 0 && cols[copayIdx] !== '' && Number.isFinite(Number(cols[copayIdx])) ? Number(cols[copayIdx]) : null;

          const existing = existingItems.find(
            (it: any) => it.serviceCatalogId === catalogId && (it.branchId || null) === targetBranch
          );
          if (existing) {
            await tx
              .update(billingPriceListItems)
              .set({
                unitPrice: unitPrice.toFixed(2),
                emergencySurchargePct: Number.isFinite(emerg) ? emerg.toFixed(2) : '0.00',
                nightSurchargePct: Number.isFinite(night) ? night.toFixed(2) : '0.00',
                discountCapPct: discCap !== null ? discCap.toFixed(2) : null,
                copayPct: copay !== null ? copay.toFixed(2) : null,
                updatedAt: now
              } as any)
              .where(eq(billingPriceListItems.id, existing.id));
            updated++;
          } else {
            await tx.insert(billingPriceListItems).values({
              id: crypto.randomUUID(),
              tenantId: request.session.tenantId,
              priceListId: id,
              branchId: targetBranch,
              serviceCatalogId: catalogId,
              unitPrice: unitPrice.toFixed(2),
              discountAllowed: true,
              emergencySurchargePct: Number.isFinite(emerg) ? emerg.toFixed(2) : '0.00',
              nightSurchargePct: Number.isFinite(night) ? night.toFixed(2) : '0.00',
              discountCapPct: discCap !== null ? discCap.toFixed(2) : null,
              copayPct: copay !== null ? copay.toFixed(2) : null,
              effectiveFrom: now,
              createdAt: now,
              updatedAt: now
            } as any);
            inserted++;
          }
        }

        return { inserted, updated, unmatched, errors, totalRows: lines.length - 1 };
      });

      return { success: true, data: summary };
    }
  );

  // 3d. Maker-Checker Rate Card Approval & Activation
  fastify.post(
    '/api/v1/partner/billing/rate-cards/price-lists/:id/approve',
    {
      preHandler: [
        authenticate,
        requirePermission('billing:invoices', 'update'),
        requireRoles('SUPER_ADMIN', 'COMPANY_ADMIN', 'HOSPITAL_DIRECTOR', 'HOSPITAL_ADMIN', 'CLINIC_ADMIN', 'CHIEF_FINANCIAL_OFFICER', 'PARTNER_ADMIN')
      ]
    },
    async (request) => {
      const { id } = request.params as { id: string };
      if (!UUID_REGEX.test(id)) {
        throw new AppError({ code: ErrorCode.VALIDATION_ERROR, statusCode: 400, message: 'Invalid price list UUID.' });
      }
      const updated = await withSecurityContext(getDatabase(), request.session, async (tx) => {
        const [existing] = await tx
          .select()
          .from(billingPriceLists)
          .where(and(eq(billingPriceLists.tenantId, request.session.tenantId), eq(billingPriceLists.id, id)))
          .limit(1);
        if (!existing) {
          throw new AppError({ code: ErrorCode.NOT_FOUND, statusCode: 404, message: 'Price list not found.' });
        }
        const [row] = await tx
          .update(billingPriceLists)
          .set({
            status: 'ACTIVE',
            approvedBy: request.session.userId,
            approvedAt: new Date(),
            version: Number((existing as any).version || 1) + 1,
            updatedAt: new Date()
          } as any)
          .where(eq(billingPriceLists.id, existing.id))
          .returning();
        return row;
      });
      return { success: true, data: updated };
    }
  );

  // 4. Authoritative Server-Side Quote Resolver
  fastify.post(
    '/api/v1/partner/billing/rate-cards/resolve-quote',
    { preHandler: [authenticate, requirePermission('billing:invoices', 'read')] },
    async (request) => {
      const parsed = ResolveQuoteSchema.safeParse(request.body || {});
      if (!parsed.success) {
        throw new AppError({
          code: ErrorCode.VALIDATION_ERROR,
          statusCode: 400,
          message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
        });
      }
      const quote = await withSecurityContext(getDatabase(), request.session, (tx) =>
        priceResolutionEngine.resolveQuote(
          {
            tenantId: request.session.tenantId,
            branchId: parsed.data.branchId ?? request.session.branchId ?? null,
            ...parsed.data
          },
          tx
        )
      );
      return { success: true, data: quote };
    }
  );

  // 5. Versioned Partner & Branch Terms & Conditions Engine
  fastify.get(
    '/api/v1/partner/terms-policies',
    { preHandler: [authenticate, requirePermission('billing:invoices', 'read')] },
    async (request) => {
      const query = (request.query || {}) as { branchId?: string };
      const data = await withSecurityContext(getDatabase(), request.session, (tx) =>
        termsPolicyEngine.listPolicies(request.session.tenantId, query.branchId || null, tx)
      );
      return { success: true, data };
    }
  );

  fastify.get(
    '/api/v1/partner/terms-policies/effective',
    { preHandler: [authenticate, requirePermission('billing:invoices', 'read')] },
    async (request) => {
      const query = (request.query || {}) as { branchId?: string; policyScope?: string };
      const scopeParsed = POLICY_SCOPE_ENUM.safeParse((query.policyScope || 'GLOBAL').toUpperCase());
      if (!scopeParsed.success) {
        throw new AppError({ code: ErrorCode.VALIDATION_ERROR, statusCode: 400, message: 'Invalid policyScope.' });
      }
      const data = await withSecurityContext(getDatabase(), request.session, (tx) =>
        termsPolicyEngine.getEffectivePolicy(
          {
            tenantId: request.session.tenantId,
            branchId: query.branchId || request.session.branchId || null,
            policyScope: scopeParsed.data as PolicyScope
          },
          tx
        )
      );
      return { success: true, data };
    }
  );

  fastify.post(
    '/api/v1/partner/terms-policies/publish',
    { preHandler: [authenticate, requirePermission('billing:invoices', 'update')] },
    async (request, reply) => {
      const parsed = PublishTermsSchema.safeParse(request.body || {});
      if (!parsed.success) {
        throw new AppError({
          code: ErrorCode.VALIDATION_ERROR,
          statusCode: 400,
          message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
        });
      }
      const result = await withSecurityContext(getDatabase(), request.session, (tx) =>
        termsPolicyEngine.publishVersion(
          {
            tenantId: request.session.tenantId,
            branchId: parsed.data.branchId ?? null,
            policyScope: parsed.data.policyScope as PolicyScope,
            title: parsed.data.title,
            contentMarkdown: parsed.data.contentMarkdown,
            rulesJson: parsed.data.rulesJson,
            effectiveFrom: parsed.data.effectiveFrom,
            effectiveTo: parsed.data.effectiveTo ?? null
          },
          request.session,
          tx
        )
      );
      return reply.status(201).send({ success: true, data: result });
    }
  );

  fastify.post(
    '/api/v1/partner/terms-policies/accept',
    { preHandler: [authenticate] },
    async (request, reply) => {
      const parsed = AcceptTermsSchema.safeParse(request.body || {});
      if (!parsed.success) {
        throw new AppError({
          code: ErrorCode.VALIDATION_ERROR,
          statusCode: 400,
          message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
        });
      }
      const record = await withSecurityContext(getDatabase(), request.session, (tx) =>
        termsPolicyEngine.recordAcceptance(
          {
            tenantId: request.session.tenantId,
            branchId: parsed.data.branchId ?? request.session.branchId ?? null,
            patientId: parsed.data.patientId ?? null,
            referenceType: parsed.data.referenceType,
            referenceId: parsed.data.referenceId,
            termsVersionId: parsed.data.termsVersionId,
            contentSha256: parsed.data.contentSha256,
            ipAddress: request.ip || null,
            userAgent: typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'] : null,
            channel: parsed.data.channel
          },
          tx
        )
      );
      return reply.status(201).send({ success: true, data: record });
    }
  );

  // 6. Public Read-Only Partner Rates & Terms Transparency Endpoint (Fail-Closed 404 on unknown slug!)
  fastify.get('/api/v1/public/partners/:slug/rates-and-terms', async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const cleanSlug = String(slug || '').trim().toLowerCase();
    if (!cleanSlug || cleanSlug.length > 120) {
      return reply.status(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid partner slug.' } });
    }

    const db = getDatabase();
    let matchedTenantId: string | null = null;
    let partnerName = '';
    let partnerType = 'HEALTHCARE';

    const [tRow] = await db.select().from(tenants).where(eq(tenants.slug, cleanSlug)).limit(1);
    if (tRow) {
      matchedTenantId = tRow.id;
      partnerName = tRow.name;
    } else {
      const [pRow] = await db
        .select()
        .from(operationalPartners)
        .where(eq(operationalPartners.partnerCode, cleanSlug.toUpperCase()))
        .limit(1);
      if (pRow) {
        matchedTenantId = pRow.tenantId;
        partnerName = pRow.legalBusinessName;
        partnerType = pRow.partnerType;
      }
    }

    if (!matchedTenantId) {
      return reply.status(404).send({
        success: false,
        error: { code: 'PARTNER_NOT_FOUND', message: 'No verified partner exists for the requested slug.' }
      });
    }

    const branchQuery = ((request.query || {}) as { branchId?: string }).branchId;

    const payload = await withSecurityContext(
      db,
      { tenantId: matchedTenantId, isSuperAdmin: false, userId: 'public-rates-view' } as any,
      async (tx) => {
        const facilities = await tx
          .select({
            id: operationalFacilities.id,
            facilityName: operationalFacilities.facilityName,
            city: operationalFacilities.addressCity,
            state: operationalFacilities.addressState,
            stateCode: operationalFacilities.stateCode,
            cityTier: operationalFacilities.cityTier,
            gstin: operationalFacilities.gstin,
            defaultCurrency: operationalFacilities.defaultCurrency,
            defaultPriceListId: operationalFacilities.defaultPriceListId,
            nablAccredited: operationalFacilities.nablAccredited,
            nablCertNumber: operationalFacilities.nablCertNumber,
            drugLicense20b: operationalFacilities.drugLicense20b,
            aerbLicenseNumber: operationalFacilities.aerbLicenseNumber,
            pcpndtRegNumber: operationalFacilities.pcpndtRegNumber,
            offersUltrasound: operationalFacilities.offersUltrasound
          })
          .from(operationalFacilities)
          .where(eq(operationalFacilities.tenantId, matchedTenantId!));

        const targetBranch = branchQuery ? facilities.find((f: any) => f.id === branchQuery) : facilities[0] || null;

        const priceLists = await tx
          .select({
            id: billingPriceLists.id,
            priceListCode: billingPriceLists.priceListCode,
            name: billingPriceLists.name,
            currency: billingPriceLists.currency,
            payerCategory: billingPriceLists.payerCategory,
            cityCode: billingPriceLists.cityCode,
            stateCode: billingPriceLists.stateCode,
            branchId: billingPriceLists.branchId,
            isDefault: billingPriceLists.isDefault
          })
          .from(billingPriceLists)
          .where(and(eq(billingPriceLists.tenantId, matchedTenantId!), eq(billingPriceLists.status, 'ACTIVE')));

        const fees = await tx
          .select({
            id: consultationFeeMatrices.id,
            branchId: consultationFeeMatrices.branchId,
            specialtyCode: consultationFeeMatrices.specialtyCode,
            consultationType: consultationFeeMatrices.consultationType,
            currency: consultationFeeMatrices.currency,
            baseFeeAmount: consultationFeeMatrices.baseFeeAmount,
            followUpFeeAmount: consultationFeeMatrices.followUpFeeAmount,
            emergencyFeeAmount: consultationFeeMatrices.emergencyFeeAmount,
            teleconsultFeeAmount: consultationFeeMatrices.teleconsultFeeAmount,
            followUpValidityDays: consultationFeeMatrices.followUpValidityDays
          })
          .from(consultationFeeMatrices)
          .where(and(eq(consultationFeeMatrices.tenantId, matchedTenantId!), eq(consultationFeeMatrices.status, 'ACTIVE')));

        const labTests = await tx
          .select({
            id: investigationCatalog.id,
            testCode: investigationCatalog.testCode,
            testName: investigationCatalog.testName,
            basePrice: investigationCatalog.basePrice,
            isNablScope: investigationCatalog.isNablScope,
            turnaroundTargetHours: investigationCatalog.turnaroundTargetHours
          })
          .from(investigationCatalog)
          .where(and(eq(investigationCatalog.tenantId, matchedTenantId!), eq(investigationCatalog.status, 'ACTIVE')))
          .limit(100);

        const radProcedures = await tx
          .select({
            id: radiologyProcedureCatalog.id,
            branchId: radiologyProcedureCatalog.branchId,
            procedureCode: radiologyProcedureCatalog.procedureCode,
            procedureName: radiologyProcedureCatalog.procedureName,
            modality: radiologyProcedureCatalog.modalityType,
            baseTariff: radiologyProcedureCatalog.priceAmount,
            contrastAddonAmount: radiologyProcedureCatalog.contrastAddonAmount,
            statSurchargeAmount: radiologyProcedureCatalog.statSurchargeAmount,
            filmHardcopyAmount: radiologyProcedureCatalog.filmHardcopyAmount
          })
          .from(radiologyProcedureCatalog)
          .where(eq(radiologyProcedureCatalog.tenantId, matchedTenantId!))
          .limit(100);

        const policies = await termsPolicyEngine.listPolicies(matchedTenantId!, targetBranch?.id || null, tx);
        const publishedTerms = policies
          .filter((p: any) => p.activeVersion)
          .map((p: any) => ({
            policyId: p.id,
            policyScope: p.policyScope,
            branchId: p.branchId,
            title: p.title,
            versionId: p.activeVersion.id,
            versionNumber: p.activeVersion.versionNumber,
            contentMarkdown: p.activeVersion.contentMarkdown,
            contentSha256: p.activeVersion.contentSha256,
            rules: p.activeVersion.rulesJson,
            effectiveFrom: p.activeVersion.effectiveFrom,
            publishedAt: p.activeVersion.publishedAt
          }));

        return {
          partner: { slug: cleanSlug, name: partnerName, partnerType },
          branches: facilities,
          priceLists,
          consultationFees: targetBranch ? fees.filter((f: any) => !f.branchId || f.branchId === targetBranch.id) : fees,
          labTests,
          radiologyProcedures: targetBranch ? radProcedures.filter((r: any) => !r.branchId || r.branchId === targetBranch.id) : radProcedures,
          publishedTerms
        };
      }
    );

    return reply.send({ success: true, data: payload });
  });
};
