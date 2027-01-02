import crypto from 'node:crypto';
import {
  getDatabase,
  partnerTermsPolicies,
  partnerTermsVersions,
  termsAcceptanceRecords,
  eq,
  and,
  desc
} from '@docsearch/database';
import type { SessionContext } from '@docsearch/auth';
import { AppError, ErrorCode } from '@docsearch/shared-core';

export type PolicyScope =
  | 'GLOBAL'
  | 'OPD'
  | 'IPD'
  | 'LAB'
  | 'PHARMACY'
  | 'RADIOLOGY'
  | 'HOME_COLLECTION'
  | 'TELECONSULT'
  | 'WHOLESALE';

export interface PartnerTermsRules {
  // Booking / OPD / Clinic
  cancellationCutoffMinutes?: number | undefined;
  cancellationRefundPct?: number | undefined;
  rescheduleCutoffMinutes?: number | undefined;
  maxReschedules?: number | undefined;
  lateArrivalGraceMinutes?: number | undefined;
  noShowFeeAmount?: number | undefined;
  followUpValidityDays?: number | undefined;
  followUpFreeVisits?: number | undefined;
  // Hospital / IPD
  ipdDepositPercent?: number | undefined;
  minAdvanceByWard?: Record<string, number> | undefined;
  dischargeRequiresZeroDues?: boolean | undefined;
  // Surcharges
  emergencySurchargePct?: number | undefined;
  nightSurchargePct?: number | undefined;
  nightShiftStartHour?: number | undefined;
  nightShiftEndHour?: number | undefined;
  // Pharmacy / Retail / Delivery
  pharmacyReturnWindowDays?: number | undefined;
  pharmacyColdChainNonReturnable?: boolean | undefined;
  pharmacyCutStripPolicy?: 'ALLOW' | 'RESTOCK_FEE' | 'DENY' | undefined;
  pharmacyMaxDiscountPct?: number | undefined;
  pharmacyDeliveryFee?: number | undefined;
  pharmacyFreeDeliveryAbove?: number | undefined;
  pharmacyMinOrderValue?: number | undefined;
  // Pathology / Lab
  labHomeCollectionFee?: number | undefined;
  labFreeHomeCollectionAbove?: number | undefined;
  labRoutineTatHours?: number | undefined;
  labStatTatHours?: number | undefined;
  labFreeRetestOnSpecimenReject?: boolean | undefined;
  // Radiology / Diagnostic Centre
  radiologyFilmFee?: number | undefined;
  radiologyCdFee?: number | undefined;
  radiologyContrastAddonDefault?: number | undefined;
  radiologyStatSurchargePct?: number | undefined;
  // Credit / B2B Wholesale
  creditLimitAmount?: number | undefined;
  creditTermsDays?: number | undefined;
  lateFeeInterestPctPerMonth?: number | undefined;
  // Legal & Disclaimers
  nablDisclaimer?: string | undefined;
  pcpndtNotice?: string | undefined;
  teleconsultConsentText?: string | undefined;
  invoiceFooterTerms?: string | undefined;
}

export interface PublishTermsVersionInput {
  tenantId: string;
  branchId?: string | null | undefined;
  policyScope: PolicyScope;
  title: string;
  contentMarkdown: string;
  rulesJson: PartnerTermsRules;
  effectiveFrom?: string | Date | undefined;
  effectiveTo?: string | Date | null | undefined;
}

export interface RecordTermsAcceptanceInput {
  tenantId: string;
  branchId?: string | null | undefined;
  patientId?: string | null | undefined;
  referenceType: 'BOOKING' | 'ADMISSION' | 'INVOICE' | 'TELECONSULT' | 'LAB_ORDER' | 'RADIOLOGY_ORDER' | 'PHARMACY_ORDER';
  referenceId: string;
  termsVersionId: string;
  contentSha256: string;
  ipAddress?: string | null | undefined;
  userAgent?: string | null | undefined;
  channel?: string | undefined;
}

export function computeTermsSha256(contentMarkdown: string, rulesJson: Record<string, unknown>): string {
  const canonical = JSON.stringify({
    contentMarkdown: contentMarkdown.trim(),
    rulesJson: sortKeysDeep(rulesJson)
  });
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

function sortKeysDeep(val: unknown): unknown {
  if (Array.isArray(val)) return val.map(sortKeysDeep);
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(val as Record<string, unknown>).sort()) {
      out[k] = sortKeysDeep((val as Record<string, unknown>)[k]);
    }
    return out;
  }
  return val;
}

export class TermsPolicyEngine {
  async listPolicies(tenantId: string, branchId?: string | null, dbClient: any = getDatabase()) {
    const policies = await dbClient
      .select()
      .from(partnerTermsPolicies)
      .where(eq(partnerTermsPolicies.tenantId, tenantId))
      .orderBy(desc(partnerTermsPolicies.updatedAt));

    const filtered = branchId
      ? policies.filter((p: any) => !p.branchId || p.branchId === branchId)
      : policies;

    const versions = await dbClient
      .select()
      .from(partnerTermsVersions)
      .where(eq(partnerTermsVersions.tenantId, tenantId))
      .orderBy(desc(partnerTermsVersions.versionNumber));

    const versionsByPolicy = new Map<string, any[]>();
    for (const v of versions) {
      const list = versionsByPolicy.get(v.policyId) || [];
      list.push(v);
      versionsByPolicy.set(v.policyId, list);
    }

    return filtered.map((p: any) => {
      const pVersions = versionsByPolicy.get(p.id) || [];
      const activeVersion = pVersions.find((v) => v.id === p.activeVersionId) || pVersions.find((v) => v.status === 'PUBLISHED') || null;
      return {
        ...p,
        activeVersion,
        versions: pVersions
      };
    });
  }

  /**
   * Resolves the single authoritative published T&C version using deterministic precedence:
   * 1) Branch + exact policyScope
   * 2) Tenant default + exact policyScope
   * 3) Branch + GLOBAL
   * 4) Tenant default + GLOBAL
   */
  async getEffectivePolicy(
    params: { tenantId: string; branchId?: string | null | undefined; policyScope: PolicyScope },
    dbClient: any = getDatabase()
  ) {
    const policies = await dbClient
      .select()
      .from(partnerTermsPolicies)
      .where(and(eq(partnerTermsPolicies.tenantId, params.tenantId), eq(partnerTermsPolicies.status, 'ACTIVE')));

    const findMatch = (branchMatch: string | null, scopeMatch: PolicyScope) =>
      policies.find((p: any) => (p.branchId || null) === branchMatch && p.policyScope === scopeMatch && p.activeVersionId);

    const candidates: Array<{ policy: any; source: string }> = [];
    if (params.branchId) {
      const p1 = findMatch(params.branchId, params.policyScope);
      if (p1) candidates.push({ policy: p1, source: 'BRANCH_SCOPE_OVERRIDE' });
    }
    const p2 = findMatch(null, params.policyScope);
    if (p2) candidates.push({ policy: p2, source: 'TENANT_SCOPE_DEFAULT' });
    if (params.branchId && params.policyScope !== 'GLOBAL') {
      const p3 = findMatch(params.branchId, 'GLOBAL');
      if (p3) candidates.push({ policy: p3, source: 'BRANCH_GLOBAL_OVERRIDE' });
    }
    if (params.policyScope !== 'GLOBAL') {
      const p4 = findMatch(null, 'GLOBAL');
      if (p4) candidates.push({ policy: p4, source: 'TENANT_GLOBAL_DEFAULT' });
    }

    const winner = candidates[0];
    if (!winner) {
      return null;
    }

    const [version] = await dbClient
      .select()
      .from(partnerTermsVersions)
      .where(
        and(
          eq(partnerTermsVersions.tenantId, params.tenantId),
          eq(partnerTermsVersions.id, winner.policy.activeVersionId)
        )
      )
      .limit(1);

    if (!version) return null;

    return {
      policyId: winner.policy.id,
      policyScope: winner.policy.policyScope as PolicyScope,
      branchId: (winner.policy.branchId || null) as string | null,
      title: winner.policy.title as string,
      resolutionSource: winner.source,
      versionId: version.id as string,
      versionNumber: version.versionNumber as number,
      contentMarkdown: version.contentMarkdown as string,
      contentSha256: version.contentSha256 as string,
      rules: (version.rulesJson || {}) as PartnerTermsRules,
      effectiveFrom: version.effectiveFrom,
      effectiveTo: version.effectiveTo,
      publishedAt: version.publishedAt,
      publishedBy: version.publishedBy
    };
  }

  /**
   * Publishes an immutable new T&C version with server-computed SHA-256 content hash.
   * Supersedes the previous PUBLISHED version atomically.
   */
  async publishVersion(
    input: PublishTermsVersionInput,
    session: SessionContext,
    dbClient: any = getDatabase()
  ) {
    const branchId = input.branchId || null;
    const contentMarkdown = input.contentMarkdown.trim();
    if (!contentMarkdown) {
      throw new AppError({
        code: ErrorCode.VALIDATION_ERROR,
        statusCode: 400,
        message: 'contentMarkdown is required to publish Terms & Conditions.'
      });
    }

    const cleanRules = (input.rulesJson || {}) as Record<string, unknown>;
    const contentSha256 = computeTermsSha256(contentMarkdown, cleanRules);
    const now = new Date();

    const existingPolicies = await dbClient
      .select()
      .from(partnerTermsPolicies)
      .where(and(eq(partnerTermsPolicies.tenantId, input.tenantId), eq(partnerTermsPolicies.policyScope, input.policyScope)));

    let policy = existingPolicies.find((p: any) => (p.branchId || null) === branchId);

    if (!policy) {
      const [created] = await dbClient
        .insert(partnerTermsPolicies)
        .values({
          id: crypto.randomUUID(),
          tenantId: input.tenantId,
          branchId,
          policyScope: input.policyScope,
          title: input.title.trim(),
          status: 'ACTIVE',
          createdAt: now,
          updatedAt: now
        })
        .returning();
      policy = created;
    } else if (input.title.trim() && input.title.trim() !== policy.title) {
      await dbClient
        .update(partnerTermsPolicies)
        .set({ title: input.title.trim(), updatedAt: now })
        .where(eq(partnerTermsPolicies.id, policy.id));
    }

    const priorVersions = await dbClient
      .select()
      .from(partnerTermsVersions)
      .where(and(eq(partnerTermsVersions.tenantId, input.tenantId), eq(partnerTermsVersions.policyId, policy.id)))
      .orderBy(desc(partnerTermsVersions.versionNumber));

    const nextVersionNumber = (priorVersions[0]?.versionNumber || 0) + 1;

    // Supersede existing PUBLISHED versions
    if (priorVersions.some((v: any) => v.status === 'PUBLISHED')) {
      await dbClient
        .update(partnerTermsVersions)
        .set({ status: 'SUPERSEDED', effectiveTo: now })
        .where(
          and(
            eq(partnerTermsVersions.tenantId, input.tenantId),
            eq(partnerTermsVersions.policyId, policy.id),
            eq(partnerTermsVersions.status, 'PUBLISHED')
          )
        );
    }

    const versionId = crypto.randomUUID();
    const [newVersion] = await dbClient
      .insert(partnerTermsVersions)
      .values({
        id: versionId,
        tenantId: input.tenantId,
        policyId: policy.id,
        branchId,
        versionNumber: nextVersionNumber,
        status: 'PUBLISHED',
        effectiveFrom: input.effectiveFrom ? new Date(input.effectiveFrom) : now,
        effectiveTo: input.effectiveTo ? new Date(input.effectiveTo) : null,
        contentMarkdown,
        contentSha256,
        rulesJson: cleanRules,
        publishedBy: session.userId || 'ADMIN',
        publishedAt: now,
        createdAt: now
      })
      .returning();

    await dbClient
      .update(partnerTermsPolicies)
      .set({ activeVersionId: versionId, updatedAt: now })
      .where(eq(partnerTermsPolicies.id, policy.id));

    return {
      policyId: policy.id,
      policyScope: input.policyScope,
      branchId,
      title: input.title.trim(),
      version: newVersion
    };
  }

  /**
   * Append-only audit record proving a patient/buyer accepted the exact T&C version hash.
   */
  async recordAcceptance(input: RecordTermsAcceptanceInput, dbClient: any = getDatabase()) {
    const [version] = await dbClient
      .select()
      .from(partnerTermsVersions)
      .where(and(eq(partnerTermsVersions.tenantId, input.tenantId), eq(partnerTermsVersions.id, input.termsVersionId)))
      .limit(1);

    if (!version) {
      throw new AppError({
        code: ErrorCode.NOT_FOUND,
        statusCode: 404,
        message: 'Referenced Terms & Conditions version not found.'
      });
    }

    if (version.contentSha256 !== input.contentSha256) {
      throw new AppError({
        code: ErrorCode.CONFLICT,
        statusCode: 409,
        message: 'Terms & Conditions hash mismatch — policy may have been updated. Please refresh and re-accept.'
      });
    }

    const [created] = await dbClient
      .insert(termsAcceptanceRecords)
      .values({
        id: crypto.randomUUID(),
        tenantId: input.tenantId,
        branchId: input.branchId || version.branchId || null,
        patientId: input.patientId || null,
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        termsVersionId: version.id,
        contentSha256: version.contentSha256,
        acceptedAt: new Date(),
        ipAddress: input.ipAddress || null,
        userAgent: input.userAgent || null,
        channel: input.channel || 'PORTAL'
      })
      .returning();

    return created;
  }
}

export const termsPolicyEngine = new TermsPolicyEngine();
