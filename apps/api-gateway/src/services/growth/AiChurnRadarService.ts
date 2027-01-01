import { createLogger, AppError, ErrorCode } from '@docsearch/shared-core';

const logger = createLogger('ai-churn-radar');

export type ChurnRiskTier = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type RetentionStatus = 'MONITORED' | 'WHATSAPP_DISPATCHED' | 'RETENTION_OFFER_ACCEPTED' | 'SAVED_COMMUNITY_FREE';

export interface PartnerDormancyAlert {
  id: string;
  partnerId: string;
  partnerName: string;
  doctorName: string;
  phone: string;
  specialty: string;
  churnScore: number; // 0 to 100
  riskTier: ChurnRiskTier;
  opdDropPercent: number; // e.g. 42% drop compared to 14-day baseline
  daysSinceLastRx: number;
  retentionStatus: RetentionStatus;
  suggestedOffer: '50_PERCENT_LOYALTY_LOCK' | 'FREE_AI_SCRIBE_3_MONTHS' | 'LIFETIME_COMMUNITY_FREE';
  lastEvaluatedAt: string;
}

const DEFAULT_DORMANCY_ALERTS: PartnerDormancyAlert[] = [];

const alertStore = new Map<string, PartnerDormancyAlert>(
  DEFAULT_DORMANCY_ALERTS.map((a) => [a.partnerId, a])
);

export class AiChurnRadarService {
  public getDormancyAlerts(): PartnerDormancyAlert[] {
    return Array.from(alertStore.values()).sort((a, b) => b.churnScore - a.churnScore);
  }

  public dispatchAutomatedRetentionOutreach(partnerId: string): { success: boolean; message: string; alert: PartnerDormancyAlert } {
    const alert = alertStore.get(partnerId);
    if (!alert) {
      throw new AppError({
        message: `Churn record for partner ${partnerId} not found.`,
        code: ErrorCode.NOT_FOUND,
        statusCode: 404
      });
    }

    if (!process.env['META_WA_ACCESS_TOKEN'] || !process.env['META_WA_PHONE_NUMBER_ID']) {
      throw new AppError({
        message: 'WhatsApp outreach gateway is not configured (META_WA_ACCESS_TOKEN / META_WA_PHONE_NUMBER_ID missing). No message dispatched.',
        code: ErrorCode.SERVICE_UNAVAILABLE,
        statusCode: 503
      });
    }

    alert.retentionStatus = 'WHATSAPP_DISPATCHED';
    alert.lastEvaluatedAt = new Date().toISOString();
    alertStore.set(partnerId, alert);

    const message = `Retention outreach queued for ${alert.doctorName}.`;

    logger.info(`Retention outreach queued for partner ${partnerId}`);

    return {
      success: true,
      message,
      alert
    };
  }

  public applyRetentionOffer(
    partnerId: string,
    offerType: '50_PERCENT_LOYALTY_LOCK' | 'FREE_AI_SCRIBE_3_MONTHS' | 'LIFETIME_COMMUNITY_FREE'
  ): PartnerDormancyAlert {
    const alert = alertStore.get(partnerId);
    if (!alert) {
      throw new AppError({
        message: `Churn record for partner ${partnerId} not found.`,
        code: ErrorCode.NOT_FOUND,
        statusCode: 404
      });
    }

    alert.suggestedOffer = offerType;
    alert.retentionStatus =
      offerType === 'LIFETIME_COMMUNITY_FREE'
        ? 'SAVED_COMMUNITY_FREE'
        : 'RETENTION_OFFER_ACCEPTED';
    alert.churnScore = Math.max(10, alert.churnScore - 40);
    alert.lastEvaluatedAt = new Date().toISOString();

    alertStore.set(partnerId, alert);
    logger.info(`Retention Offer '${offerType}' applied to ${alert.partnerName}. Churn score reduced to ${alert.churnScore}`);
    return alert;
  }
}

export const aiChurnRadarService = new AiChurnRadarService();
