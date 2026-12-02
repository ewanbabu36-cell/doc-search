import { createLogger, AppError, ErrorCode } from '@docsearch/shared-core';
import { getDatabase, platformSettings, eq } from '@docsearch/database';

const logger = createLogger('monetization-engine-service');
const CONFIG_KEY = 'monetization_global_config:v1';
const LICENSES_KEY = 'monetization_partner_licenses:v1';

export type BillingCycle = 'MONTHLY' | 'YEARLY' | 'LIFETIME_FREE';
export type LicenseStatus = 'ACTIVE' | 'EXPIRING_SOON' | 'GRACE_PERIOD' | 'EXPIRED' | 'LIFETIME_FREE' | 'SUSPENDED';

export interface PartnerLicenseRecord {
  id: string;
  partnerId: string;
  partnerName: string;
  contactEmail: string;
  contactPhone: string;
  country: string;
  currency: string;
  tier: 'COMMUNITY_FREE' | 'SOLO_CLINIC_PRO' | 'POLYCLINIC_GROWTH' | 'HOSPITAL_ENTERPRISE';
  billingCycle: BillingCycle;
  licenseKey: string;
  monthlyRate: number;
  yearlyRate: number;
  marketCompetitorPriceMonthly: number; // e.g. Industry average: ₹2,499, DocSearch: ₹499
  startDate: string;
  expiryDate: string;
  gracePeriodEnd?: string | undefined;
  status: LicenseStatus;
  autoRenew: boolean;
  earlyAdopterDiscountPercent: number; // Grandfathering protection (e.g. 50%)
  unlimitedFreeGrantedBy?: string | undefined;
  notes?: string | undefined;
  updatedAt: string;
}

export interface GlobalMonetizationConfig {
  globalFreeModeEnabled: boolean; // 100% Free globally for hyper-viral partner acquisition
  globalFreeModeTitle: string;
  globalFreeAnnouncementMessage: string;
  disruptiveLowestPriceModeActive: boolean;
  currencyRates: Record<string, { symbol: string; rateToInr: number }>;
  defaultMonthlyInr: number;
  defaultYearlyInr: number;
  gracePeriodDurationDays: number;
  earlyBirdGrandfatheringPercent: number;
}

export type GlobalMonetizationConfigUpdates = {
  [K in keyof GlobalMonetizationConfig]?: GlobalMonetizationConfig[K] | undefined;
};

// In-memory cache synchronized with PostgreSQL
let globalConfig: GlobalMonetizationConfig = {
  globalFreeModeEnabled: true,
  globalFreeModeTitle: 'DocSearch 100% Lifetime Free Healthcare Operating System',
  globalFreeAnnouncementMessage: 'Zero subscription barrier for all clinics & hospitals worldwide during global launch.',
  disruptiveLowestPriceModeActive: false,
  currencyRates: {
    INR: { symbol: '₹', rateToInr: 1 },
    USD: { symbol: '$', rateToInr: 87.5 },
    AED: { symbol: 'AED', rateToInr: 23.8 },
    EUR: { symbol: '€', rateToInr: 92.0 },
    GBP: { symbol: '£', rateToInr: 110.5 },
    BDT: { symbol: '৳', rateToInr: 0.73 }
  },
  defaultMonthlyInr: 499, // Lowest price in market vs ₹1,999 - ₹4,999 competitors
  defaultYearlyInr: 4999, // 2 months free equivalent
  gracePeriodDurationDays: 15,
  earlyBirdGrandfatheringPercent: 50
};

const partnerLicenses = new Map<string, PartnerLicenseRecord>();

export class MonetizationEngineService {
  constructor() {
    void this.hydrateFromDb();
  }

  private async hydrateFromDb(): Promise<void> {
    try {
      const db = getDatabase();
      if (!db) return;

      const [cfgRecord] = await db
        .select()
        .from(platformSettings)
        .where(eq(platformSettings.key, CONFIG_KEY))
        .limit(1);

      if (cfgRecord && cfgRecord.value && typeof cfgRecord.value === 'object') {
        globalConfig = { ...globalConfig, ...(cfgRecord.value as Partial<GlobalMonetizationConfig>) };
      }

      const [licRecord] = await db
        .select()
        .from(platformSettings)
        .where(eq(platformSettings.key, LICENSES_KEY))
        .limit(1);

      if (licRecord && Array.isArray(licRecord.value)) {
        for (const [key, lic] of licRecord.value as Array<[string, PartnerLicenseRecord]>) {
          if (key && lic) {
            partnerLicenses.set(key, lic);
          }
        }
      }
      logger.info(`Hydrated monetization config and ${partnerLicenses.size} licenses from database.`);
    } catch (err) {
      logger.warn('Failed to hydrate monetization engine from database', { error: err instanceof Error ? err.message : String(err) });
    }
  }

  private persistConfigAsync(): void {
    const db = getDatabase();
    if (!db) return;
    db.insert(platformSettings)
      .values({
        key: CONFIG_KEY,
        value: globalConfig,
        updatedBy: 'monetization-engine',
        updatedAt: new Date()
      })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: {
          value: globalConfig,
          updatedBy: 'monetization-engine',
          updatedAt: new Date()
        }
      })
      .catch((err) => {
        logger.warn('Failed to persist monetization config to database:', err);
      });
  }

  private persistLicensesAsync(): void {
    const db = getDatabase();
    if (!db) return;
    const entries = Array.from(partnerLicenses.entries());
    db.insert(platformSettings)
      .values({
        key: LICENSES_KEY,
        value: entries,
        updatedBy: 'monetization-engine',
        updatedAt: new Date()
      })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: {
          value: entries,
          updatedBy: 'monetization-engine',
          updatedAt: new Date()
        }
      })
      .catch((err) => {
        logger.warn('Failed to persist partner licenses to database:', err);
      });
  }

  /**
   * Returns current global monetization engine state & GTM strategy
   */
  public getGlobalConfig(): GlobalMonetizationConfig {
    return { ...globalConfig };
  }

  /**
   * Updates global monetization strategy (e.g. toggle 100% Free Launch vs Lowest-Price Mode)
   */
  public updateGlobalStrategy(updates: GlobalMonetizationConfigUpdates): GlobalMonetizationConfig {
    const sanitized: Partial<GlobalMonetizationConfig> = {};
    for (const [key, value] of Object.entries(updates)) {
      if (value !== undefined) {
        (sanitized as any)[key] = value;
      }
    }
    globalConfig = { ...globalConfig, ...sanitized };
    this.persistConfigAsync();
    logger.info(`Global Monetization Strategy Updated: FreeMode=${globalConfig.globalFreeModeEnabled}, LowestPriceActive=${globalConfig.disruptiveLowestPriceModeActive}`);
    return { ...globalConfig };
  }

  /**
   * Lists all partner licenses with status, expiry days, and filters
   */
  public listPartnerLicenses(filters?: {
    search?: string | undefined;
    status?: string | undefined;
    tier?: string | undefined;
    currency?: string | undefined;
  }): PartnerLicenseRecord[] {
    let records = Array.from(partnerLicenses.values());

    if (filters?.search) {
      const q = filters.search.toLowerCase();
      records = records.filter(
        (r) =>
          r.partnerName.toLowerCase().includes(q) ||
          r.partnerId.toLowerCase().includes(q) ||
          r.licenseKey.toLowerCase().includes(q) ||
          r.contactEmail.toLowerCase().includes(q)
      );
    }

    if (filters?.status && filters.status !== 'ALL') {
      records = records.filter((r) => r.status === filters.status);
    }

    if (filters?.tier && filters.tier !== 'ALL') {
      records = records.filter((r) => r.tier === filters.tier);
    }

    if (filters?.currency && filters.currency !== 'ALL') {
      records = records.filter((r) => r.currency === filters.currency);
    }

    return records.sort((a, b) => new Date(a.expiryDate).getTime() - new Date(b.expiryDate).getTime());
  }

  /**
   * Extends 100% Free period for a partner (viral adoption booster)
   */
  public extendFreePeriod(
    partnerId: string,
    days: number,
    adminUser = 'Admin',
    isLifetime = false
  ): PartnerLicenseRecord {
    const existing = partnerLicenses.get(partnerId);
    if (!existing) {
      throw new AppError({
        message: `Partner license for ${partnerId} not found.`,
        code: ErrorCode.NOT_FOUND,
        statusCode: 404
      });
    }

    if (isLifetime) {
      existing.status = 'LIFETIME_FREE';
      existing.billingCycle = 'LIFETIME_FREE';
      existing.expiryDate = '2099-12-31T23:59:59.000Z';
      existing.monthlyRate = 0;
      existing.yearlyRate = 0;
      existing.unlimitedFreeGrantedBy = adminUser;
    } else {
      const currentExpiry = new Date(existing.expiryDate);
      const baseDate = currentExpiry.getTime() > Date.now() ? currentExpiry : new Date();
      baseDate.setDate(baseDate.getDate() + days);
      existing.expiryDate = baseDate.toISOString();
      if (existing.status === 'EXPIRED' || existing.status === 'GRACE_PERIOD') {
        existing.status = 'ACTIVE';
      }
    }

    existing.updatedAt = new Date().toISOString();
    partnerLicenses.set(partnerId, existing);
    this.persistLicensesAsync();

    logger.info(`Partner ${partnerId} Free Period Extended: +${days} days (Lifetime: ${isLifetime}) by ${adminUser}`);
    return existing;
  }

  /**
   * Commercial Renewal of a License (Monthly or Yearly disruptive pricing)
   */
  public renewLicense(
    partnerId: string,
    params: {
      billingCycle: 'MONTHLY' | 'YEARLY';
      planTier?: PartnerLicenseRecord['tier'] | undefined;
      customAmount?: number | undefined;
      autoRenew?: boolean | undefined;
      adminUser?: string | undefined;
    }
  ): PartnerLicenseRecord {
    const existing = partnerLicenses.get(partnerId);
    if (!existing) {
      throw new AppError({
        message: `Partner license for ${partnerId} not found.`,
        code: ErrorCode.NOT_FOUND,
        statusCode: 404
      });
    }

    const { billingCycle, planTier, customAmount, autoRenew = true } = params;
    if (planTier) existing.tier = planTier;
    existing.billingCycle = billingCycle;
    existing.autoRenew = autoRenew;

    // Apply lowest market pricing
    if (customAmount !== undefined) {
      if (billingCycle === 'MONTHLY') existing.monthlyRate = customAmount;
      else existing.yearlyRate = customAmount;
    } else {
      existing.monthlyRate = globalConfig.defaultMonthlyInr;
      existing.yearlyRate = globalConfig.defaultYearlyInr;
    }

    const currentExpiry = new Date(existing.expiryDate);
    const startDate = currentExpiry.getTime() > Date.now() ? currentExpiry : new Date();
    
    if (billingCycle === 'MONTHLY') {
      startDate.setMonth(startDate.getMonth() + 1);
    } else {
      startDate.setFullYear(startDate.getFullYear() + 1);
    }

    existing.expiryDate = startDate.toISOString();
    existing.status = 'ACTIVE';
    existing.gracePeriodEnd = undefined;
    existing.updatedAt = new Date().toISOString();

    partnerLicenses.set(partnerId, existing);
    this.persistLicensesAsync();

    logger.info(`Partner ${partnerId} Renewed successfully (${billingCycle}) until ${existing.expiryDate}`);
    return existing;
  }

  /**
   * Activates Emergency Grace Period (clinical safety barrier: zero disruption to patients)
   */
  public grantGracePeriod(partnerId: string, days = 15): PartnerLicenseRecord {
    const existing = partnerLicenses.get(partnerId);
    if (!existing) {
      throw new AppError({
        message: `Partner license for ${partnerId} not found.`,
        code: ErrorCode.NOT_FOUND,
        statusCode: 404
      });
    }

    const graceEnd = new Date();
    graceEnd.setDate(graceEnd.getDate() + days);

    existing.status = 'GRACE_PERIOD';
    existing.gracePeriodEnd = graceEnd.toISOString();
    existing.updatedAt = new Date().toISOString();

    partnerLicenses.set(partnerId, existing);
    this.persistLicensesAsync();

    logger.warn(`Partner ${partnerId} entered 15-day Grace Period until ${existing.gracePeriodEnd}. Read-only clinical barrier active.`);
    return existing;
  }

  /**
   * Computes Live Global Monetization KPIs (MRR, ARR, Conversion Rate, Savings vs Competitors)
   */
  public getMonetizationMetrics() {
    const all = Array.from(partnerLicenses.values());
    const totalPartners = all.length;
    const lifetimeFreeCount = all.filter((p) => p.status === 'LIFETIME_FREE').length;
    const activePayingCount = all.filter((p) => p.status === 'ACTIVE' && p.billingCycle !== 'LIFETIME_FREE').length;
    const expiringSoonCount = all.filter((p) => p.status === 'EXPIRING_SOON').length;
    const gracePeriodCount = all.filter((p) => p.status === 'GRACE_PERIOD').length;

    // Monthly Recurring Revenue (MRR) computation
    const monthlyGmvInr = all.reduce((sum, p) => {
      if (p.status === 'ACTIVE' || p.status === 'EXPIRING_SOON') {
        if (p.billingCycle === 'MONTHLY') return sum + p.monthlyRate;
        if (p.billingCycle === 'YEARLY') return sum + Math.round(p.yearlyRate / 12);
      }
      return sum;
    }, 0);

    const annualizedArrInr = monthlyGmvInr * 12;

    // Industry baseline savings delivered to doctors worldwide
    const totalCompetitorBaselineInr = all.reduce((sum, p) => sum + (p.marketCompetitorPriceMonthly * 12), 0);
    const doctorSavingsDeliveredInr = Math.max(0, totalCompetitorBaselineInr - annualizedArrInr);

    return {
      totalPartners,
      lifetimeFreeCount,
      activePayingCount,
      expiringSoonCount,
      gracePeriodCount,
      monthlyGmvInr,
      annualizedArrInr,
      doctorSavingsDeliveredInr,
      globalFreeModeEnabled: globalConfig.globalFreeModeEnabled,
      disruptiveLowestPriceModeActive: globalConfig.disruptiveLowestPriceModeActive,
      defaultMonthlyInr: globalConfig.defaultMonthlyInr,
      defaultYearlyInr: globalConfig.defaultYearlyInr
    };
  }
}

export const monetizationEngineService = new MonetizationEngineService();
