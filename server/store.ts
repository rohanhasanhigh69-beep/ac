import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  AcMode,
  AcState,
  ActivityEntry,
  DeviceConfig,
  FanSpeed,
  ScheduledTimer,
  SwingVertical,
  TransportMode,
} from '../src/shared/acLogic';
import { GreeCloudRegion, getGreeCloudConfigStatus } from './greeCloudClient';

export interface StoredTokenRecord {
  id: string;
  label: string;
  prefix: string;
  salt: string;
  hash: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface PersistedStoreData {
  acState: AcState;
  device: {
    model: string;
    name: string;
    ip: string;
    mac: string;
    lanKey: string;
    cipherVersion: 'v1' | 'v2';
    transportMode: TransportMode;
    cloudRegion: GreeCloudRegion;
    cloudUsername: string;
    cloudPassword: string;
    lastConnectedAt: string | null;
    lastError: string | null;
  };
  timers: ScheduledTimer[];
  activity: ActivityEntry[];
  auth: {
    adminPasscodeSalt: string | null;
    adminPasscodeHash: string | null;
    tokens: StoredTokenRecord[];
  };
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'gree-controller-state.json');

function createDefaultStore(): PersistedStoreData {
  const now = new Date().toISOString();
  return {
    acState: {
      model: process.env.GREE_AC_MODEL || 'GS-18XZNA3V/I',
      power: false,
      targetTemp: 24,
      indoorTemp: 27,
      mode: AcMode.Cool,
      fanSpeed: FanSpeed.Auto,
      swingVertical: SwingVertical.Default,
      displayLight: true,
      quiet: false,
      turbo: false,
      eco: false,
      health: false,
      updatedAt: now,
      lastSyncedVia: 'local_state',
    },
    device: {
      model: process.env.GREE_AC_MODEL || 'GS-18XZNA3V/I',
      name: 'Bedroom GREE Inverter',
      ip: process.env.GREE_AC_IP || '',
      mac: process.env.GREE_AC_MAC || '',
      lanKey: process.env.GREE_AC_KEY || '',
      cipherVersion: 'v1',
      transportMode: 'auto',
      cloudRegion: (process.env.GREE_CLOUD_REGION as GreeCloudRegion) || 'ap',
      cloudUsername: process.env.GREE_CLOUD_USERNAME || '',
      cloudPassword: process.env.GREE_CLOUD_PASSWORD || '',
      lastConnectedAt: null,
      lastError: null,
    },
    timers: [],
    activity: [
      {
        id: crypto.randomUUID(),
        timestamp: now,
        source: 'scheduler',
        action: 'Controller Initialized',
        detail:
          'Persistent scheduler & GREE GS-18XZNA3V/I command engine ready.',
        transport: 'backend_scheduler',
        outcome: 'delivered',
      },
    ],
    auth: {
      adminPasscodeSalt: null,
      adminPasscodeHash: null,
      tokens: [],
    },
  };
}

let cachedStore: PersistedStoreData | null = null;
let writeChain: Promise<void> = Promise.resolve();

export async function loadStore(): Promise<PersistedStoreData> {
  if (cachedStore) return cachedStore;

  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedStoreData>;
    const defaults = createDefaultStore();
    cachedStore = {
      acState: { ...defaults.acState, ...(parsed.acState ?? {}) },
      device: { ...defaults.device, ...(parsed.device ?? {}) },
      timers: Array.isArray(parsed.timers) ? parsed.timers : [],
      activity: Array.isArray(parsed.activity)
        ? parsed.activity
        : defaults.activity,
      auth: {
        adminPasscodeSalt: parsed.auth?.adminPasscodeSalt ?? null,
        adminPasscodeHash: parsed.auth?.adminPasscodeHash ?? null,
        tokens: Array.isArray(parsed.auth?.tokens) ? parsed.auth!.tokens : [],
      },
    };
  } catch {
    cachedStore = createDefaultStore();
    await persistStore(cachedStore);
  }
  return cachedStore;
}

export async function persistStore(data: PersistedStoreData): Promise<void> {
  cachedStore = data;
  writeChain = writeChain.then(async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmpFile = `${DATA_FILE}.tmp.${process.pid}`;
    await fs.writeFile(tmpFile, JSON.stringify(data, null, 2), 'utf8');
    await fs.rename(tmpFile, DATA_FILE);
  });
  await writeChain;
}

export function sanitizeDeviceConfig(store: PersistedStoreData): DeviceConfig {
  const cloudStatus = getGreeCloudConfigStatus({
    region: store.device.cloudRegion,
    username: store.device.cloudUsername,
    password: store.device.cloudPassword,
  });

  const hasLan = Boolean(
    store.device.ip && store.device.mac && store.device.lanKey,
  );
  let connectionStatus: DeviceConfig['connectionStatus'] = 'awaiting_hardware';
  if (store.device.lastError) {
    connectionStatus = 'error';
  } else if (hasLan && store.device.transportMode !== 'cloud') {
    connectionStatus = 'lan_connected';
  } else if (cloudStatus.hasAppSecret && cloudStatus.hasUserCredentials) {
    connectionStatus = 'cloud_connected';
  }

  return {
    model: store.device.model,
    name: store.device.name,
    ip: store.device.ip,
    mac: store.device.mac,
    hasLanKey: Boolean(store.device.lanKey),
    cipherVersion: store.device.cipherVersion ?? 'v1',
    transportMode: store.device.transportMode,
    cloudRegion: store.device.cloudRegion,
    cloudUsername: store.device.cloudUsername,
    hasCloudPassword: Boolean(store.device.cloudPassword),
    hasCloudAppSecret: cloudStatus.hasAppSecret,
    connectionStatus,
    lastConnectedAt: store.device.lastConnectedAt,
    lastError: store.device.lastError,
  };
}

export function appendActivity(
  store: PersistedStoreData,
  entry: Omit<ActivityEntry, 'id' | 'timestamp'>,
): ActivityEntry {
  const full: ActivityEntry = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    ...entry,
  };
  store.activity = [full, ...store.activity].slice(0, 40);
  return full;
}
