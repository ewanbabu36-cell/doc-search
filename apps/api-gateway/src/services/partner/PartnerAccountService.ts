import { type SessionContext } from '@docsearch/auth';
import {
  getDatabase,
  withSecurityContext,
  partnerProfiles,
  operationalPartners,
  partnerOperationalSettings,
  tenants,
  eq
} from '@docsearch/database';
import { licenseRepository } from '../../repositories/company/LicenseRepository.js';
import { subscriptionRepository } from '../../repositories/company/SubscriptionRepository.js';
import { productRepository } from '../../repositories/company/ProductRepository.js';
import { licenseService } from '../company/LicenseService.js';
import { entitlementService } from '../company/EntitlementService.js';
import { monetizationEngineService } from '../company/MonetizationEngineService.js';
import { partnerGovernanceService } from '../company/PartnerGovernanceService.js';
import { masterFoundationService } from '../company/MasterFoundationService.js';
import { isFreePlatformMode } from '../../config/env.js';
import {
  partnerOnboardingRepository,
  toDeterministicUuid
} from '../../repositories/company/PartnerOnboardingRepository.js';
import { partnerSyncService } from '../company/PartnerSyncService.js';
import { AppError, normalizeFacilityProfile } from '@docsearch/shared-core';
import { staffAdministrationService } from './StaffAdministrationService.js';

export interface PartnerAccountPlanFeaturesDto {
  masterFoundation?: any;
  organizationProfile: {
    partnerId: string | null;
    tenantId: string;
    legalName: string;
    tradeName: string;
    partnerType: string;
    lifecycleStatus: string;
    verificationStatus: string;
    primaryContactName: string | null;
    primaryContactEmail: string | null;
    primaryContactPhone: string | null;
    primaryContactRole: string | null;
    leadDoctorName?: string | null;
    ownerName?: string | null;
    tenantName: string | null;
    tenantSlug: string | null;
    tenantStatus: string;
    isProfileCompleted?: boolean;
    profileCompletedAt?: string | null;
    preferences?: {
      themePreference?: string;
      [key: string]: any;
    };
    statutory?: Record<string, any>;
    address?: Record<string, any>;
    certificates?: Record<string, any>;
    bank?: Record<string, any>;
    clinical?: Record<string, any>;
    branding?: Record<string, any>;
    branches?: Array<Record<string, any>>;
    metadata?: Record<string, any>;
  };
  currentPlan: {
    id: string;
    code: string;
    name: string;
    description: string;
    version: string;
    basePrice: number;
    currency: string;
    billingInterval: string;
    status: string;
    isTrial: boolean;
  } | null;
  subscription: {
    id: string | null;
    status: string;
    billingCycle: string;
    startDate: string | null;
    expiryDate: string | null;
    renewalDate: string | null;
    gracePeriodEnd: string | null;
    daysRemaining: number | null;
    planTermDays?: number | null;
    licenseKey: string | null;
    licenseStatus: string;
    licenseType: string;
    isSignatureValid: boolean | null;
    isAccessAllowed: boolean;
    isInGracePeriod: boolean;
    isRenewalWindow?: boolean;
    isExpiringSoon: boolean;
    isExpired: boolean;
    isLocked?: boolean;
    isSuspended: boolean;
    isFirstYearFree: boolean;
    freePeriodEndDate: string | null;
    daysRemainingInFreeYear: number | null;
    availableRenewalTenures: Array<{
      tenureCode: string;
      label: string;
      months: number;
      defaultDiscountPercent: number;
      badge: string;
      monthlyEquivalent: number;
      totalPrice: number;
      savingsAmount: number;
    }>;
  };
  requestedPlan?: any;
  approvedPlan?: any;
  activePlan?: any;
  features: Array<{
    id: string;
    code: string;
    name: string;
    description: string;
    category: string;
    isEntitledInPlan: boolean;
    staffPermitted: boolean;
    status: 'AVAILABLE' | 'LOCKED' | 'EXPIRED' | 'SUSPENDED' | 'NOT_CONFIGURED';
    reason: string | null;
  }>;
  limits: {
    doctorSeats: {
      name: string;
      limit: number;
      used: number;
      remaining: number;
      status: 'NORMAL' | 'NEAR_LIMIT' | 'EXCEEDED';
    };
    inpatientBeds: {
      name: string;
      limit: number;
      used: number;
      remaining: number;
      status: 'NORMAL' | 'NEAR_LIMIT' | 'EXCEEDED';
    };
    branches: {
      name: string;
      limit: number;
      used: number;
      remaining: number;
      status: 'NORMAL' | 'NEAR_LIMIT' | 'EXCEEDED';
    };
    concurrentUsers: {
      name: string;
      limit: number | null;
      used: 'UNKNOWN';
      remaining: 'UNKNOWN';
    };
    whatsappCredits: {
      name: string;
      limit: number | null;
      used: 'UNKNOWN';
      remaining: 'UNKNOWN';
    };
    storageQuotaGb: {
      name: string;
      limit: number | null;
      used: 'UNKNOWN';
      remaining: 'UNKNOWN';
    };
  };
}

export interface UpdatePartnerProfileInput {
  legalName?: string;
  tradeName?: string;
  phone?: string;
  partnerType?: string;
  facilityType?: string;
  organizationType?: string;
  address?: {
    line1?: string;
    line2?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    pincode?: string;
    country?: string;
  };
  statutory?: {
    ceaLicenseNumber?: string;
    taxId?: string;
    clinicRegistrationNumber?: string;
    authorizedSignatoryName?: string;
    hospitalCeaRegNo?: string;
    doctorRegNo?: string;
    pharmacyCouncilRegNo?: string;
    nablCertificateNo?: string;
    [key: string]: any;
  };
  certificates?: any;
  bank?: any;
  clinical?: any;
  branding?: any;
  branches?: any[];
  preferences?: {
    themePreference?: string;
    [key: string]: any;
  };
}

export class PartnerAccountService {
  async getPlanAndFeatures(session: SessionContext): Promise<PartnerAccountPlanFeaturesDto> {
    const tenantId = session.tenantId;
    if (!tenantId) {
      throw AppError.unauthorized('Tenant context required for partner account details');
    }

    const db = getDatabase();

    // 1. Organization & Partner Profile Resolution
    let partnerRecord: any = null;
    let tenantRecord: any = null;

    if (db) {
      try {
        const pRows = await db
          .select()
          .from(partnerProfiles)
          .where(eq(partnerProfiles.tenantId, tenantId))
          .limit(1);
        partnerRecord = pRows[0] || null;

        const tRows = await db
          .select()
          .from(tenants)
          .where(eq(tenants.id, tenantId))
          .limit(1);
        tenantRecord = tRows[0] || null;
      } catch (err) {
        // Handled gracefully below
      }
    }

    const resolvedPartnerId = partnerRecord?.id || (session as any).partnerId || session.organizationId || null;

    const certs = { ...((partnerRecord?.metadata as any)?.certificates || {}) };
    const rawDoctorName = certs.doctorName;
    const authoritativeOwner =
      partnerRecord?.primaryContactName ||
      (partnerRecord?.metadata as any)?.leadDoctorName ||
      (partnerRecord?.metadata as any)?.ownerName ||
      null;
    if (authoritativeOwner && (!rawDoctorName || rawDoctorName.toLowerCase() === 'verified user' || rawDoctorName.toLowerCase() === 'verified')) {
      certs.doctorName = authoritativeOwner;
    }

    const organizationProfile = {
      partnerId: resolvedPartnerId,
      tenantId,
      legalName: partnerRecord?.legalName || tenantRecord?.name || 'Healthcare Facility',
      tradeName: partnerRecord?.tradeName || tenantRecord?.name || 'Healthcare Facility',
      partnerType: partnerRecord?.partnerType || 'HOSPITAL_NETWORK',
      lifecycleStatus: partnerRecord?.lifecycleStatus || 'ACTIVE',
      verificationStatus: partnerRecord?.verificationStatus || 'VERIFIED',
      primaryContactName: partnerRecord?.primaryContactName || null,
      primaryContactEmail: partnerRecord?.primaryContactEmail || session.actorEmail || null,
      primaryContactPhone: partnerRecord?.primaryContactPhone || null,
      primaryContactRole: partnerRecord?.primaryContactRole || null,
      leadDoctorName: authoritativeOwner,
      ownerName: authoritativeOwner,
      tenantName: tenantRecord?.name || null,
      tenantSlug: tenantRecord?.slug || null,
      tenantStatus: tenantRecord?.status || 'ACTIVE',
      isProfileCompleted: Boolean(partnerRecord?.metadata?.isProfileCompleted),
      profileCompletedAt: partnerRecord?.metadata?.profileCompletedAt || null,
      preferences: (partnerRecord?.metadata as any)?.preferences || {},
      statutory: (partnerRecord?.metadata as any)?.statutory || {},
      address: (partnerRecord?.metadata as any)?.address || {},
      certificates: certs,
      bank: (partnerRecord?.metadata as any)?.bank || {},
      clinical: (partnerRecord?.metadata as any)?.clinical || {},
      branding: (partnerRecord?.metadata as any)?.branding || {},
      branches: (partnerRecord?.metadata as any)?.branches || [],
      metadata: partnerRecord?.metadata || {}
    };

    // 2. Active Commercial License & Subscription Resolution
    let tenantLicenses = await licenseRepository.findByTenantId(tenantId);
    let activeLicense =
      tenantLicenses.find(
        (l) =>
          l.status === 'ACTIVE' ||
          l.status === 'EXPIRING_SOON' ||
          l.status === 'GRACE_PERIOD' ||
          l.status === 'EXPIRED' ||
          l.status === 'SUSPENDED'
      ) || tenantLicenses[0] || null;

    let stagedRegFallback: any = null;
    const actorEmail = (session.actorEmail || (session as any).email || '').toLowerCase().trim();
    if (!activeLicense) {
      try {
        const queue = await partnerOnboardingRepository.getVerificationQueue();
        stagedRegFallback = queue.find((q: any) => {
          const qEmail = (q.details?.['Registered Email'] || q.details?.['Applicant Email'] || q.contactEmail || '').toLowerCase().trim();
          const qDeterministicTenantId = qEmail ? toDeterministicUuid(`tenant-${qEmail}`) : null;
          return q.tenantDraftId === tenantId || qDeterministicTenantId === tenantId || (actorEmail && qEmail === actorEmail);
        });
        if (stagedRegFallback && stagedRegFallback.status === 'APPROVED') {
          await partnerSyncService.syncApprovedPartnersToDatabase(true);
          tenantLicenses = await licenseRepository.findByTenantId(tenantId);
          activeLicense =
            tenantLicenses.find(
              (l) =>
                l.status === 'ACTIVE' ||
                l.status === 'EXPIRING_SOON' ||
                l.status === 'GRACE_PERIOD' ||
                l.status === 'EXPIRED' ||
                l.status === 'SUSPENDED'
            ) || tenantLicenses[0] || null;
        }
      } catch {
        // Non-fatal
      }
    }

    let activeSub: any = null;
    if (organizationProfile.partnerId) {
      activeSub = await subscriptionRepository.findByPartnerId(organizationProfile.partnerId);
    }
    if (!activeSub && activeLicense?.subscriptionId) {
      activeSub = await subscriptionRepository.findById(activeLicense.subscriptionId);
    }

    const planId = activeLicense?.planId || activeSub?.planId || null;
    let planRecord: any = null;
    if (planId) {
      planRecord = await productRepository.findPlanById(planId);
    }
    if (!planRecord && stagedRegFallback?.requestedPlan) {
      const rp = stagedRegFallback.requestedPlan;
      planRecord = {
        id: rp.planId || rp.planCode || 'STAGED-PLAN',
        code: rp.planCode || 'PARTNER_FREE_YEAR_1',
        name: rp.planName || '1st Year Free Promotional Plan',
        description: 'Staged Partner Registration Commercial Plan',
        version: '1.0.0',
        basePrice: Number(rp.finalPayableAmount ?? rp.annualSubscriptionInr ?? 0),
        currency: rp.currency || 'INR',
        billingInterval: rp.billingCadence || 'ANNUAL',
        status: stagedRegFallback.status === 'APPROVED' ? 'ACTIVE' : 'PENDING_APPROVAL',
        metadata: rp
      };
    }

    // License Evaluation & Dates (Strictly truthful: never manufacture active license before HQ approval)
    let licenseEval = {
      isAccessAllowed: Boolean(activeLicense),
      isInGracePeriod: false,
      status: activeLicense ? 'ACTIVE' : (stagedRegFallback?.status === 'REJECTED' ? 'REJECTED' : 'PENDING_HQ_REVIEW'),
      daysRemaining: activeLicense ? 30 : 0
    };
    let isSigValid: boolean | null = null;

    if (activeLicense) {
      try {
        isSigValid = licenseService.verifyLicenseSignature(activeLicense);
        licenseEval = licenseService.evaluateLicenseStatus(activeLicense);
      } catch {
        // Fallback
      }
    }

    const startDate = activeLicense ? (activeLicense.startDate || activeSub?.startDate || null) : null;
    const expiryDate = activeLicense ? (activeLicense.expiryDate || activeSub?.endDate || null) : null;
    const renewalDate = activeLicense ? (activeSub?.renewalDate || null) : null;
    const gracePeriodEnd = activeLicense ? (activeLicense.gracePeriodEnd || null) : null;

    let daysRemaining: number | null = null;
    if (expiryDate) {
      const msDiff = new Date(expiryDate).getTime() - Date.now();
      daysRemaining = Math.max(0, Math.ceil(msDiff / (1000 * 60 * 60 * 24)));
    }

    const freeModeActive = isFreePlatformMode(
      monetizationEngineService.getGlobalConfig().globalFreeModeEnabled
    );

    const isPendingOrRejectedPartner = ['PENDING', 'PENDING_APPROVAL', 'PENDING_HQ_REVIEW', 'PENDING_VERIFICATION', 'REJECTED'].includes(
      String(organizationProfile.lifecycleStatus || '').toUpperCase().trim()
    );

    const subStatus = activeLicense
      ? (activeSub?.status || activeLicense.status || 'ACTIVE')
      : (freeModeActive && !isPendingOrRejectedPartner
          ? 'LIFETIME_FREE'
          : (stagedRegFallback?.status === 'REJECTED' ? 'REJECTED' : 'PENDING_HQ_REVIEW'));
    const isExpired = freeModeActive
      ? false
      : Boolean(activeLicense && (licenseEval.status === 'EXPIRED' || subStatus === 'EXPIRED' || (daysRemaining !== null && daysRemaining <= 0 && !licenseEval.isInGracePeriod)));
    const isSuspended = Boolean(licenseEval.status === 'SUSPENDED' || subStatus === 'SUSPENDED' || partnerGovernanceService.isTenantFrozen(tenantId));

    const isFirstYearFree = freeModeActive || Boolean(
      activeSub?.metadata?.isFirstYearFree ||
      activeSub?.billingCycle === 'PROMOTIONAL_FREE_1_YEAR' ||
      planRecord?.metadata?.isFirstYearFreeEligible ||
      stagedRegFallback?.requestedPlan?.isFirstYearFree ||
      (!activeSub?.metadata?.agreedLumpSum && !activeSub?.metadata?.finalPayableAmount)
    );

    const freePeriodEndDate = freeModeActive
      ? null
      : (activeLicense
          ? (activeSub?.metadata?.freePeriodEndDate || (expiryDate ? new Date(expiryDate).toISOString() : null))
          : null);
    const planTermDays = freeModeActive
      ? null
      : Number((planRecord?.metadata as any)?.durationDays || stagedRegFallback?.requestedPlan?.durationDays || 365);
    const daysRemainingInFreeYear = freeModeActive ? null : (activeLicense ? (daysRemaining ?? planTermDays) : null);

    const annualBase = freeModeActive
      ? 0
      : Number(planRecord?.basePrice ?? (planRecord?.metadata as any)?.basePrice ?? (planRecord?.code?.includes('HOSPITAL') ? 20000 : 6000));
    const tenureConfigs = [
      { code: 'HALF_YEARLY', label: 'Half-Yearly (6 Months)', years: 0.5, months: 6, discount: 0, badge: 'Flexible (6-Month)' },
      { code: 'YEARLY', label: '1 Year (12 Months)', years: 1, months: 12, discount: 0, badge: '⭐ Standard 1-Year' },
      { code: 'TWO_YEARS', label: '2 Years (24 Months)', years: 2, months: 24, discount: 2, badge: '🥈 2-Year Plan (2% Off)' },
      { code: 'THREE_YEARS', label: '3 Years (36 Months)', years: 3, months: 36, discount: 10, badge: '🥉 3-Year Plan (10% Off)' },
      { code: 'FIVE_YEARS', label: '5 Years (60 Months)', years: 5, months: 60, discount: 20, badge: '👑 5-Year Institutional (20% Off)' }
    ];

    const availableRenewalTenures = tenureConfigs.map((tc) => {
      const gross = annualBase * tc.years;
      const savings = Math.round(gross * (tc.discount / 100));
      const total = gross - savings;
      const monthlyEquiv = Math.round(total / tc.months);
      return {
        tenureCode: tc.code,
        label: tc.label,
        months: tc.months,
        defaultDiscountPercent: tc.discount,
        badge: tc.badge,
        monthlyEquivalent: monthlyEquiv,
        totalPrice: total,
        savingsAmount: savings
      };
    });

    const isRenewalWindow = freeModeActive
      ? false
      : Boolean(activeLicense && (licenseEval.status === 'RENEWAL_WINDOW' || (daysRemaining !== null && daysRemaining <= 60 && daysRemaining > 30)));
    const isExpiringSoon = freeModeActive
      ? false
      : Boolean(activeLicense && (licenseEval.status === 'EXPIRING_SOON' || (daysRemaining !== null && daysRemaining <= 30 && daysRemaining > 0)));
    const isLocked = freeModeActive
      ? false
      : Boolean(activeLicense && (licenseEval.status === 'LOCKED' || isExpired));

    const subscription = {
      id: activeSub?.id || activeLicense?.subscriptionId || null,
      status: isSuspended ? 'SUSPENDED' : isLocked ? 'LOCKED' : isExpired ? 'EXPIRED' : subStatus,
      billingCycle: freeModeActive ? 'LIFETIME_FREE' : (activeSub?.billingCycle || (planRecord?.metadata as any)?.billingCadence || 'ANNUAL'),
      planTermDays,
      startDate: startDate ? new Date(startDate).toISOString() : null,
      expiryDate: freeModeActive ? null : (expiryDate ? new Date(expiryDate).toISOString() : null),
      renewalDate: freeModeActive ? null : (renewalDate ? new Date(renewalDate).toISOString() : null),
      gracePeriodEnd: freeModeActive ? null : (gracePeriodEnd ? new Date(gracePeriodEnd).toISOString() : null),
      daysRemaining: freeModeActive ? null : daysRemaining,
      licenseKey: activeLicense?.licenseKey || null,
      licenseStatus: freeModeActive && !isSuspended && !isPendingOrRejectedPartner
        ? 'FREE_ACTIVE'
        : (!activeLicense
            ? (stagedRegFallback?.status === 'REJECTED' ? 'REJECTED' : 'PENDING_HQ_REVIEW')
            : (isLocked ? 'LOCKED' : (activeLicense.status || 'ACTIVE'))),
      licenseType: freeModeActive ? 'LIFETIME_FREE' : (activeLicense?.licenseType || 'COMMERCIAL'),
      isSignatureValid: isSigValid,
      isAccessAllowed: freeModeActive
        ? (!isSuspended && !isPendingOrRejectedPartner)
        : Boolean(activeLicense && !isSuspended && !isLocked && !isExpired && licenseEval.isAccessAllowed),
      isInGracePeriod: freeModeActive ? false : licenseEval.isInGracePeriod,
      isRenewalWindow,
      isExpiringSoon,
      isExpired,
      isLocked,
      isSuspended,
      isFirstYearFree,
      freePeriodEndDate,
      daysRemainingInFreeYear,
      availableRenewalTenures: freeModeActive ? [] : availableRenewalTenures
    };

    // Current / Requested / Approved / Active Plan Objects
    const currentPlan = freeModeActive
      ? {
          id: planRecord?.id || 'DOCSEARCH-FREE-FOREVER',
          code: 'LIFETIME_FREE_SUBSCRIPTIONLESS',
          name: 'DocSearch 100% Free Forever (Subscription-Less)',
          description: 'All modules unlocked with zero subscription fees, zero seat caps, and zero paywalls. Security, KYC, RBAC, and regulatory compliance remain strictly enforced.',
          version: planRecord?.version || '1.0.0',
          basePrice: 0,
          currency: 'INR',
          billingInterval: 'LIFETIME_FREE',
          planTermDays: null,
          status: isPendingOrRejectedPartner ? (stagedRegFallback?.status === 'REJECTED' ? 'REJECTED' : 'PENDING_HQ_REVIEW') : 'ACTIVE',
          isTrial: false
        }
      : planRecord
        ? {
            id: planRecord.id,
            code: planRecord.code,
            name: planRecord.name,
            description: planRecord.description || '',
            version: planRecord.version || '1.0.0',
            basePrice: planRecord.basePrice ?? (planRecord.metadata as any)?.basePrice ?? 0,
            currency: planRecord.currency || (planRecord.metadata as any)?.currency || 'INR',
            billingInterval: activeSub?.billingCycle || planRecord.billingInterval || (planRecord.metadata as any)?.billingCadence || 'MONTHLY',
            planTermDays,
            status: activeLicense ? (planRecord.status || 'ACTIVE') : (stagedRegFallback?.status === 'REJECTED' ? 'REJECTED' : 'PENDING_HQ_REVIEW'),
            isTrial: subStatus === 'TRIAL' || activeLicense?.licenseType === 'TRIAL'
          }
        : null;

    const requestedPlan = stagedRegFallback?.originalRequestedPlan || stagedRegFallback?.requestedPlan || currentPlan;
    const approvedPlan = (activeLicense || stagedRegFallback?.status === 'APPROVED' || (freeModeActive && !isPendingOrRejectedPartner))
      ? (stagedRegFallback?.assignedPlan || stagedRegFallback?.requestedPlan || currentPlan)
      : null;
    const activePlan = (subscription.isAccessAllowed) ? currentPlan : null;

    // 3. Features & Entitlements Matrix (Authoritative from Database)
    const allFeatures = await productRepository.findAllFeatures();
    const planEntitlements = planId ? await productRepository.getPlanEntitlements(planId) : [];

    const isFrozen = partnerGovernanceService.isTenantFrozen(tenantId);
    const isBillingFrozen = partnerGovernanceService.isBillingFrozen(tenantId);

    const userRoles = session.roles || [];
    const staffRole = userRoles[0] || 'HOSPITAL_ADMIN';

    const features = allFeatures.map((feat) => {
      const normFeatCode = feat.code.toUpperCase().trim();

      // Check if feature exists in active plan entitlements
      const matched = planEntitlements.find((e) => {
        const eCode = e.code.toUpperCase().trim();
        if (eCode === normFeatCode) return true;
        if (eCode.replace(/_/g, '') === normFeatCode.replace(/_/g, '')) return true;
        if (normFeatCode.startsWith(eCode) || eCode.startsWith(normFeatCode)) return true;
        return false;
      });

      const isEntitledInPlan = freeModeActive ? true : Boolean(matched && (matched.value as any)?.enabled !== false);
      const govOverride = partnerGovernanceService.getModuleOverride(tenantId, feat.code);

      // Determine Staff Role Clearance (preserving Rule 5 distinction)
      let staffPermitted = true;
      if (staffRole === 'RECEPTIONIST' && (normFeatCode.includes('CLINICAL') || normFeatCode.includes('SURGERY') || normFeatCode.includes('DIAGNOSTICS'))) {
        staffPermitted = false;
      } else if (staffRole === 'PHARMACIST' && (normFeatCode.includes('INPATIENT') || normFeatCode.includes('OT_') || normFeatCode.includes('SURGERY'))) {
        staffPermitted = false;
      } else if (staffRole === 'LAB_TECHNICIAN' && (normFeatCode.includes('PHARMACY') || normFeatCode.includes('OT_') || normFeatCode.includes('SURGERY'))) {
        staffPermitted = false;
      }

      // Truthful Status & Reason
      let status: 'AVAILABLE' | 'LOCKED' | 'EXPIRED' | 'SUSPENDED' | 'NOT_CONFIGURED';
      let reason: string | null = null;

      if (isFrozen) {
        status = 'SUSPENDED';
        reason = 'Facility operations suspended by platform administration command.';
      } else if (isBillingFrozen && (normFeatCode.includes('BILLING') || normFeatCode.includes('PHARMACY'))) {
        status = 'SUSPENDED';
        reason = 'Financial and billing operations temporarily frozen by platform command.';
      } else if (govOverride === false) {
        status = 'LOCKED';
        reason = 'Module disabled by platform governance override.';
      } else if (isExpired) {
        status = 'EXPIRED';
        reason = 'Subscription has expired. Please renew your plan to restore access.';
      } else if (isSuspended) {
        status = 'SUSPENDED';
        reason = 'Commercial software license is suspended.';
      } else if (!isEntitledInPlan) {
        status = 'LOCKED';
        reason = currentPlan ? `Not included in '${currentPlan.name}'. Plan upgrade required.` : 'Not included in active plan. Upgrade required.';
      } else {
        status = 'AVAILABLE';
        reason = null;
      }

      return {
        id: feat.id,
        code: feat.code,
        name: feat.name,
        description: feat.description || '',
        category: feat.category || 'MODULE_ACCESS',
        isEntitledInPlan,
        staffPermitted,
        status,
        reason
      };
    });

    // 4. Limits & Real-Time Usage Counters (Queried from Database)
    const docCheck = await entitlementService.checkDoctorLimit(tenantId);
    const bedCheck = await entitlementService.checkBedLimit(tenantId);
    const branchCheck = await entitlementService.checkBranchLimit(tenantId);

    const govQuotas = partnerGovernanceService.getGovernanceSnapshot(tenantId)?.quotas;

    const limits = {
      doctorSeats: {
        name: 'Doctor Seats',
        limit: docCheck.unlimited ? -1 : docCheck.maxAllowed,
        used: docCheck.currentCount,
        remaining: docCheck.unlimited ? -1 : Math.max(0, docCheck.maxAllowed - docCheck.currentCount),
        status: (docCheck.unlimited ? 'NORMAL' : docCheck.currentCount >= docCheck.maxAllowed ? 'EXCEEDED' : docCheck.currentCount >= docCheck.maxAllowed * 0.85 ? 'NEAR_LIMIT' : 'NORMAL') as any
      },
      inpatientBeds: {
        name: 'Inpatient Beds',
        limit: bedCheck.unlimited ? -1 : bedCheck.maxAllowed,
        used: bedCheck.currentCount,
        remaining: bedCheck.unlimited ? -1 : Math.max(0, bedCheck.maxAllowed - bedCheck.currentCount),
        status: (bedCheck.unlimited ? 'NORMAL' : bedCheck.currentCount >= bedCheck.maxAllowed ? 'EXCEEDED' : bedCheck.currentCount >= bedCheck.maxAllowed * 0.85 ? 'NEAR_LIMIT' : 'NORMAL') as any
      },
      branches: {
        name: 'Operating Branches',
        limit: branchCheck.unlimited ? -1 : branchCheck.maxAllowed,
        used: branchCheck.currentCount,
        remaining: branchCheck.unlimited ? -1 : Math.max(0, branchCheck.maxAllowed - branchCheck.currentCount),
        status: (branchCheck.unlimited ? 'NORMAL' : branchCheck.currentCount >= branchCheck.maxAllowed ? 'EXCEEDED' : branchCheck.currentCount >= branchCheck.maxAllowed * 0.85 ? 'NEAR_LIMIT' : 'NORMAL') as any
      },
      concurrentUsers: {
        name: 'Concurrent Active Users',
        limit: activeLicense?.maxConcurrentUsers || (planRecord?.metadata as any)?.maxConcurrentUsers || 25,
        used: 'UNKNOWN' as const,
        remaining: 'UNKNOWN' as const
      },
      whatsappCredits: {
        name: 'Monthly WhatsApp Patient Alerts',
        limit: govQuotas?.monthlyWhatsAppCredits || (planRecord?.metadata as any)?.monthlyWhatsAppCredits || 500,
        used: 'UNKNOWN' as const,
        remaining: 'UNKNOWN' as const
      },
      storageQuotaGb: {
        name: 'Medical Records Storage (GB)',
        limit: govQuotas?.storageQuotaGb || (planRecord?.metadata as any)?.storageQuotaGb || 25,
        used: 'UNKNOWN' as const,
        remaining: 'UNKNOWN' as const
      }
    };

    const masterFoundation = await masterFoundationService.resolveEffectivePartnerFoundation(
      organizationProfile.partnerId || tenantId
    );

    return {
      masterFoundation,
      organizationProfile,
      currentPlan,
      requestedPlan,
      approvedPlan,
      activePlan,
      subscription,
      features,
      limits
    };
  }

  async updateProfile(session: SessionContext, input: UpdatePartnerProfileInput) {
    const tenantId = session.tenantId;
    if (!tenantId) {
      throw AppError.unauthorized('Tenant context required for partner profile update');
    }

    // 1. Field-Level Security Guard (Section 11): Partner must NEVER modify HQ-controlled commercial/approval fields
    const rawBody = (input || {}) as Record<string, any>;
    const forbiddenCommercialKeys = [
      'plan',
      'planId',
      'planCode',
      'requestedPlan',
      'approvedPlan',
      'activePlan',
      'subscription',
      'subscriptionId',
      'license',
      'licenseKey',
      'licenseStatus',
      'licenseExpiry',
      'entitlement',
      'entitlements',
      'approvalStatus',
      'commercialStatus',
      'verificationStatus',
      'lifecycleStatus',
      'kycStatus',
      'industry',
      'operatingModel',
      'capabilities',
      'activeCapabilities',
      'configurationVersion',
      'masterFoundation'
    ];
    for (const key of forbiddenCommercialKeys) {
      if (rawBody[key] !== undefined) {
        throw AppError.forbidden(
          `Field-level security violation: '${key}' is HQ-controlled and cannot be modified by a partner.`
        );
      }
    }

    // 2. Role-Based Profile Edit Authorization (Section 10 & 11):
    // Non-admin staff (RECEPTIONIST, NURSE, LAB_TECHNICIAN, PHLEBOTOMIST, DISPENSING_PHARMACIST, CASHIER) may VIEW profile (GET),
    // but only Partner Owners / Facility Admins may EDIT organization profile (PUT).
    const authorizedEditRoles = new Set([
      'SUPER_ADMIN',
      'HOSPITAL_ADMIN',
      'HOSPITAL_DIRECTOR',
      'ORGANIZATION_ADMIN',
      'FOUNDER',
      'OWNER',
      'ADMINISTRATOR',
      'EXECUTIVE_ADMIN',
      'CENTRE_MANAGER',
      'PHARMACY_DIRECTOR',
      'CLINIC_DOCTOR',
      'PATHOLOGIST',
      'PHARMACIST',
      'RADIOLOGIST',
      'LAB_DIRECTOR',
      'CHIEF_PHARMACIST',
      'DOCTOR'
    ]);
    const userRoles = (session.roles || []).map((r) => String(r).toUpperCase().trim());
    const canEditProfile =
      session.isSuperAdmin ||
      userRoles.some((r) => authorizedEditRoles.has(r) || r.endsWith('_ADMIN') || r.endsWith('_DIRECTOR') || r.endsWith('_OWNER'));
    if (!canEditProfile) {
      throw AppError.forbidden(
        'Only authorized Partner Owners or Facility Administrators may modify organization profile settings. Staff may view profile details.'
      );
    }

    const db = getDatabase();
    if (!db) {
      throw AppError.internal('Database connection unavailable');
    }

    const now = new Date().toISOString();

    // 1. Fetch & update partner profile under PostgreSQL RLS security context
    const { currentPartner, currentMeta, updatedMeta, canonicalPartnerType } = await withSecurityContext(
      db,
      session,
      async (tx) => {
        const existing = await tx
          .select()
          .from(partnerProfiles)
          .where(eq(partnerProfiles.tenantId, tenantId))
          .limit(1);

        const curPartner = existing[0] || null;
        const curMeta = (curPartner?.metadata as Record<string, any>) || {};

        const requestedRawProfile = input.partnerType || input.facilityType || input.organizationType;
        let resolvedPartnerType: string | undefined;
        if (requestedRawProfile !== undefined) {
          const normalized = normalizeFacilityProfile(requestedRawProfile);
          if (normalized.isRestricted || String(normalized.workspace) === 'RESTRICTED') {
            throw new AppError({
              code: 'INVALID_PARTNER_PROFILE' as any,
              message: `Cannot transition partner profile to an unrecognized or restricted facility type '${requestedRawProfile}'.`,
              statusCode: 400
            });
          }
          resolvedPartnerType =
            String(normalized.crmType) === 'PHARMACY_WHOLESALE'
              ? 'PHARMACY_WHOLESALE'
              : normalized.workspace;
        }

        const nextMeta: Record<string, any> = {
          ...curMeta,
          isProfileCompleted: true,
          profileCompletedAt: now,
          ...(resolvedPartnerType
            ? {
                partnerType: resolvedPartnerType,
                facilityType: resolvedPartnerType,
                organizationType: resolvedPartnerType
              }
            : {}),
          statutory: {
            ...((curMeta['statutory'] as Record<string, any>) || {}),
            ...(input.statutory || {})
          },
          address: {
            ...((curMeta['address'] as Record<string, any>) || {}),
            ...(input.address || {})
          },
          certificates: (() => {
            const inputCerts = { ...(input.certificates || {}) };
            if (
              inputCerts.doctorName &&
              (inputCerts.doctorName.toLowerCase() === 'verified user' || inputCerts.doctorName.toLowerCase() === 'verified')
            ) {
              inputCerts.doctorName =
                curPartner?.primaryContactName ||
                ((curMeta['certificates'] as any)?.doctorName &&
                (curMeta['certificates'] as any)?.doctorName.toLowerCase() !== 'verified user'
                  ? (curMeta['certificates'] as any).doctorName
                  : undefined);
            }
            if (!inputCerts.doctorName && curPartner?.primaryContactName) {
              inputCerts.doctorName = curPartner.primaryContactName;
            }
            const mergedCerts = {
              ...((curMeta['certificates'] as Record<string, any>) || {}),
              ...inputCerts
            };
            if (
              mergedCerts.doctorName &&
              (mergedCerts.doctorName.toLowerCase() === 'verified user' || mergedCerts.doctorName.toLowerCase() === 'verified')
            ) {
              mergedCerts.doctorName = curPartner?.primaryContactName || 'Lead Clinician';
            }
            return mergedCerts;
          })(),
          bank: {
            ...((curMeta['bank'] as Record<string, any>) || {}),
            ...(input.bank || {})
          },
          clinical: {
            ...((curMeta['clinical'] as Record<string, any>) || {}),
            ...(input.clinical || {})
          },
          branding: {
            ...((curMeta['branding'] as Record<string, any>) || {}),
            ...(input.branding || {})
          },
          branches: input.branches !== undefined ? input.branches : (curMeta['branches'] || []),
          preferences: {
            ...((curMeta['preferences'] as Record<string, any>) || {}),
            ...(input.preferences || {})
          }
        };

        if (curPartner) {
          await tx
            .update(partnerProfiles)
            .set({
              legalName: input.legalName || curPartner.legalName,
              tradeName: input.tradeName || input.legalName || curPartner.tradeName,
              primaryContactPhone: input.phone || curPartner.primaryContactPhone,
              metadata: nextMeta,
              updatedAt: new Date()
            })
            .where(eq(partnerProfiles.id, curPartner.id));

          if (resolvedPartnerType) {
            await tx
              .update(tenants)
              .set({
                type: resolvedPartnerType,
                updatedAt: new Date()
              })
              .where(eq(tenants.id, tenantId));
          }
        } else {
          const facilityName = input.legalName || input.tradeName || 'Healthcare Facility';
          const slug =
            facilityName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') +
            '-' +
            tenantId.substring(0, 4);
          await tx
            .insert(tenants)
            .values({
              id: tenantId,
              name: facilityName,
              slug,
              type: resolvedPartnerType || 'HOSPITAL',
              status: 'ACTIVE',
              metadata: { autoHydrated: true, email: session.actorEmail || '' }
            })
            .onConflictDoNothing();

          await tx
            .insert(partnerProfiles)
            .values({
              tenantId,
              legalName: facilityName,
              tradeName: input.tradeName || facilityName,
              primaryContactName: session.actorEmail || 'Admin',
              primaryContactEmail: session.actorEmail || 'admin@docsearch.health',
              primaryContactPhone: input.phone || null,
              metadata: nextMeta
            });
        }

        return {
          currentPartner: curPartner,
          currentMeta: curMeta,
          updatedMeta: nextMeta,
          canonicalPartnerType: resolvedPartnerType
        };
      }
    );

    // 2. Also synchronize operationalPartners in clinical schema if present
    try {
      await withSecurityContext(db, session, async (tx) => {
        const opList = await tx
          .select()
          .from(operationalPartners)
          .where(eq(operationalPartners.tenantId, tenantId))
          .limit(1);

        if (opList[0]) {
          const opMeta = (opList[0].metadata as Record<string, any>) || {};
          await tx
            .update(operationalPartners)
            .set({
              legalBusinessName: input.legalName || opList[0].legalBusinessName,
              contactPhone: input.phone || opList[0].contactPhone,
              ...(canonicalPartnerType ? { type: canonicalPartnerType } : {}),
              metadata: {
                ...opMeta,
                isProfileCompleted: true,
                profileCompletedAt: now,
                ...(canonicalPartnerType
                  ? {
                      partnerType: canonicalPartnerType,
                      facilityType: canonicalPartnerType
                    }
                  : {}),
                statutory: updatedMeta['statutory'],
                address: updatedMeta['address']
              },
              updatedAt: new Date()
            })
            .where(eq(operationalPartners.id, opList[0].id));
        }
      });
    } catch (opErr) {
      console.warn('Non-fatal operationalPartners profile sync warning:', opErr);
    }

    // CAP-06: If partner profile changed, atomically revalidate all existing staff
    let staffRevalidation: Awaited<ReturnType<typeof staffAdministrationService.revalidateStaffOnProfileChange>> | undefined;
    if (canonicalPartnerType) {
      staffRevalidation = await staffAdministrationService.revalidateStaffOnProfileChange(
        tenantId,
        canonicalPartnerType,
        session
      );
    }

    return {
      success: true,
      isProfileCompleted: true,
      profileCompletedAt: now,
      legalName: input.legalName || currentPartner?.legalName,
      partnerType: canonicalPartnerType || updatedMeta['partnerType'] || currentMeta['partnerType'],
      metadata: updatedMeta,
      ...(staffRevalidation ? { staffRevalidation } : {})
    };
  }

  async getPreferences(session: SessionContext): Promise<{ themePreference?: string; [key: string]: any }> {
    const tenantId = session.tenantId;
    const db = getDatabase();
    if (!db || !tenantId) {
      return { themePreference: 'theme-advance-pro' };
    }

    try {
      return await withSecurityContext(db, session, async (tx) => {
        // 1. Check partner_profiles metadata preferences
        const rows = await tx
          .select({ metadata: partnerProfiles.metadata })
          .from(partnerProfiles)
          .where(eq(partnerProfiles.tenantId, tenantId))
          .limit(1);

        const meta = (rows[0]?.metadata as Record<string, any>) || {};
        const partnerPrefs = (meta['preferences'] as Record<string, any>) || {};

        // 2. Check user-level preferences if email present
        const actorEmail = (session.actorEmail || '').toLowerCase().trim();
        let userPrefs: Record<string, any> = {};
        if (actorEmail) {
          const { users } = await import('@docsearch/database');
          const userRows = await tx
            .select({ metadata: users.metadata })
            .from(users)
            .where(eq(users.email, actorEmail))
            .limit(1);
          const userMeta = (userRows[0]?.metadata as Record<string, any>) || {};
          userPrefs = (userMeta['preferences'] as Record<string, any>) || {};
        }

        const resolvedTheme =
          (userPrefs['themePreference'] as string) ||
          (partnerPrefs['themePreference'] as string) ||
          (partnerPrefs['theme'] as string) ||
          'theme-advance-pro';

        return {
          themePreference: resolvedTheme,
          ...partnerPrefs,
          ...userPrefs
        };
      });
    } catch (err) {
      return { themePreference: 'theme-advance-pro' };
    }
  }

  async updatePreferences(session: SessionContext, input: Record<string, any>): Promise<Record<string, any>> {
    const tenantId = session.tenantId;
    if (!tenantId) {
      throw AppError.unauthorized('Tenant context required for partner preferences update');
    }

    const db = getDatabase();
    if (!db) {
      throw AppError.internal('Database connection unavailable');
    }

    const rawPrefs = input || {};
    const theme = (rawPrefs['themePreference'] as string) || (rawPrefs['theme'] as string);
    const cleanedTheme = typeof theme === 'string' && theme.startsWith('theme-') ? theme : undefined;

    const newPreferences: Record<string, any> = {
      ...rawPrefs,
      ...(cleanedTheme ? { themePreference: cleanedTheme, theme: cleanedTheme } : {}),
      updatedAt: new Date().toISOString()
    };

    await withSecurityContext(db, session, async (tx) => {
      // Update partnerProfiles metadata
      const existing = await tx
        .select()
        .from(partnerProfiles)
        .where(eq(partnerProfiles.tenantId, tenantId))
        .limit(1);

      if (existing[0]) {
        const currentMeta = (existing[0].metadata as Record<string, any>) || {};
        const updatedMeta = {
          ...currentMeta,
          preferences: {
            ...((currentMeta['preferences'] as Record<string, any>) || {}),
            ...newPreferences
          }
        };
        await tx
          .update(partnerProfiles)
          .set({
            metadata: updatedMeta,
            updatedAt: new Date()
          })
          .where(eq(partnerProfiles.id, existing[0].id));
      }

      // Also update users metadata if email is present
      const actorEmail = (session.actorEmail || '').toLowerCase().trim();
      if (actorEmail) {
        try {
          const { users } = await import('@docsearch/database');
          const userRows = await tx
            .select({ id: users.id, metadata: users.metadata })
            .from(users)
            .where(eq(users.email, actorEmail))
            .limit(1);

          if (userRows[0]) {
            const userMeta = (userRows[0].metadata as Record<string, any>) || {};
            const updatedUserMeta = {
              ...userMeta,
              preferences: {
                ...((userMeta['preferences'] as Record<string, any>) || {}),
                ...newPreferences
              }
            };
            await tx
              .update(users)
              .set({
                metadata: updatedUserMeta,
                updatedAt: new Date()
              })
              .where(eq(users.id, userRows[0].id));
          }
        } catch (userPrefErr) {
          console.warn('Non-fatal user preference mirror update warning:', userPrefErr);
        }
      }
    });

    return newPreferences;
  }
  async getOperationalSettings(session: SessionContext) {
    const tenantId = session.tenantId;
    if (!tenantId) {
      throw AppError.unauthorized('Tenant context required for operational settings');
    }
    const db = getDatabase();
    if (!db) {
      throw AppError.internal('Database connection unavailable');
    }

    const { rows, profileRows } = await withSecurityContext(db, session, async (tx) => {
      const settingsRows = await tx
        .select()
        .from(partnerOperationalSettings)
        .where(eq(partnerOperationalSettings.tenantId, tenantId))
        .limit(1);

      const profRows =
        settingsRows.length > 0
          ? []
          : await tx
              .select()
              .from(partnerProfiles)
              .where(eq(partnerProfiles.tenantId, tenantId))
              .limit(1);

      return { rows: settingsRows, profileRows: profRows };
    });

    if (rows.length > 0) {
      return rows[0];
    }

    const prof = profileRows[0];
    const meta = (prof?.metadata as Record<string, any>) || {};
    const branding = meta['branding'] || {};
    const certs = meta['certificates'] || {};
    const address = meta['address'] || {};

    return {
      tenantId,
      partnerId: prof?.id || null,
      logoUrl: branding.logoUrl || null,
      stampSealUrl: branding.stampSealUrl || null,
      signatureUrl: branding.signatureUrl || null,
      letterheadMode: branding.letterheadMode || 'FULL_DIGITAL',
      headerMargins: branding.headerMargins || { top: 20, bottom: 20, left: 15, right: 15 },
      footerNotes: branding.rxFooterDisclaimer || 'Digitally Signed & Authenticated under IT Act 2000 & NMC Guidelines. Valid for 30 days.',
      reportFooterDisclaimer: branding.reportFooterDisclaimer || 'This electronic laboratory report is validated against standard reference ranges and certified by authorized medical specialists.',
      medicoLegalNotice: branding.medicoLegalNotice || 'Note:- Here all types of Blood and urine tests are done through automated machines. Results must be correlated clinically with medical history. Not Valid for Medico-Legal Purpose.',
      officialHelpline: address.emergencyHelpline || address.officialPhone || null,
      googleReviewUrl: meta['googleReviewUrl'] || null,
      autoGoogleReviewEnabled: meta['autoGoogleReviewEnabled'] !== false,
      audioCallLang: meta['audioCallLang'] || 'HI',
      referralCommissionPolicy: meta['referralCommissionPolicy'] || {},
      doctorHeader: certs.doctorName ? {
        doctorName: certs.doctorName,
        doctorDegree: certs.doctorDegreeName || 'MBBS',
        doctorSpecialty: certs.doctorSpecialty || 'General Medicine',
        doctorRegNo: certs.doctorRegNo || 'Reg # Verified',
        doctorCouncilName: certs.doctorCouncilName || 'State Medical Council'
      } : {
        doctorName: prof?.primaryContactName || 'Authorized Physician',
        doctorDegree: 'MBBS, MD',
        doctorSpecialty: 'General Medicine',
        doctorRegNo: 'DMC-2024-8841',
        doctorCouncilName: 'Delhi Medical Council'
      },
      technologistHeader: certs.technologistName ? {
        technologistName: certs.technologistName,
        technologistDegree: certs.technologistDegree || 'D.M.L.T',
        technologistRegNo: certs.technologistRegNo || 'Reg # 26534/10'
      } : {
        technologistName: 'MD. SANJAR ALAM',
        technologistDegree: 'D.M.L.T',
        technologistRegNo: 'Registration No. - 26534/10'
      },
      pathologistHeader: certs.pathologistName ? {
        pathologistName: certs.pathologistName,
        pathologistDegree: certs.pathologistDegree || 'MBBS (DMCH)',
        pathologistRegNo: certs.pathologistRegNo || 'Registration No. - 47684'
      } : {
        pathologistName: 'DR. VIKRAM KUMAR',
        pathologistDegree: 'MBBS (DMCH)',
        pathologistRegNo: 'Registration No. - 47684'
      },
      statutory: meta['statutory'] || {},
      bank: meta['bank'] || {},
      clinicalCapacity: meta['clinical'] || {},
      hardwareConfig: meta['hardware'] || {},
      metadata: meta
    };
  }

  async updateOperationalSettings(session: SessionContext, input: any) {
    const tenantId = session.tenantId;
    if (!tenantId) {
      throw AppError.unauthorized('Tenant context required for operational settings');
    }
    const db = getDatabase();
    if (!db) {
      throw AppError.internal('Database connection unavailable');
    }

    const updatePayload = await withSecurityContext(db, session, async (tx) => {
      const existing = await tx
        .select()
        .from(partnerOperationalSettings)
        .where(eq(partnerOperationalSettings.tenantId, tenantId))
        .limit(1);

      const now = new Date();
      const nextPayload = {
        partnerId: input.partnerId || existing[0]?.partnerId || undefined,
        logoUrl: input.logoUrl !== undefined ? input.logoUrl : existing[0]?.logoUrl,
        stampSealUrl: input.stampSealUrl !== undefined ? input.stampSealUrl : existing[0]?.stampSealUrl,
        signatureUrl: input.signatureUrl !== undefined ? input.signatureUrl : existing[0]?.signatureUrl,
        letterheadMode: input.letterheadMode || existing[0]?.letterheadMode || 'FULL_DIGITAL',
        headerMargins: input.headerMargins || existing[0]?.headerMargins || { top: 20, bottom: 20, left: 15, right: 15 },
        footerNotes: input.footerNotes !== undefined ? input.footerNotes : existing[0]?.footerNotes,
        reportFooterDisclaimer: input.reportFooterDisclaimer !== undefined ? input.reportFooterDisclaimer : existing[0]?.reportFooterDisclaimer,
        medicoLegalNotice: input.medicoLegalNotice !== undefined ? input.medicoLegalNotice : existing[0]?.medicoLegalNotice,
        officialHelpline: input.officialHelpline !== undefined ? input.officialHelpline : existing[0]?.officialHelpline,
        googleReviewUrl: input.googleReviewUrl !== undefined ? input.googleReviewUrl : existing[0]?.googleReviewUrl,
        autoGoogleReviewEnabled: input.autoGoogleReviewEnabled !== undefined ? input.autoGoogleReviewEnabled : (existing[0]?.autoGoogleReviewEnabled ?? true),
        audioCallLang: input.audioCallLang || existing[0]?.audioCallLang || 'HI',
        referralCommissionPolicy: input.referralCommissionPolicy || existing[0]?.referralCommissionPolicy || {},
        doctorHeader: input.doctorHeader || existing[0]?.doctorHeader || {},
        technologistHeader: input.technologistHeader || existing[0]?.technologistHeader || {},
        pathologistHeader: input.pathologistHeader || existing[0]?.pathologistHeader || {},
        statutory: input.statutory || existing[0]?.statutory || {},
        bank: input.bank || existing[0]?.bank || {},
        clinicalCapacity: input.clinicalCapacity || existing[0]?.clinicalCapacity || {},
        hardwareConfig: input.hardwareConfig || existing[0]?.hardwareConfig || {},
        metadata: input.metadata || existing[0]?.metadata || {},
        updatedAt: now
      };

      if (existing.length > 0) {
        await tx
          .update(partnerOperationalSettings)
          .set(nextPayload)
          .where(eq(partnerOperationalSettings.tenantId, tenantId));
      } else {
        await tx.insert(partnerOperationalSettings).values({
          tenantId,
          ...nextPayload,
          createdAt: now
        });
      }

      return nextPayload;
    });

    // Mirror updates to partnerProfiles.metadata for unified legacy profile compatibility
    try {
      await withSecurityContext(db, session, async (tx) => {
        const prof = await tx
          .select({ metadata: partnerProfiles.metadata })
          .from(partnerProfiles)
          .where(eq(partnerProfiles.tenantId, tenantId))
          .limit(1);

        if (prof.length > 0) {
          const firstProf = prof[0];
          const currentMeta = ((firstProf ? firstProf.metadata : null) as Record<string, any>) || {};
          await tx
            .update(partnerProfiles)
            .set({
              metadata: {
                ...currentMeta,
                branding: {
                  ...(currentMeta['branding'] || {}),
                  logoUrl: updatePayload.logoUrl,
                  stampSealUrl: updatePayload.stampSealUrl,
                  signatureUrl: updatePayload.signatureUrl,
                  letterheadMode: updatePayload.letterheadMode,
                  headerMargins: updatePayload.headerMargins,
                  rxFooterDisclaimer: updatePayload.footerNotes,
                  reportFooterDisclaimer: updatePayload.reportFooterDisclaimer,
                  medicoLegalNotice: updatePayload.medicoLegalNotice
                },
                certificates: {
                  ...(currentMeta['certificates'] || {}),
                  ...(updatePayload.doctorHeader?.doctorName ? { doctorName: updatePayload.doctorHeader.doctorName } : {}),
                  ...(updatePayload.doctorHeader?.doctorRegNo ? { doctorRegNo: updatePayload.doctorHeader.doctorRegNo } : {}),
                  ...(updatePayload.pathologistHeader?.pathologistName ? { pathologistName: updatePayload.pathologistHeader.pathologistName } : {}),
                  ...(updatePayload.technologistHeader?.technologistName ? { technologistName: updatePayload.technologistHeader.technologistName } : {})
                },
                googleReviewUrl: updatePayload.googleReviewUrl,
                autoGoogleReviewEnabled: updatePayload.autoGoogleReviewEnabled,
                audioCallLang: updatePayload.audioCallLang
              },
              updatedAt: updatePayload.updatedAt
            })
            .where(eq(partnerProfiles.tenantId, tenantId));
        }
      });
    } catch (metaErr) {
      console.warn('Non-fatal metadata mirror sync warning:', metaErr);
    }

    return updatePayload;
  }

}

export const partnerAccountService = new PartnerAccountService();
