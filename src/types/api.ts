import {
  AcState,
  ActivityEntry,
  DeviceConfig,
  ScheduledTimer,
} from '../shared/acLogic';

export interface AuthTokenSummary {
  id: string;
  label: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface AuthStatusResponse {
  protected: boolean;
  mode: 'env_secret' | 'claimed_passcode' | 'unclaimed_preview';
  tokenCount: number;
  tokens: AuthTokenSummary[];
  authorized: boolean;
}

export interface AcStatusSnapshot {
  acState: AcState;
  device: DeviceConfig;
  cloudNote: string;
  timers: ScheduledTimer[];
  activity: ActivityEntry[];
}

export interface CloudStatusInfo {
  hasAppSecret: boolean;
  hasUserCredentials: boolean;
  host: string;
  note: string;
}

export interface IosProjectFile {
  path: string;
  language: 'swift' | 'yaml' | 'plist' | 'xml' | 'markdown';
  content: string;
}

export class ApiClient {
  private bearerToken: string | null = null;

  setBearerToken(token: string | null) {
    this.bearerToken = token;
  }

  getBearerToken(): string | null {
    return this.bearerToken;
  }

  async request<T>(url: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    if (!headers.has('Content-Type') && init.body) {
      headers.set('Content-Type', 'application/json');
    }
    if (this.bearerToken) {
      headers.set('Authorization', `Bearer ${this.bearerToken}`);
    }

    const res = await fetch(url, { ...init, headers });
    const text = await res.text();
    const data = text ? (JSON.parse(text) as Record<string, unknown>) : {};

    if (!res.ok) {
      throw new Error(
        typeof data.error === 'string'
          ? data.error
          : typeof data.message === 'string'
            ? data.message
            : `Request failed with HTTP ${res.status}`,
      );
    }
    return data as T;
  }
}

export const apiClient = new ApiClient();
