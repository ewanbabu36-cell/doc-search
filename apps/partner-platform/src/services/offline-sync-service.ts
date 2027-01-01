import { secureFetch } from './api-client.js';
import { blackoutCrdtVault } from './blackout-crdt-vault.js';

/**
 * DOCSEARCH OFFLINE-FIRST PWA QUEUE & BATCH REPLAY SYNCHRONIZER
 * Zero PHI in localStorage: stores offline tokens/receipts in AES-GCM encrypted IndexedDB
 * using Hybrid Logical Clock ordering (`tickHlc`) and CSPRNG UUID idempotency keys.
 */

export interface OfflineTokenItem {
  id: string;
  idempotencyKey: string;
  hlcTimestamp: string;
  patientName: string;
  patientPhone: string;
  departmentId: string;
  departmentName: string;
  doctorName: string;
  tokenNumber: string;
  consultationFee: number;
  paymentMode: 'CASH' | 'UPI_QR_OFFLINE';
  timestamp: string;
  syncStatus: 'QUEUED' | 'SYNCED' | 'FAILED';
}

export interface OfflineReceiptItem {
  id: string;
  idempotencyKey: string;
  hlcTimestamp: string;
  receiptNumber: string;
  patientName: string;
  amount: number;
  cashierName: string;
  paymentMode: 'CASH';
  timestamp: string;
  syncStatus: 'QUEUED' | 'SYNCED' | 'FAILED';
}

export interface OfflineSyncState {
  isOnline: boolean;
  pendingTokensCount: number;
  pendingReceiptsCount: number;
  isSyncing: boolean;
  lastSyncTimestamp: string | undefined;
}

export type SyncStatusListener = (state: OfflineSyncState) => void;

const VAULT_DB_NAME = 'docsearch_offline_ops_encrypted_v1';
const STORE_TOKENS = 'encrypted_tokens';
const STORE_RECEIPTS = 'encrypted_receipts';
const STORE_KEY = 'crypto_meta';

function randomUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

class OfflineSyncService {
  private isOnline: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private pendingTokens: OfflineTokenItem[] = [];
  private pendingReceipts: OfflineReceiptItem[] = [];
  private listeners: Set<SyncStatusListener> = new Set();
  private isSyncing = false;
  private lastSyncTimestamp: string | undefined = undefined;
  private dbPromise: Promise<IDBDatabase> | null = null;
  private cryptoKeyPromise: Promise<CryptoKey | null> | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      // Purge any legacy plaintext PHI keys from localStorage immediately.
      try {
        localStorage.removeItem('docsearch_offline_tokens');
        localStorage.removeItem('docsearch_offline_receipts');
      } catch {
        // Ignore storage restrictions
      }

      void this.hydrateFromEncryptedVault();

      window.addEventListener('online', () => {
        this.isOnline = true;
        this.notifyListeners();
        void this.replayOfflineMutations();
      });

      window.addEventListener('offline', () => {
        this.isOnline = false;
        this.notifyListeners();
      });
    }
  }

  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = indexedDB.open(VAULT_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_TOKENS)) db.createObjectStore(STORE_TOKENS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORE_RECEIPTS)) db.createObjectStore(STORE_RECEIPTS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORE_KEY)) db.createObjectStore(STORE_KEY, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return this.dbPromise;
  }

  private async getOrCreateEncryptionKey(): Promise<CryptoKey | null> {
    if (typeof crypto === 'undefined' || !crypto.subtle) return null;
    if (this.cryptoKeyPromise) return this.cryptoKeyPromise;
    this.cryptoKeyPromise = (async () => {
      const db = await this.openDb();
      const existing = await new Promise<CryptoKey | null>((resolve) => {
        const tx = db.transaction([STORE_KEY], 'readonly');
        const req = tx.objectStore(STORE_KEY).get('aes-gcm-key');
        req.onsuccess = () => resolve((req.result?.key as CryptoKey) || null);
        req.onerror = () => resolve(null);
      });
      if (existing) return existing;

      const generated = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([STORE_KEY], 'readwrite');
        tx.objectStore(STORE_KEY).put({ id: 'aes-gcm-key', key: generated });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return generated;
    })();
    return this.cryptoKeyPromise;
  }

  private async encryptPayload(value: unknown): Promise<{ iv: string; cipher: string } | null> {
    const key = await this.getOrCreateEncryptionKey();
    if (!key) return null;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(JSON.stringify(value));
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
    return { iv: bytesToBase64(iv), cipher: bytesToBase64(new Uint8Array(encrypted)) };
  }

  private async decryptPayload<T>(envelope: { iv: string; cipher: string }): Promise<T | null> {
    const key = await this.getOrCreateEncryptionKey();
    if (!key) return null;
    const iv = base64ToBytes(envelope.iv);
    const cipher = base64ToBytes(envelope.cipher);
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(iv) },
      key,
      new Uint8Array(cipher)
    );
    return JSON.parse(new TextDecoder().decode(plain)) as T;
  }

  private async hydrateFromEncryptedVault(): Promise<void> {
    try {
      const db = await this.openDb();
      const readAll = (storeName: string) =>
        new Promise<Array<{ id: string; iv: string; cipher: string }>>((resolve) => {
          const tx = db.transaction([storeName], 'readonly');
          const req = tx.objectStore(storeName).getAll();
          req.onsuccess = () => resolve((req.result as Array<{ id: string; iv: string; cipher: string }>) || []);
          req.onerror = () => resolve([]);
        });

      const [tokRows, recRows] = await Promise.all([readAll(STORE_TOKENS), readAll(STORE_RECEIPTS)]);
      const tokens: OfflineTokenItem[] = [];
      for (const r of tokRows) {
        const dec = await this.decryptPayload<OfflineTokenItem>(r);
        if (dec) tokens.push(dec);
      }
      const receipts: OfflineReceiptItem[] = [];
      for (const r of recRows) {
        const dec = await this.decryptPayload<OfflineReceiptItem>(r);
        if (dec) receipts.push(dec);
      }
      this.pendingTokens = tokens;
      this.pendingReceipts = receipts;
      this.notifyListeners();
    } catch {
      // Keep in-memory queue only if IndexedDB unavailable
    }
  }

  private async persistQueue(): Promise<void> {
    try {
      const db = await this.openDb();
      const writeStore = async (storeName: string, items: Array<{ id: string }>) => {
        const encryptedRows: Array<{ id: string; iv: string; cipher: string }> = [];
        for (const item of items) {
          const enc = await this.encryptPayload(item);
          if (enc) encryptedRows.push({ id: item.id, ...enc });
        }
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction([storeName], 'readwrite');
          const store = tx.objectStore(storeName);
          store.clear();
          for (const row of encryptedRows) store.put(row);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      };
      await Promise.all([
        writeStore(STORE_TOKENS, this.pendingTokens),
        writeStore(STORE_RECEIPTS, this.pendingReceipts)
      ]);
    } catch {
      // Never fall back to unencrypted localStorage for PHI.
    }
  }

  public subscribe(listener: SyncStatusListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => this.listeners.delete(listener);
  }

  private notifyListeners() {
    const state = this.getState();
    this.listeners.forEach((l) => l(state));
  }

  public getState(): OfflineSyncState {
    return {
      isOnline: this.isOnline,
      pendingTokensCount: this.pendingTokens.filter((t) => t.syncStatus === 'QUEUED').length,
      pendingReceiptsCount: this.pendingReceipts.filter((r) => r.syncStatus === 'QUEUED').length,
      isSyncing: this.isSyncing,
      lastSyncTimestamp: this.lastSyncTimestamp
    };
  }

  public async issueOfflineToken(payload: {
    patientName: string;
    patientPhone: string;
    departmentName: string;
    doctorName: string;
    consultationFee?: number;
    paymentMode?: 'CASH' | 'UPI_QR_OFFLINE';
  }): Promise<OfflineTokenItem> {
    const id = randomUuid();
    const hlc = blackoutCrdtVault.nextHlcTimestamp();
    const tokenNum = `OFF-${hlc.encoded.slice(-8).toUpperCase()}`;

    const item: OfflineTokenItem = {
      id,
      idempotencyKey: `IDEM-TOKEN-${id}`,
      hlcTimestamp: hlc.encoded,
      patientName: payload.patientName,
      patientPhone: payload.patientPhone,
      departmentId: 'dept-gen-opd',
      departmentName: payload.departmentName,
      doctorName: payload.doctorName,
      tokenNumber: tokenNum,
      consultationFee: payload.consultationFee ?? 0,
      paymentMode: payload.paymentMode || 'CASH',
      timestamp: new Date().toISOString(),
      syncStatus: 'QUEUED'
    };

    this.pendingTokens.push(item);
    await this.persistQueue();
    this.notifyListeners();

    if (this.isOnline) {
      void this.replayOfflineMutations();
    }

    return item;
  }

  public async issueOfflineReceipt(payload: {
    patientName: string;
    amount: number;
    cashierName: string;
  }): Promise<OfflineReceiptItem> {
    const id = randomUuid();
    const hlc = blackoutCrdtVault.nextHlcTimestamp();
    const receiptNum = `REC-OFF-${id.slice(0, 8).toUpperCase()}`;

    const item: OfflineReceiptItem = {
      id,
      idempotencyKey: `IDEM-REC-${id}`,
      hlcTimestamp: hlc.encoded,
      receiptNumber: receiptNum,
      patientName: payload.patientName,
      amount: payload.amount,
      cashierName: payload.cashierName,
      paymentMode: 'CASH',
      timestamp: new Date().toISOString(),
      syncStatus: 'QUEUED'
    };

    this.pendingReceipts.push(item);
    await this.persistQueue();
    this.notifyListeners();

    if (this.isOnline) {
      void this.replayOfflineMutations();
    }

    return item;
  }

  public async replayOfflineMutations(): Promise<{
    syncedTokens: number;
    syncedReceipts: number;
  }> {
    const queuedTokens = this.pendingTokens.filter((t) => t.syncStatus === 'QUEUED');
    const queuedReceipts = this.pendingReceipts.filter((r) => r.syncStatus === 'QUEUED');

    if (queuedTokens.length === 0 && queuedReceipts.length === 0) {
      return { syncedTokens: 0, syncedReceipts: 0 };
    }

    this.isSyncing = true;
    this.notifyListeners();

    try {
      const response = await secureFetch('/api/v1/partner/offline-sync/batch-replay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tokens: queuedTokens,
          receipts: queuedReceipts
        })
      });

      if (response.ok) {
        queuedTokens.forEach((t) => {
          t.syncStatus = 'SYNCED';
        });
        queuedReceipts.forEach((r) => {
          r.syncStatus = 'SYNCED';
        });

        this.pendingTokens = this.pendingTokens.filter((t) => t.syncStatus === 'QUEUED');
        this.pendingReceipts = this.pendingReceipts.filter((r) => r.syncStatus === 'QUEUED');
        this.lastSyncTimestamp = new Date().toISOString();
        await this.persistQueue();
      }
    } catch {
      // Remain safely encrypted in IndexedDB queue while offline
    } finally {
      this.isSyncing = false;
      this.notifyListeners();
    }

    return {
      syncedTokens: queuedTokens.length,
      syncedReceipts: queuedReceipts.length
    };
  }
}

export const offlineSyncService = new OfflineSyncService();
