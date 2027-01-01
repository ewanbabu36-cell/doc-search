import { getApiBaseUrl } from '../utils/portal-urls.js';
import { secureFetch } from '../utils/secure-fetch.js';

/**
 * Patient App - WebRTC Telemedicine Client (TURN/STUN Configurable + SSE Signaling)
 * Removes procedural canvas fallback in production and replaces 800ms polling with SSE.
 */

export interface TeleLivePrescription {
  diagnosis: string;
  vitals: { bp: string; pulse: number; spo2: number; temp: string };
  medications: Array<{ drug: string; genericName: string; dose: string; days: string; savingsPercent: number }>;
  doctorAdvice: string;
}

export interface TeleSignalPacket {
  id: string;
  senderRole: 'DOCTOR' | 'PATIENT';
  type: 'OFFER' | 'ANSWER' | 'ICE_CANDIDATE' | 'CALL_STATUS' | 'RX_SYNC' | 'END_CALL';
  payload: unknown;
  timestamp: string;
}

export function getConfiguredIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [];
  const envObj = (typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string | undefined> }).env) || {};

  const stunRaw = envObj['VITE_STUN_SERVER_URLS'] || 'stun:stun.l.google.com:19302';
  const stunUrls = stunRaw
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);
  if (stunUrls.length > 0) {
    servers.push({ urls: stunUrls });
  }

  const turnUrl = envObj['VITE_TURN_SERVER_URL']?.trim();
  if (turnUrl) {
    const entry: RTCIceServer = { urls: turnUrl };
    if (envObj['VITE_TURN_USERNAME']) entry.username = envObj['VITE_TURN_USERNAME'];
    if (envObj['VITE_TURN_CREDENTIAL']) entry.credential = envObj['VITE_TURN_CREDENTIAL'];
    servers.push(entry);
  }

  return servers;
}

export class TelemedicineWebRtcClient {
  private gatewayBaseUrl: string;
  private eventSource: EventSource | null = null;
  private pollInterval: ReturnType<typeof setInterval> | null = null;
  private lastPolledTime: string = new Date(0).toISOString();

  constructor(gatewayBaseUrl?: string) {
    this.gatewayBaseUrl = gatewayBaseUrl || getApiBaseUrl();
  }

  public createPeerConnection(): RTCPeerConnection {
    return new RTCPeerConnection({
      iceServers: getConfiguredIceServers(),
      iceCandidatePoolSize: 4
    });
  }

  public async joinSession(callId: string, doctorName: string, patientName: string): Promise<unknown> {
    const res = await secureFetch(`${this.gatewayBaseUrl}/api/v1/telemedicine/session/initiate`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callId, doctorName, patientName })
    });
    if (!res.ok) {
      throw new Error(`Failed to join telemedicine session (HTTP ${res.status})`);
    }
    const data = (await res.json()) as { session?: unknown };
    return data?.session ?? null;
  }

  public async sendSignal(
    callId: string,
    senderRole: 'DOCTOR' | 'PATIENT',
    type: TeleSignalPacket['type'],
    payload: unknown
  ): Promise<boolean> {
    const res = await secureFetch(`${this.gatewayBaseUrl}/api/v1/telemedicine/signal/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callId, senderRole, type, payload })
    });
    return res.ok;
  }

  /**
   * Connects to real-time SSE signaling stream backed by Redis Pub/Sub.
   * Falls back to 2.5s polling only if EventSource fails or is unavailable.
   */
  public startSignalStream(
    callId: string,
    myRole: 'DOCTOR' | 'PATIENT',
    callbacks: {
      onSignal?: (packet: TeleSignalPacket) => void;
      onRxSync?: (rx: TeleLivePrescription) => void;
      onStatusChange?: (status: string) => void;
      onError?: (err: Error) => void;
    }
  ): () => void {
    this.stopSignalPolling();

    if (typeof EventSource !== 'undefined') {
      const streamUrl = `${this.gatewayBaseUrl}/api/v1/telemedicine/signal/stream/${encodeURIComponent(callId)}?role=${myRole}`;
      try {
        const es = new EventSource(streamUrl, { withCredentials: true });
        this.eventSource = es;

        es.addEventListener('signal', (evt) => {
          try {
            const packet = JSON.parse((evt as MessageEvent).data) as TeleSignalPacket;
            if (packet.type === 'RX_SYNC' && callbacks.onRxSync) {
              callbacks.onRxSync(packet.payload as TeleLivePrescription);
            }
            callbacks.onSignal?.(packet);
          } catch {
            // Ignore malformed frame
          }
        });

        es.addEventListener('status', (evt) => {
          try {
            const payload = JSON.parse((evt as MessageEvent).data) as {
              status?: string;
              livePrescription?: TeleLivePrescription | null;
            };
            if (payload.status) callbacks.onStatusChange?.(payload.status);
            if (payload.livePrescription && callbacks.onRxSync) callbacks.onRxSync(payload.livePrescription);
          } catch {
            // Ignore malformed frame
          }
        });

        es.onerror = () => {
          callbacks.onError?.(new Error('Real-time signaling stream disconnected; switching to fallback poll.'));
          es.close();
          if (this.eventSource === es) {
            this.eventSource = null;
            this.startSignalPolling(callId, myRole, callbacks, 2500);
          }
        };

        return () => this.stopSignalPolling();
      } catch {
        // Fall through to polling fallback
      }
    }

    return this.startSignalPolling(callId, myRole, callbacks, 2500);
  }

  public startSignalPolling(
    callId: string,
    myRole: 'DOCTOR' | 'PATIENT',
    callbacks: {
      onSignal?: (packet: TeleSignalPacket) => void;
      onRxSync?: (rx: TeleLivePrescription) => void;
      onStatusChange?: (status: string) => void;
    },
    intervalMs = 2500
  ): () => void {
    this.stopSignalPolling();

    const checkSignals = async () => {
      try {
        const url = `${this.gatewayBaseUrl}/api/v1/telemedicine/signal/poll/${encodeURIComponent(callId)}?role=${myRole}&since=${encodeURIComponent(
          this.lastPolledTime
        )}`;
        const res = await secureFetch(url);
        if (!res.ok) return;
        const data = (await res.json()) as {
          latestTimestamp?: string;
          status?: string;
          livePrescription?: TeleLivePrescription;
          signals?: TeleSignalPacket[];
        };
        if (data.latestTimestamp) this.lastPolledTime = data.latestTimestamp;
        if (data.status) callbacks.onStatusChange?.(data.status);
        if (data.livePrescription) callbacks.onRxSync?.(data.livePrescription);
        if (Array.isArray(data.signals)) {
          for (const sig of data.signals) {
            if (sig.type === 'RX_SYNC') callbacks.onRxSync?.(sig.payload as TeleLivePrescription);
            callbacks.onSignal?.(sig);
          }
        }
      } catch {
        // Non-fatal network hiccup
      }
    };

    this.pollInterval = setInterval(() => void checkSignals(), intervalMs);
    void checkSignals();
    return () => this.stopSignalPolling();
  }

  public stopSignalPolling() {
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    if (this.pollInterval) {
      clearInterval(this.pollInterval);
      this.pollInterval = null;
    }
  }

  /**
   * Requests real camera/microphone stream. Never substitutes fake procedural canvas video in production.
   */
  public async getMediaStream(requestAudio = true, requestVideo = true): Promise<MediaStream> {
    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera and microphone access is not supported in this browser or context (HTTPS required).');
    }

    try {
      return await navigator.mediaDevices.getUserMedia({
        video: requestVideo ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } : false,
        audio: requestAudio
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`Camera/microphone permission denied or device unavailable: ${msg}`);
    }
  }

  public async endSession(callId: string, durationSeconds: number, summaryNotes?: string): Promise<unknown> {
    this.stopSignalPolling();
    const res = await secureFetch(`${this.gatewayBaseUrl}/api/v1/telemedicine/session/end`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callId, durationSeconds, summaryNotes })
    });
    if (!res.ok) {
      throw new Error(`Failed to end telemedicine session (HTTP ${res.status})`);
    }
    return await res.json();
  }
}

export const telemedicineWebRtcClient = new TelemedicineWebRtcClient();
