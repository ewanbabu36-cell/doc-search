import crypto from 'node:crypto';
import {
  generateTotpSecret,
  verifyTotpCodeWithStep,
  buildOtpAuthUri,
  generateRecoveryCodes,
  hashRecoveryCode,
  verifyAndConsumeRecoveryCode
} from '@docsearch/auth';
import { getDatabase, users, eq } from '@docsearch/database';
import { env } from '../../config/env.js';
import { distributedCache } from '../cache/DistributedCacheService.js';
import { AppError, ErrorCode, createLogger } from '@docsearch/shared-core';

const logger = createLogger('mfa-service');

interface StoredMfaRecord {
  enabled: boolean;
  encryptedSecret?: string | undefined;
  pendingEncryptedSecret?: string | undefined;
  recoveryCodeHashes: string[];
  enrolledAt?: string | undefined;
  lastVerifiedAt?: string | undefined;
  lastUsedCounterStep?: number | undefined;
}

const isUuid = (val: string): boolean =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

function getAesKey(): Buffer {
  return crypto.createHash('sha256').update(String(env.ENCRYPTION_KEY || '')).digest();
}

function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getAesKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${authTag.toString('base64')}:${ciphertext.toString('base64')}`;
}

function decryptSecret(payload: string): string | null {
  try {
    const parts = String(payload || '').split(':');
    if (parts.length !== 4 || parts[0] !== 'v1') return null;
    const iv = Buffer.from(parts[1]!, 'base64');
    const authTag = Buffer.from(parts[2]!, 'base64');
    const ciphertext = Buffer.from(parts[3]!, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getAesKey(), iv);
    decipher.setAuthTag(authTag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return plaintext.toString('utf8');
  } catch {
    return null;
  }
}

export class MfaService {
  // Mirrors non-DB / test-preset users and prevents intra-step TOTP replay across concurrent calls
  private readonly memoryStore = new Map<string, StoredMfaRecord>();

  private async readRecord(userId: string): Promise<StoredMfaRecord> {
    const db = getDatabase();
    if (db && isUuid(userId)) {
      try {
        const rows = await db
          .select({ metadata: users.metadata })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1);
        const meta = (rows?.[0]?.metadata || {}) as Record<string, any>;
        const raw = meta['mfa'] as Partial<StoredMfaRecord> | undefined;
        if (raw && typeof raw === 'object') {
          const mem = this.memoryStore.get(userId);
          const mergedStep =
            mem?.lastUsedCounterStep !== undefined && raw.lastUsedCounterStep !== undefined
              ? Math.max(mem.lastUsedCounterStep, raw.lastUsedCounterStep)
              : raw.lastUsedCounterStep ?? mem?.lastUsedCounterStep;
          const record: StoredMfaRecord = {
            enabled: Boolean(raw.enabled),
            encryptedSecret: typeof raw.encryptedSecret === 'string' ? raw.encryptedSecret : undefined,
            pendingEncryptedSecret:
              typeof raw.pendingEncryptedSecret === 'string' ? raw.pendingEncryptedSecret : undefined,
            recoveryCodeHashes: Array.isArray(raw.recoveryCodeHashes)
              ? raw.recoveryCodeHashes.filter((h): h is string => typeof h === 'string')
              : [],
            enrolledAt: typeof raw.enrolledAt === 'string' ? raw.enrolledAt : undefined,
            lastVerifiedAt: typeof raw.lastVerifiedAt === 'string' ? raw.lastVerifiedAt : undefined,
            lastUsedCounterStep: mergedStep
          };
          this.memoryStore.set(userId, record);
          return record;
        }
      } catch (err) {
        logger.error('MFA metadata read failed', { error: String(err) });
        if (env.NODE_ENV === 'production') {
          throw new AppError({
            message: 'Authentication MFA verification store unavailable. Please retry shortly.',
            code: ErrorCode.SERVICE_UNAVAILABLE,
            statusCode: 503
          });
        }
      }
    }
    if (env.NODE_ENV === 'production' && (!db || !isUuid(userId))) {
      throw new AppError({
        message: 'MFA store requires a verified database connection and UUID user identity in production.',
        code: ErrorCode.SERVICE_UNAVAILABLE,
        statusCode: 503
      });
    }
    return (
      this.memoryStore.get(userId) || {
        enabled: false,
        recoveryCodeHashes: []
      }
    );
  }

  private async writeRecord(userId: string, record: StoredMfaRecord): Promise<void> {
    const db = getDatabase();
    if (db && isUuid(userId)) {
      try {
        const rows = await db
          .select({ metadata: users.metadata })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1);
        if (rows && rows.length > 0 && rows[0]) {
          const existingMeta = (rows[0].metadata || {}) as Record<string, any>;
          await db
            .update(users)
            .set({
              metadata: {
                ...existingMeta,
                mfa: record
              },
              updatedAt: new Date()
            })
            .where(eq(users.id, userId));
        } else if (env.NODE_ENV === 'production') {
          throw new AppError({
            message: 'Cannot persist MFA state: user account record not found.',
            code: ErrorCode.NOT_FOUND,
            statusCode: 404
          });
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        logger.error('MFA metadata write failed', { error: String(err) });
        if (env.NODE_ENV === 'production') {
          throw new AppError({
            message: 'Authentication MFA verification store failed to persist state.',
            code: ErrorCode.SERVICE_UNAVAILABLE,
            statusCode: 503
          });
        }
      }
    } else if (env.NODE_ENV === 'production') {
      throw new AppError({
        message: 'MFA persistence requires a verified database connection and UUID user identity in production.',
        code: ErrorCode.SERVICE_UNAVAILABLE,
        statusCode: 503
      });
    }
    this.memoryStore.set(userId, record);
  }

  async getStatus(userId: string): Promise<{
    enabled: boolean;
    pendingEnrollment: boolean;
    enrolledAt: string | null;
    recoveryCodesRemaining: number;
  }> {
    const rec = await this.readRecord(userId);
    return {
      enabled: rec.enabled,
      pendingEnrollment: Boolean(rec.pendingEncryptedSecret && !rec.enabled),
      enrolledAt: rec.enrolledAt || null,
      recoveryCodesRemaining: rec.recoveryCodeHashes.length
    };
  }

  async isMfaEnabled(userId: string): Promise<boolean> {
    const rec = await this.readRecord(userId);
    return Boolean(rec.enabled && rec.encryptedSecret);
  }

  async startEnrollment(userId: string, email: string): Promise<{
    secret: string;
    otpauthUri: string;
  }> {
    const existing = await this.readRecord(userId);
    if (existing.enabled) {
      throw new Error('MFA is already enabled for this account. Disable it first to re-enroll.');
    }
    const secret = generateTotpSecret(20);
    await this.writeRecord(userId, {
      ...existing,
      enabled: false,
      pendingEncryptedSecret: encryptSecret(secret)
    });
    return {
      secret,
      otpauthUri: buildOtpAuthUri({ secret, accountName: email })
    };
  }

  async confirmEnrollment(userId: string, totpCode: string): Promise<{
    enabled: boolean;
    recoveryCodes: string[];
    enrolledAt: string;
  }> {
    const rec = await this.readRecord(userId);
    if (!rec.pendingEncryptedSecret) {
      throw new Error('No pending MFA enrollment found. Call /api/v1/auth/mfa/enroll first.');
    }
    const secret = decryptSecret(rec.pendingEncryptedSecret);
    if (!secret) {
      throw new Error('Unable to decrypt pending MFA secret.');
    }
    const verification = verifyTotpCodeWithStep(secret, totpCode, { window: 1 });
    if (!verification.valid || verification.matchedStep === null) {
      throw new Error('Invalid TOTP code. Please verify your authenticator app clock and try again.');
    }

    const recoveryCodes = generateRecoveryCodes(8);
    const enrolledAt = new Date().toISOString();
    await this.writeRecord(userId, {
      enabled: true,
      encryptedSecret: rec.pendingEncryptedSecret,
      pendingEncryptedSecret: undefined,
      recoveryCodeHashes: recoveryCodes.map(hashRecoveryCode),
      enrolledAt,
      lastVerifiedAt: enrolledAt,
      lastUsedCounterStep: verification.matchedStep
    });

    return {
      enabled: true,
      recoveryCodes,
      enrolledAt
    };
  }

  async verifyChallenge(
    userId: string,
    input: { totpCode?: string | undefined; recoveryCode?: string | undefined }
  ): Promise<{ verified: boolean; method: 'TOTP' | 'RECOVERY_CODE' | null; reason?: string }> {
    const rec = await this.readRecord(userId);
    if (!rec.enabled || !rec.encryptedSecret) {
      return { verified: false, method: null, reason: 'MFA is not enabled for this account.' };
    }

    if (input.totpCode) {
      const secret = decryptSecret(rec.encryptedSecret);
      if (!secret) {
        return { verified: false, method: null, reason: 'MFA secret unavailable.' };
      }
      const res = verifyTotpCodeWithStep(secret, input.totpCode, { window: 1 });
      if (!res.valid || res.matchedStep === null) {
        return { verified: false, method: null, reason: 'Invalid authenticator verification code.' };
      }
      const cacheKey = `mfa:last-step:${userId}`;
      const cachedStepRaw = await distributedCache.get<number>(cacheKey);
      const cachedStep = typeof cachedStepRaw === 'number' && Number.isFinite(cachedStepRaw) ? cachedStepRaw : undefined;
      const effectiveLastStep =
        rec.lastUsedCounterStep !== undefined && cachedStep !== undefined
          ? Math.max(rec.lastUsedCounterStep, cachedStep)
          : rec.lastUsedCounterStep ?? cachedStep;
      if (effectiveLastStep !== undefined && res.matchedStep <= effectiveLastStep) {
        return { verified: false, method: null, reason: 'TOTP code already used. Wait for the next 30-second code.' };
      }
      await distributedCache.set(cacheKey, res.matchedStep, 120);
      await this.writeRecord(userId, {
        ...rec,
        lastVerifiedAt: new Date().toISOString(),
        lastUsedCounterStep: res.matchedStep
      });
      return { verified: true, method: 'TOTP' };
    }

    if (input.recoveryCode) {
      const rcRes = verifyAndConsumeRecoveryCode(input.recoveryCode, rec.recoveryCodeHashes);
      if (!rcRes.matched) {
        return { verified: false, method: null, reason: 'Invalid or already consumed recovery code.' };
      }
      await this.writeRecord(userId, {
        ...rec,
        recoveryCodeHashes: rcRes.remaining,
        lastVerifiedAt: new Date().toISOString()
      });
      return { verified: true, method: 'RECOVERY_CODE' };
    }

    return { verified: false, method: null, reason: 'Provide either a 6-digit totpCode or a recoveryCode.' };
  }

  async disable(
    userId: string,
    input: { totpCode?: string | undefined; recoveryCode?: string | undefined }
  ): Promise<boolean> {
    const check = await this.verifyChallenge(userId, input);
    if (!check.verified) {
      throw new Error(check.reason || 'MFA verification failed.');
    }
    await this.writeRecord(userId, {
      enabled: false,
      encryptedSecret: undefined,
      pendingEncryptedSecret: undefined,
      recoveryCodeHashes: []
    });
    return true;
  }
}

export const mfaService = new MfaService();
