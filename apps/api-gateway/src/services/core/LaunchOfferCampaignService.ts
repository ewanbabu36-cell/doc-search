import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const LAUNCH_OFFER_CONFIG_FILE = path.resolve(__dirname, '../../../data/launch_offer_config.json');

export interface PromotionalCampaignConfig {
  campaignId: string;
  title: string;
  subtitle: string;
  badgeText: string;
  targetSeats: number;
  claimedBaseline: number;
  offerEndDate: string;
  planName: string;
  planTier: string;
  originalPriceInr: number;
  discountedPriceInr: number;
  durationMonths: number;
  promoCode: string;
  status: 'ACTIVE' | 'PAUSED' | 'EXPIRED';
  allowedFacilityTypes: ('HOSPITAL' | 'CLINIC' | 'PATHOLOGY' | 'PHARMACY')[];
  autoLockOnTargetReached: boolean;
  highlightFeatures: string[];
  updatedAt: string;
  updatedBy: string;
}

export const DEFAULT_PROMOTIONAL_CAMPAIGN: PromotionalCampaignConfig = {
  campaignId: 'lifetime-free-subscriptionless',
  title: '100% Free & Subscription-Less Healthcare OS',
  subtitle: 'Zero subscription fees, zero seat caps, zero paywalls for verified clinics, labs, pharmacies & hospitals.',
  badgeText: '100% FREE FOREVER',
  targetSeats: 1000000,
  claimedBaseline: 0,
  offerEndDate: '2099-12-31T23:59:59',
  planName: 'Lifetime Free (Subscription-Less)',
  planTier: 'Full Clinical & ERP Suite — Forever Free',
  originalPriceInr: 0,
  discountedPriceInr: 0,
  durationMonths: 1200,
  promoCode: 'FREEFOREVER',
  status: 'ACTIVE',
  allowedFacilityTypes: ['HOSPITAL', 'CLINIC', 'PATHOLOGY', 'PHARMACY'],
  autoLockOnTargetReached: false,
  highlightFeatures: [
    '₹0 Subscription Fee Forever — No Credit Card, No Renewal Lockouts',
    'Unlimited Doctors, Staff, Branches & Beds (No Artificial Seat Caps)',
    '100% ABDM M1/M2/M3 Ready, AI Scribe, LIS/RIS/PACS & Pharmacy POS Included',
    'Strict KYC Verification, RBAC, MFA & Multi-Tenant PostgreSQL RLS Enforced'
  ],
  updatedAt: new Date().toISOString(),
  updatedBy: 'Founder (MERAJ SHARIF)'
};

export class LaunchOfferCampaignService {
  private inMemoryCampaign: PromotionalCampaignConfig;

  constructor() {
    this.inMemoryCampaign = this.loadFromDisk();
  }

  private loadFromDisk(): PromotionalCampaignConfig {
    try {
      if (fs.existsSync(LAUNCH_OFFER_CONFIG_FILE)) {
        const raw = fs.readFileSync(LAUNCH_OFFER_CONFIG_FILE, 'utf-8');
        const parsed = JSON.parse(raw);
        return {
          ...DEFAULT_PROMOTIONAL_CAMPAIGN,
          ...parsed
        };
      }
    } catch {
      // fallback
    }
    return { ...DEFAULT_PROMOTIONAL_CAMPAIGN };
  }

  private async saveToDisk(campaign: PromotionalCampaignConfig): Promise<void> {
    try {
      const dir = path.dirname(LAUNCH_OFFER_CONFIG_FILE);
      await fs.promises.mkdir(dir, { recursive: true });
      await fs.promises.writeFile(LAUNCH_OFFER_CONFIG_FILE, JSON.stringify(campaign, null, 2), 'utf-8');
    } catch (err) {
      console.warn('[LaunchOfferCampaignService] Disk write warning:', err);
    }
  }

  public getCampaign(): PromotionalCampaignConfig {
    return { ...this.inMemoryCampaign };
  }

  public updateCampaign(
    updates: Partial<PromotionalCampaignConfig>,
    updatedBy = 'DocSearch Founder Command'
  ): PromotionalCampaignConfig {
    const current = this.getCampaign();
    const updated: PromotionalCampaignConfig = {
      ...current,
      ...updates,
      updatedAt: new Date().toISOString(),
      updatedBy
    };

    this.inMemoryCampaign = updated;
    this.saveToDisk(updated);
    return updated;
  }

  public resetToDefaults(updatedBy = 'DocSearch Founder Command'): PromotionalCampaignConfig {
    const updated = {
      ...DEFAULT_PROMOTIONAL_CAMPAIGN,
      updatedAt: new Date().toISOString(),
      updatedBy
    };
    this.inMemoryCampaign = updated;
    this.saveToDisk(updated);
    return updated;
  }
}

export const launchOfferCampaignService = new LaunchOfferCampaignService();
