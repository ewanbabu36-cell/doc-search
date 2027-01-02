import {
  getDatabase,
  operationalFacilities,
  billingServiceCatalog,
  billingPriceLists,
  billingPriceListItems,
  consultationFeeMatrices,
  investigationCatalog,
  radiologyProcedureCatalog,
  medicationCatalog,
  pharmacyBatches,
  encounters,
  eq,
  and,
  desc
} from '@docsearch/database';
import { AppError, ErrorCode } from '@docsearch/shared-core';
import { termsPolicyEngine, type PolicyScope } from './TermsPolicyEngine.js';

/**
 * Complete 36 Indian States & Union Territories GST State Code Registry (CBIC Official Codes).
 */
export const INDIAN_GST_STATE_CODES: Record<string, string> = {
  '01': 'Jammu and Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh'
};

export function resolveIndianStateCode(input?: string | null, gstin?: string | null): string | null {
  if (gstin && /^\d{2}[A-Z0-9]{13}$/i.test(gstin.trim())) {
    const code = gstin.trim().slice(0, 2);
    if (INDIAN_GST_STATE_CODES[code]) return code;
  }
  if (!input) return null;
  const trimmed = input.trim();
  if (/^\d{1,2}$/.test(trimmed)) {
    const padded = trimmed.padStart(2, '0');
    if (INDIAN_GST_STATE_CODES[padded]) return padded;
  }
  const lower = trimmed.toLowerCase();
  for (const [code, name] of Object.entries(INDIAN_GST_STATE_CODES)) {
    if (name.toLowerCase() === lower || name.toLowerCase().includes(lower) || lower.includes(name.toLowerCase())) {
      return code;
    }
  }
  // Common abbreviations
  const abbr: Record<string, string> = {
    dl: '07', mh: '27', br: '10', up: '09', ka: '29', tn: '33', gj: '24', rj: '08',
    wb: '19', ts: '36', tg: '36', ap: '37', kl: '32', mp: '23', hr: '06', pb: '03',
    jh: '20', od: '21', or: '21', cg: '22', as: '18', uk: '05', ua: '05', hp: '02', jk: '01', ga: '30'
  };
  return abbr[lower] || null;
}

export type QuoteDomain = 'CONSULTATION' | 'LAB' | 'RADIOLOGY' | 'PHARMACY' | 'IPD_BED' | 'COSMETIC' | 'PROCEDURE' | 'GENERAL';

export interface ResolveQuoteInput {
  tenantId: string;
  branchId?: string | null | undefined;
  priceListId?: string | null | undefined;
  payerCategory?: string | undefined; // SELF_PAY, CORPORATE_TPA, GOVT_PMJAY, STAFF_CONCESSION
  domain: QuoteDomain;
  serviceCode?: string | undefined;
  serviceName?: string | undefined;
  doctorId?: string | null | undefined;
  specialtyCode?: string | null | undefined;
  patientId?: string | null | undefined;
  consultationType?: 'NEW_PATIENT' | 'FOLLOW_UP' | 'EMERGENCY' | 'TELECONSULTATION' | 'SECOND_OPINION' | undefined;
  quantity?: number | undefined;
  unitPriceOverride?: number | undefined; // Only used if authoritative internal catalog row is absent & explicitly supplied
  perDayRoomRate?: number | undefined;
  isIcuRoom?: boolean | undefined;
  isCosmetic?: boolean | undefined;
  isEmergency?: boolean | undefined;
  isNightShift?: boolean | undefined;
  requiresContrast?: boolean | undefined;
  includeFilm?: boolean | undefined;
  includeHomeCollection?: boolean | undefined;
  isGstInclusive?: boolean | undefined;
  gstRateOverride?: number | undefined;
  hsnSacCodeOverride?: string | undefined;
  buyerState?: string | null | undefined;
  buyerGstin?: string | null | undefined;
  atDate?: Date | undefined;
}

export interface GstBreakdown {
  taxableValue: number;
  gstRatePct: number;
  cgstRatePct: number;
  sgstRatePct: number;
  igstRatePct: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTaxAmount: number;
  lineTotal: number;
  isInterstate: boolean;
  supplierStateCode: string | null;
  placeOfSupplyStateCode: string | null;
  hsnSacCode: string;
  ruleApplied: string;
}

export interface ResolvedQuote {
  priceResolved: boolean;
  pricePending: boolean;
  currency: string;
  unitPrice: number | null;
  quantity: number;
  baseSubtotal: number;
  surchargeTotal: number;
  surcharges: Array<{ label: string; amount: number }>;
  discountCapPct: number | null;
  dpcoCeilingViolated: boolean;
  dpcoCeilingPrice: number | null;
  isFollowUpApplied: boolean;
  followUpValidityDays: number | null;
  tax: GstBreakdown | null;
  grandTotal: number | null;
  priceListId: string | null;
  priceListName: string | null;
  resolutionSource: string;
  termsVersionId: string | null;
  termsVersionNumber: number | null;
  termsContentSha256: string | null;
  nablScope: boolean | null;
  trace: string[];
}

const ICU_KEYWORDS = /\b(icu|ccu|iccu|nicu|picu|micu|sicu|hdu|intensive care|critical care)\b/i;

export function computeGstBreakdown(params: {
  domain: QuoteDomain;
  amount: number;
  quantity: number;
  serviceName?: string | undefined;
  isIcuRoom?: boolean | undefined;
  isCosmetic?: boolean | undefined;
  perDayRoomRate?: number | undefined;
  gstRateOverride?: number | null | undefined;
  hsnSacCode?: string | null | undefined;
  supplierStateCode?: string | null | undefined;
  buyerStateCode?: string | null | undefined;
  isGstInclusive?: boolean | undefined;
}): GstBreakdown {
  const supplierState = params.supplierStateCode || null;
  const posState = params.buyerStateCode || supplierState;
  const isInterstate = Boolean(supplierState && posState && supplierState !== posState);

  let gstRatePct = 0;
  let hsnSacCode = params.hsnSacCode || '999319';
  let ruleApplied = 'EXEMPT_HEALTHCARE_SAC_9993';

  if (params.gstRateOverride !== undefined && params.gstRateOverride !== null && Number.isFinite(params.gstRateOverride)) {
    gstRatePct = Math.max(0, Number(params.gstRateOverride));
    ruleApplied = 'EXPLICIT_ITEM_GST_RATE';
  } else if (params.isCosmetic || params.domain === 'COSMETIC') {
    gstRatePct = 18;
    hsnSacCode = params.hsnSacCode || '999319';
    ruleApplied = 'COSMETIC_AESTHETIC_TAXABLE_18PCT';
  } else if (params.domain === 'IPD_BED') {
    hsnSacCode = params.hsnSacCode || '999311';
    const isIcu = Boolean(params.isIcuRoom) || ICU_KEYWORDS.test(params.serviceName || '');
    const perDay = params.perDayRoomRate !== undefined
      ? Number(params.perDayRoomRate)
      : (params.quantity > 0 ? params.amount / params.quantity : params.amount);
    if (isIcu) {
      gstRatePct = 0;
      ruleApplied = 'GST_NOTIF_04_2022_ICU_EXEMPT';
    } else if (perDay > 5000) {
      gstRatePct = 5;
      ruleApplied = 'GST_NOTIF_04_2022_ROOM_ABOVE_5000_5PCT_NO_ITC';
    } else {
      gstRatePct = 0;
      ruleApplied = 'GST_NOTIF_04_2022_ROOM_UPTO_5000_EXEMPT';
    }
  } else if (params.domain === 'PHARMACY') {
    hsnSacCode = params.hsnSacCode || '3004';
    // Conservative explicit default when SKU lacks configured GST slab
    gstRatePct = 12;
    ruleApplied = 'PHARMACY_DEFAULT_HSN_3004_12PCT';
  } else if (params.domain === 'CONSULTATION') {
    hsnSacCode = params.hsnSacCode || '999312';
    gstRatePct = 0;
    ruleApplied = 'HEALTHCARE_CONSULTATION_EXEMPT_999312';
  } else if (params.domain === 'LAB') {
    hsnSacCode = params.hsnSacCode || '999316';
    gstRatePct = 0;
    ruleApplied = 'DIAGNOSTIC_PATHOLOGY_EXEMPT_999316';
  } else if (params.domain === 'RADIOLOGY') {
    hsnSacCode = params.hsnSacCode || '999315';
    gstRatePct = 0;
    ruleApplied = 'DIAGNOSTIC_RADIOLOGY_EXEMPT_999315';
  }

  let taxableValue = Math.round(params.amount * 100) / 100;
  let totalTaxAmount = 0;
  let lineTotal = taxableValue;

  if (gstRatePct > 0) {
    if (params.isGstInclusive) {
      taxableValue = Math.round((params.amount / (1 + gstRatePct / 100)) * 100) / 100;
      totalTaxAmount = Math.round((params.amount - taxableValue) * 100) / 100;
      lineTotal = Math.round(params.amount * 100) / 100;
    } else {
      totalTaxAmount = Math.round((taxableValue * gstRatePct) / 100 * 100) / 100;
      lineTotal = Math.round((taxableValue + totalTaxAmount) * 100) / 100;
    }
  }

  const cgstRatePct = isInterstate ? 0 : gstRatePct / 2;
  const sgstRatePct = isInterstate ? 0 : gstRatePct / 2;
  const igstRatePct = isInterstate ? gstRatePct : 0;

  const cgstAmount = isInterstate ? 0 : Math.round((totalTaxAmount / 2) * 100) / 100;
  const sgstAmount = isInterstate ? 0 : Math.round((totalTaxAmount - cgstAmount) * 100) / 100;
  const igstAmount = isInterstate ? totalTaxAmount : 0;

  return {
    taxableValue,
    gstRatePct,
    cgstRatePct,
    sgstRatePct,
    igstRatePct,
    cgstAmount,
    sgstAmount,
    igstAmount,
    totalTaxAmount,
    lineTotal,
    isInterstate,
    supplierStateCode: supplierState,
    placeOfSupplyStateCode: posState,
    hsnSacCode,
    ruleApplied
  };
}

export function assertDpcoCompliance(
  sellingUnitPrice: number,
  dpcoCeilingPrice: number | null | undefined,
  gstRatePct: number
): { violated: boolean; maxAllowedWithGst: number | null } {
  if (dpcoCeilingPrice === null || dpcoCeilingPrice === undefined || dpcoCeilingPrice <= 0) {
    return { violated: false, maxAllowedWithGst: null };
  }
  const maxAllowedWithGst = Math.round(dpcoCeilingPrice * (1 + Math.max(0, gstRatePct) / 100) * 100) / 100;
  return {
    violated: sellingUnitPrice > maxAllowedWithGst + 0.01,
    maxAllowedWithGst
  };
}

function mapDomainToPolicyScope(domain: QuoteDomain, consultationType?: string): PolicyScope {
  if (domain === 'CONSULTATION') {
    return consultationType === 'TELECONSULTATION' ? 'TELECONSULT' : 'OPD';
  }
  if (domain === 'LAB') return 'LAB';
  if (domain === 'RADIOLOGY') return 'RADIOLOGY';
  if (domain === 'PHARMACY') return 'PHARMACY';
  if (domain === 'IPD_BED') return 'IPD';
  return 'GLOBAL';
}

export class PriceResolutionEngine {
  /**
   * Authoritative Multi-City / Multi-Branch Effective Price, Surcharge, T&C, and GST Resolver.
   * Fail-closed: never fabricates fake ₹ amounts when no tariff is configured.
   */
  async resolveQuote(input: ResolveQuoteInput, dbClient: any = getDatabase()): Promise<ResolvedQuote> {
    const trace: string[] = [];
    const now = input.atDate || new Date();
    const qty = Math.max(0.01, Number(input.quantity ?? 1));
    const payerCategory = (input.payerCategory || 'SELF_PAY').toUpperCase();

    // 1. Load branch/facility geo, GSTIN, accreditation & default price list
    let facility: any = null;
    if (input.branchId) {
      const [fac] = await dbClient
        .select()
        .from(operationalFacilities)
        .where(and(eq(operationalFacilities.tenantId, input.tenantId), eq(operationalFacilities.id, input.branchId)))
        .limit(1);
      facility = fac || null;
      if (facility) trace.push(`branch:${facility.facilityCode}(${facility.addressCity || 'unknown'},state=${facility.stateCode || facility.addressState || 'unset'})`);
    }

    const currency = facility?.defaultCurrency || 'INR';
    const supplierStateCode = resolveIndianStateCode(facility?.stateCode || facility?.addressState, facility?.gstin);
    const buyerStateCode = resolveIndianStateCode(input.buyerState, input.buyerGstin) || supplierStateCode;

    // 2. Load effective Terms & Conditions policy (Branch override -> Tenant default -> Global)
    const policyScope = mapDomainToPolicyScope(input.domain, input.consultationType);
    const effectivePolicy = await termsPolicyEngine.getEffectivePolicy(
      { tenantId: input.tenantId, branchId: input.branchId || null, policyScope },
      dbClient
    );
    const rules = effectivePolicy?.rules || {};
    if (effectivePolicy) {
      trace.push(`terms:${effectivePolicy.resolutionSource}:v${effectivePolicy.versionNumber}(${effectivePolicy.contentSha256.slice(0, 8)})`);
    } else {
      trace.push('terms:NONE_PUBLISHED');
    }

    // 3. Resolve effective Price List (explicit -> branch default -> tenant default matching payer/city/state)
    let activePriceList: any = null;
    const allLists = await dbClient
      .select()
      .from(billingPriceLists)
      .where(and(eq(billingPriceLists.tenantId, input.tenantId), eq(billingPriceLists.status, 'ACTIVE')));

    const isEffective = (row: any) => {
      const fromOk = !row.effectiveFrom || new Date(row.effectiveFrom) <= now;
      const toOk = !row.effectiveTo || new Date(row.effectiveTo) >= now;
      return fromOk && toOk;
    };

    const validLists = allLists.filter(isEffective);
    if (input.priceListId) {
      activePriceList = validLists.find((l: any) => l.id === input.priceListId) || null;
    }
    if (!activePriceList && facility?.defaultPriceListId && payerCategory === 'SELF_PAY') {
      activePriceList = validLists.find((l: any) => l.id === facility.defaultPriceListId) || null;
    }
    if (!activePriceList) {
      const ranked = validLists
        .filter((l: any) => {
          const catMatch = String(l.payerCategory || 'SELF_PAY').toUpperCase() === payerCategory;
          const branchMatch = !l.branchId || l.branchId === input.branchId;
          const stateMatch = !l.stateCode || l.stateCode === supplierStateCode;
          return catMatch && branchMatch && stateMatch;
        })
        .sort((a: any, b: any) => {
          // Branch-specific before tenant-wide, then default flag, then lower priority number
          const aBr = a.branchId && a.branchId === input.branchId ? 0 : 1;
          const bBr = b.branchId && b.branchId === input.branchId ? 0 : 1;
          if (aBr !== bBr) return aBr - bBr;
          if (Boolean(a.isDefault) !== Boolean(b.isDefault)) return a.isDefault ? -1 : 1;
          return Number(a.priority || 100) - Number(b.priority || 100);
        });
      activePriceList = ranked[0] || null;
    }

    const listMultiplierPct = activePriceList
      ? Number(activePriceList.multiplierPct ?? (activePriceList.metadata as any)?.multiplierPct ?? 0)
      : 0;
    if (activePriceList) {
      trace.push(`price_list:${activePriceList.priceListCode}(mult=${listMultiplierPct}%)`);
    }

    // 4. Deterministic Price Lookup
    let unitPrice: number | null = null;
    let resolutionSource = 'UNRESOLVED';
    let discountCapPct: number | null = null;
    let hsnSacCode: string | null = input.hsnSacCodeOverride || null;
    let isCosmetic = Boolean(input.isCosmetic);
    let gstRateOverride: number | null = input.gstRateOverride !== undefined ? input.gstRateOverride : null;
    let dpcoCeilingPrice: number | null = null;
    let nablScope: boolean | null = null;
    let isFollowUpApplied = false;
    let followUpValidityDays: number | null = rules.followUpValidityDays ?? null;
    let contrastAddonAmount = 0;
    let statSurchargeAmount = 0;

    // 4A. Check billing_service_catalog + billing_price_list_items override first when serviceCode present
    if (input.serviceCode) {
      const catRows = await dbClient
        .select()
        .from(billingServiceCatalog)
        .where(and(eq(billingServiceCatalog.tenantId, input.tenantId), eq(billingServiceCatalog.serviceCode, input.serviceCode)));
      const catMatch =
        catRows.find((c: any) => input.branchId && c.branchId === input.branchId) ||
        catRows.find((c: any) => !c.branchId) ||
        catRows[0] ||
        null;

      if (catMatch) {
        hsnSacCode = hsnSacCode || catMatch.hsnSacCode || catMatch.taxCode || null;
        if (catMatch.isCosmetic) isCosmetic = true;
        if (gstRateOverride === null && catMatch.gstRateOverride !== null && catMatch.gstRateOverride !== undefined) {
          gstRateOverride = Number(catMatch.gstRateOverride);
        }

        if (activePriceList) {
          const itemRows = await dbClient
            .select()
            .from(billingPriceListItems)
            .where(
              and(
                eq(billingPriceListItems.tenantId, input.tenantId),
                eq(billingPriceListItems.priceListId, activePriceList.id),
                eq(billingPriceListItems.serviceCatalogId, catMatch.id)
              )
            );
          const validItems = itemRows.filter(isEffective);
          const override =
            validItems.find((i: any) => input.branchId && i.branchId === input.branchId) ||
            validItems.find((i: any) => !i.branchId) ||
            null;
          if (override) {
            unitPrice = Number(override.unitPrice);
            discountCapPct = override.discountCapPct !== null && override.discountCapPct !== undefined ? Number(override.discountCapPct) : null;
            resolutionSource = override.branchId ? 'PRICE_LIST_ITEM_BRANCH_OVERRIDE' : 'PRICE_LIST_ITEM_OVERRIDE';
            trace.push(`resolved:${resolutionSource}=${unitPrice}`);
          }
        }

        if (unitPrice === null && Number(catMatch.basePrice) > 0) {
          const base = Number(catMatch.basePrice);
          unitPrice = Math.round(base * (1 + listMultiplierPct / 100) * 100) / 100;
          resolutionSource = listMultiplierPct !== 0 ? 'CATALOG_BASE_WITH_MULTIPLIER' : (catMatch.branchId ? 'CATALOG_BRANCH_BASE' : 'CATALOG_TENANT_BASE');
          trace.push(`resolved:${resolutionSource}=${unitPrice}(base=${base})`);
        }
      }
    }

    // 4B. Domain-specific catalogs when service catalog didn't resolve price
    if (unitPrice === null && input.domain === 'CONSULTATION') {
      const matrices = await dbClient
        .select()
        .from(consultationFeeMatrices)
        .where(and(eq(consultationFeeMatrices.tenantId, input.tenantId), eq(consultationFeeMatrices.status, 'ACTIVE')));
      const validMatrices = matrices.filter((m: any) => {
        const effOk = !m.effectiveDate || new Date(m.effectiveDate) <= now;
        const expOk = !m.expiryDate || new Date(m.expiryDate) >= now;
        return effOk && expOk;
      });
      const matrix =
        validMatrices.find((m: any) => input.doctorId && m.doctorId === input.doctorId && input.branchId && m.branchId === input.branchId) ||
        validMatrices.find((m: any) => input.doctorId && m.doctorId === input.doctorId && !m.branchId) ||
        validMatrices.find((m: any) => input.specialtyCode && m.specialtyCode === input.specialtyCode && input.branchId && m.branchId === input.branchId) ||
        validMatrices.find((m: any) => input.specialtyCode && m.specialtyCode === input.specialtyCode && !m.branchId) ||
        validMatrices.find((m: any) => !m.doctorId && input.branchId && m.branchId === input.branchId) ||
        validMatrices.find((m: any) => !m.doctorId && !m.branchId) ||
        null;

      if (matrix) {
        followUpValidityDays = Number(matrix.followUpValidityDays ?? rules.followUpValidityDays ?? 14);
        let requestedType = input.consultationType || 'NEW_PATIENT';

        // Auto-detect valid follow-up window when patientId is supplied
        if (requestedType === 'NEW_PATIENT' && input.patientId && followUpValidityDays > 0) {
          try {
            const lastEnc = await dbClient
              .select({ createdAt: encounters.createdAt, status: encounters.status })
              .from(encounters)
              .where(and(eq(encounters.tenantId, input.tenantId), eq(encounters.patientId, input.patientId), eq(encounters.status, 'COMPLETED')))
              .orderBy(desc(encounters.createdAt))
              .limit(1);
            if (lastEnc[0]?.createdAt) {
              const daysSince = (now.getTime() - new Date(lastEnc[0].createdAt).getTime()) / (1000 * 60 * 60 * 24);
              if (daysSince <= followUpValidityDays) {
                requestedType = 'FOLLOW_UP';
                isFollowUpApplied = true;
                trace.push(`followup_window_matched:${Math.floor(daysSince)}d<=${followUpValidityDays}d`);
              }
            }
          } catch {
            // Non-blocking lookup
          }
        } else if (requestedType === 'FOLLOW_UP') {
          isFollowUpApplied = true;
        }

        const baseFee = Number(matrix.baseFeeAmount);
        if (requestedType === 'FOLLOW_UP' && matrix.followUpFeeAmount !== null && matrix.followUpFeeAmount !== undefined) {
          unitPrice = Number(matrix.followUpFeeAmount);
          resolutionSource = 'CONSULTATION_MATRIX_FOLLOW_UP';
        } else if (requestedType === 'TELECONSULTATION' && matrix.teleconsultFeeAmount !== null && matrix.teleconsultFeeAmount !== undefined) {
          unitPrice = Number(matrix.teleconsultFeeAmount);
          resolutionSource = 'CONSULTATION_MATRIX_TELECONSULT';
        } else if (requestedType === 'EMERGENCY' && matrix.emergencyFeeAmount !== null && matrix.emergencyFeeAmount !== undefined) {
          unitPrice = Number(matrix.emergencyFeeAmount);
          resolutionSource = 'CONSULTATION_MATRIX_EMERGENCY';
        } else {
          const mult = requestedType === 'EMERGENCY' ? Number(matrix.emergencySurgeMultiplier || 1) : 1;
          unitPrice = Math.round(baseFee * mult * (1 + listMultiplierPct / 100) * 100) / 100;
          resolutionSource = matrix.doctorId ? 'CONSULTATION_MATRIX_DOCTOR' : (matrix.branchId ? 'CONSULTATION_MATRIX_BRANCH' : 'CONSULTATION_MATRIX_ORG');
        }
        trace.push(`resolved:${resolutionSource}=${unitPrice}`);
      }
    } else if (input.domain === 'LAB' && input.serviceCode) {
      const labRows = await dbClient
        .select()
        .from(investigationCatalog)
        .where(and(eq(investigationCatalog.tenantId, input.tenantId), eq(investigationCatalog.testCode, input.serviceCode)));
      const labMatch =
        labRows.find((l: any) => input.branchId && l.branchId === input.branchId) ||
        labRows.find((l: any) => !l.branchId) ||
        labRows[0] ||
        null;
      if (labMatch) {
        nablScope = Boolean(facility?.nablAccredited && labMatch.isNablScope);
        hsnSacCode = hsnSacCode || labMatch.hsnSacCode || '999316';
        if (labMatch.basePrice !== null && labMatch.basePrice !== undefined) {
          unitPrice = Math.round(Number(labMatch.basePrice) * (1 + listMultiplierPct / 100) * 100) / 100;
          resolutionSource = labMatch.branchId ? 'LAB_CATALOG_BRANCH_PRICE' : 'LAB_CATALOG_TENANT_PRICE';
          trace.push(`resolved:${resolutionSource}=${unitPrice}`);
        }
      }
    } else if (input.domain === 'RADIOLOGY' && input.serviceCode) {
      const radRows = await dbClient
        .select()
        .from(radiologyProcedureCatalog)
        .where(and(eq(radiologyProcedureCatalog.tenantId, input.tenantId), eq(radiologyProcedureCatalog.procedureCode, input.serviceCode)));
      const radMatch =
        radRows.find((r: any) => input.branchId && r.branchId === input.branchId) ||
        radRows[0] ||
        null;
      if (radMatch) {
        hsnSacCode = hsnSacCode || radMatch.hsnSacCode || '999315';
        contrastAddonAmount = Number(radMatch.contrastAddonAmount || 0);
        statSurchargeAmount = Number(radMatch.statSurchargeAmount || 0);
        if (Number(radMatch.priceAmount) > 0) {
          unitPrice = Math.round(Number(radMatch.priceAmount) * (1 + listMultiplierPct / 100) * 100) / 100;
          resolutionSource = radMatch.branchId === input.branchId ? 'RADIOLOGY_BRANCH_TARIFF' : 'RADIOLOGY_TENANT_TARIFF';
          trace.push(`resolved:${resolutionSource}=${unitPrice}`);
        }
      }
    } else if (input.domain === 'PHARMACY' && input.serviceCode) {
      const medRows = await dbClient
        .select()
        .from(medicationCatalog)
        .where(and(eq(medicationCatalog.tenantId, input.tenantId), eq(medicationCatalog.medicationCode, input.serviceCode)))
        .limit(1);
      const med = medRows[0] || null;
      if (med) {
        hsnSacCode = hsnSacCode || med.hsnCode || '3004';
        if (gstRateOverride === null && med.gstRate !== null && med.gstRate !== undefined) {
          gstRateOverride = Number(med.gstRate);
        }
        if (med.dpcoCeilingPrice !== null && med.dpcoCeilingPrice !== undefined) {
          dpcoCeilingPrice = Number(med.dpcoCeilingPrice);
        }
        const batchRows = await dbClient
          .select()
          .from(pharmacyBatches)
          .where(and(eq(pharmacyBatches.tenantId, input.tenantId), eq(pharmacyBatches.medicationId, med.id)))
          .orderBy(desc(pharmacyBatches.createdAt));
        const activeBatch =
          batchRows.find((b: any) => input.branchId && b.branchId === input.branchId && b.status === 'ACTIVE' && b.mrp !== null) ||
          batchRows.find((b: any) => b.status === 'ACTIVE' && b.mrp !== null) ||
          null;
        if (activeBatch?.mrp !== null && activeBatch?.mrp !== undefined) {
          unitPrice = Number(activeBatch.mrp);
          if (gstRateOverride === null && activeBatch.gstRate !== null && activeBatch.gstRate !== undefined) {
            gstRateOverride = Number(activeBatch.gstRate);
          }
          resolutionSource = 'PHARMACY_BATCH_MRP';
        } else if (med.mrp !== null && med.mrp !== undefined) {
          unitPrice = Number(med.mrp);
          resolutionSource = 'PHARMACY_CATALOG_MRP';
        }
        if (unitPrice !== null) trace.push(`resolved:${resolutionSource}=${unitPrice}`);
      }
    }

    if (unitPrice === null && input.unitPriceOverride !== undefined && Number.isFinite(input.unitPriceOverride)) {
      unitPrice = Math.max(0, Number(input.unitPriceOverride));
      resolutionSource = 'CALLER_EXPLICIT_PRICE';
      trace.push(`resolved:${resolutionSource}=${unitPrice}`);
    }

    if (unitPrice === null) {
      return {
        priceResolved: false,
        pricePending: true,
        currency,
        unitPrice: null,
        quantity: qty,
        baseSubtotal: 0,
        surchargeTotal: 0,
        surcharges: [],
        discountCapPct,
        dpcoCeilingViolated: false,
        dpcoCeilingPrice,
        isFollowUpApplied,
        followUpValidityDays,
        tax: null,
        grandTotal: null,
        priceListId: activePriceList?.id || null,
        priceListName: activePriceList?.name || null,
        resolutionSource: 'UNRESOLVED_PRICE_PENDING',
        termsVersionId: effectivePolicy?.versionId || null,
        termsVersionNumber: effectivePolicy?.versionNumber || null,
        termsContentSha256: effectivePolicy?.contentSha256 || null,
        nablScope,
        trace
      };
    }

    const baseSubtotal = Math.round(unitPrice * qty * 100) / 100;
    const surcharges: Array<{ label: string; amount: number }> = [];

    if (input.isEmergency && (rules.emergencySurchargePct || 0) > 0 && resolutionSource !== 'CONSULTATION_MATRIX_EMERGENCY') {
      const amt = Math.round((baseSubtotal * Number(rules.emergencySurchargePct)) / 100 * 100) / 100;
      surcharges.push({ label: `Emergency Surcharge (${rules.emergencySurchargePct}%)`, amount: amt });
    }
    if (input.isNightShift && (rules.nightSurchargePct || 0) > 0) {
      const amt = Math.round((baseSubtotal * Number(rules.nightSurchargePct)) / 100 * 100) / 100;
      surcharges.push({ label: `Night Shift Surcharge (${rules.nightSurchargePct}%)`, amount: amt });
    }
    if (input.requiresContrast && input.domain === 'RADIOLOGY') {
      const amt = contrastAddonAmount > 0 ? contrastAddonAmount : Number(rules.radiologyContrastAddonDefault || 0);
      if (amt > 0) surcharges.push({ label: 'Contrast Media Add-On', amount: amt });
    }
    if (input.isEmergency && input.domain === 'RADIOLOGY' && statSurchargeAmount > 0) {
      surcharges.push({ label: 'STAT Priority Reporting Surcharge', amount: statSurchargeAmount });
    }
    if (input.includeFilm && input.domain === 'RADIOLOGY' && (rules.radiologyFilmFee || 0) > 0) {
      surcharges.push({ label: 'Film / Hardcopy Fee', amount: Number(rules.radiologyFilmFee) });
    }
    if (input.includeHomeCollection && input.domain === 'LAB' && (rules.labHomeCollectionFee || 0) > 0) {
      const freeThreshold = Number(rules.labFreeHomeCollectionAbove || 0);
      if (freeThreshold <= 0 || baseSubtotal < freeThreshold) {
        surcharges.push({ label: 'Home Collection Fee', amount: Number(rules.labHomeCollectionFee) });
      } else {
        trace.push(`home_collection_waived:subtotal>=${freeThreshold}`);
      }
    }

    const surchargeTotal = Math.round(surcharges.reduce((s, x) => s + x.amount, 0) * 100) / 100;
    const preTaxTotal = Math.round((baseSubtotal + surchargeTotal) * 100) / 100;

    const tax = computeGstBreakdown({
      domain: input.domain,
      amount: preTaxTotal,
      quantity: qty,
      serviceName: input.serviceName,
      isIcuRoom: input.isIcuRoom,
      isCosmetic,
      perDayRoomRate: input.perDayRoomRate ?? (input.domain === 'IPD_BED' ? unitPrice : undefined),
      gstRateOverride,
      hsnSacCode,
      supplierStateCode,
      buyerStateCode,
      isGstInclusive: input.isGstInclusive
    });

    const dpcoCheck = assertDpcoCompliance(unitPrice, dpcoCeilingPrice, tax.gstRatePct);
    if (discountCapPct === null && input.domain === 'PHARMACY' && rules.pharmacyMaxDiscountPct !== undefined) {
      discountCapPct = Number(rules.pharmacyMaxDiscountPct);
    }

    return {
      priceResolved: true,
      pricePending: false,
      currency,
      unitPrice,
      quantity: qty,
      baseSubtotal,
      surchargeTotal,
      surcharges,
      discountCapPct,
      dpcoCeilingViolated: dpcoCheck.violated,
      dpcoCeilingPrice,
      isFollowUpApplied,
      followUpValidityDays,
      tax,
      grandTotal: tax.lineTotal,
      priceListId: activePriceList?.id || null,
      priceListName: activePriceList?.name || null,
      resolutionSource,
      termsVersionId: effectivePolicy?.versionId || null,
      termsVersionNumber: effectivePolicy?.versionNumber || null,
      termsContentSha256: effectivePolicy?.contentSha256 || null,
      nablScope,
      trace
    };
  }

  /**
   * Throws 400 when a partner's rate cannot be resolved in strict quoting flows (e.g. online booking).
   */
  requireResolvedQuote(quote: ResolvedQuote): ResolvedQuote {
    if (!quote.priceResolved || quote.grandTotal === null) {
      throw new AppError({
        code: ErrorCode.VALIDATION_ERROR,
        statusCode: 400,
        message: 'PRICE_NOT_CONFIGURED: Partner rate card does not yet define a tariff for this service/branch.'
      });
    }
    return quote;
  }
}

export const priceResolutionEngine = new PriceResolutionEngine();
