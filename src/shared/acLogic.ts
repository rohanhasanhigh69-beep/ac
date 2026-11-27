export enum AcMode {
  Auto = 0,
  Cool = 1,
  Dry = 2,
  Fan = 3,
  Heat = 4,
}

export enum FanSpeed {
  Auto = 0,
  Low = 1,
  MediumLow = 2,
  Medium = 3,
  MediumHigh = 4,
  High = 5,
}

export enum SwingVertical {
  Default = 0,
  Full = 1,
  FixedTop = 2,
  FixedUpperMid = 3,
  FixedMid = 4,
  FixedLowerMid = 5,
  FixedBottom = 6,
}

export type TransportMode = 'auto' | 'lan' | 'cloud';

export type TimerStatus = 'active' | 'executed' | 'cancelled' | 'failed';

export type CommandSource = 'dashboard' | 'siri' | 'scheduler' | 'api' | 'ios_app';

export interface AcState {
  model: string;
  power: boolean;
  targetTemp: number; // Celsius, 16..30
  indoorTemp: number | null;
  mode: AcMode;
  fanSpeed: FanSpeed;
  swingVertical: SwingVertical;
  displayLight: boolean;
  quiet: boolean;
  turbo: boolean;
  eco: boolean;
  health: boolean;
  updatedAt: string;
  lastSyncedVia: 'lan_udp' | 'gree_cloud' | 'local_state';
}

export interface ScheduledTimer {
  id: string;
  label: string;
  durationSeconds: number;
  createdAt: string;
  scheduledOffAt: string;
  status: TimerStatus;
  createdBy: CommandSource;
  executedAt?: string;
  cancelledAt?: string;
  cancelReason?: string;
  error?: string;
}

export interface ActivityEntry {
  id: string;
  timestamp: string;
  source: CommandSource;
  action: string;
  detail: string;
  transport: 'lan_udp' | 'gree_cloud' | 'backend_scheduler';
  outcome: 'delivered' | 'queued_local' | 'error';
}

export interface DeviceConfig {
  model: string;
  name: string;
  ip: string;
  mac: string;
  hasLanKey: boolean;
  cipherVersion: 'v1' | 'v2';
  transportMode: TransportMode;
  cloudRegion: 'ap' | 'eu' | 'na' | 'cn';
  cloudUsername: string;
  hasCloudPassword: boolean;
  hasCloudAppSecret: boolean;
  connectionStatus: 'lan_connected' | 'cloud_connected' | 'awaiting_hardware' | 'error';
  lastConnectedAt: string | null;
  lastError: string | null;
}

export const MIN_TEMP_C = 16;
export const MAX_TEMP_C = 30;

export const MODE_LABELS: Record<AcMode, string> = {
  [AcMode.Auto]: 'Auto',
  [AcMode.Cool]: 'Cool',
  [AcMode.Dry]: 'Dry',
  [AcMode.Fan]: 'Fan',
  [AcMode.Heat]: 'Heat',
};

export const FAN_LABELS: Record<FanSpeed, string> = {
  [FanSpeed.Auto]: 'Auto',
  [FanSpeed.Low]: 'Low',
  [FanSpeed.MediumLow]: 'Med-Low',
  [FanSpeed.Medium]: 'Medium',
  [FanSpeed.MediumHigh]: 'Med-High',
  [FanSpeed.High]: 'High',
};

export function clampTemperature(tempC: number): number {
  if (!Number.isFinite(tempC)) return 24;
  return Math.min(MAX_TEMP_C, Math.max(MIN_TEMP_C, Math.round(tempC)));
}

export function buildGreeCommandPayload(
  patch: Partial<
    Pick<
      AcState,
      | 'power'
      | 'targetTemp'
      | 'mode'
      | 'fanSpeed'
      | 'swingVertical'
      | 'displayLight'
      | 'quiet'
      | 'turbo'
      | 'eco'
      | 'health'
    >
  >,
): { opt: string[]; p: number[] } {
  const opt: string[] = [];
  const p: number[] = [];

  if (patch.power !== undefined) {
    opt.push('Pow');
    p.push(patch.power ? 1 : 0);
  }
  if (patch.mode !== undefined) {
    opt.push('Mod');
    p.push(patch.mode);
  }
  if (patch.targetTemp !== undefined) {
    opt.push('SetTem', 'TemUn', 'TemRec');
    p.push(clampTemperature(patch.targetTemp), 0, 0); // 0 = Celsius, TemRec = 0 (integer degree)
  }
  if (patch.fanSpeed !== undefined) {
    opt.push('WdSpd');
    p.push(patch.fanSpeed);
  }
  if (patch.swingVertical !== undefined) {
    opt.push('SwUpDn');
    p.push(patch.swingVertical);
  }
  if (patch.displayLight !== undefined) {
    opt.push('Lig');
    p.push(patch.displayLight ? 1 : 0);
  }
  if (patch.quiet !== undefined) {
    opt.push('Quiet');
    p.push(patch.quiet ? 1 : 0);
  }
  if (patch.turbo !== undefined) {
    opt.push('Tur');
    p.push(patch.turbo ? 1 : 0);
  }
  if (patch.eco !== undefined) {
    opt.push('SvSt');
    p.push(patch.eco ? 1 : 0);
  }
  if (patch.health !== undefined) {
    opt.push('Health');
    p.push(patch.health ? 1 : 0);
  }

  return { opt, p };
}

export const GREE_STATUS_COLUMNS = [
  'Pow',
  'Mod',
  'SetTem',
  'WdSpd',
  'TemUn',
  'SwUpDn',
  'Lig',
  'Quiet',
  'Tur',
  'SvSt',
  'Health',
  'TemSen',
] as const;

export function parseGreeStatusValues(
  cols: string[],
  dat: number[],
): Partial<AcState> {
  const map = new Map<string, number>();
  cols.forEach((col, idx) => {
    if (typeof dat[idx] === 'number') {
      map.set(col, dat[idx]);
    }
  });

  const result: Partial<AcState> = {};
  if (map.has('Pow')) result.power = map.get('Pow') === 1;
  if (map.has('Mod')) result.mode = map.get('Mod') as AcMode;
  if (map.has('SetTem')) result.targetTemp = clampTemperature(map.get('SetTem')!);
  if (map.has('WdSpd')) result.fanSpeed = map.get('WdSpd') as FanSpeed;
  if (map.has('SwUpDn')) result.swingVertical = map.get('SwUpDn') as SwingVertical;
  if (map.has('Lig')) result.displayLight = map.get('Lig') === 1;
  if (map.has('Quiet')) result.quiet = map.get('Quiet') === 1;
  if (map.has('Tur')) result.turbo = map.get('Tur') === 1;
  if (map.has('SvSt')) result.eco = map.get('SvSt') === 1;
  if (map.has('Health')) result.health = map.get('Health') === 1;
  if (map.has('TemSen')) {
    const raw = map.get('TemSen')!;
    // GREE indoor temperature sensor encodes Celsius + 40 on most split units
    result.indoorTemp = raw >= 40 ? raw - 40 : raw;
  }
  return result;
}

export function computeScheduledShutdown(
  durationSeconds: number,
  nowMs: number = Date.now(),
): {
  createdAt: string;
  scheduledOffAt: string;
  durationSeconds: number;
} {
  const safeSeconds = Math.max(60, Math.round(durationSeconds));
  const created = new Date(nowMs);
  const off = new Date(nowMs + safeSeconds * 1000);
  return {
    createdAt: created.toISOString(),
    scheduledOffAt: off.toISOString(),
    durationSeconds: safeSeconds,
  };
}

export function formatDurationHuman(totalSeconds: number): string {
  const clamped = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;

  const parts: string[] = [];
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  if (parts.length === 0 || (hours === 0 && minutes === 0 && seconds > 0)) {
    parts.push(`${seconds}s`);
  }
  return parts.join(' ');
}

export function formatCountdownHMS(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(remainingMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

export type ParsedSiriIntent =
  | {
      intent: 'turn_on_for_duration';
      durationSeconds: number;
      label: string;
      targetTemp?: number;
      mode?: AcMode;
    }
  | {
      intent: 'turn_on';
    }
  | {
      intent: 'turn_off';
    }
  | {
      intent: 'set_temperature';
      temperature: number;
    }
  | {
      intent: 'set_mode';
      mode: AcMode;
    }
  | {
      intent: 'set_fan_speed';
      fanSpeed: FanSpeed;
    }
  | {
      intent: 'cancel_timer';
    }
  | {
      intent: 'status';
    }
  | {
      intent: 'unknown';
      raw: string;
    };

export function parseDurationToSeconds(text: string): number | null {
  const normalized = text.toLowerCase().trim();

  if (/\bhalf\s+(?:an?\s+)?hour\b/.test(normalized)) {
    return 1800;
  }
  if (/\b(?:an|one)\s+hour\b/.test(normalized) && !/\d/.test(normalized)) {
    return 3600;
  }

  let totalSeconds = 0;
  let matched = false;

  const hourRegex = /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/gi;
  for (const match of normalized.matchAll(hourRegex)) {
    const val = Number.parseFloat(match[1]);
    if (Number.isFinite(val) && val > 0) {
      totalSeconds += Math.round(val * 3600);
      matched = true;
    }
  }

  const minRegex = /(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|m)\b/gi;
  for (const match of normalized.matchAll(minRegex)) {
    const val = Number.parseFloat(match[1]);
    if (Number.isFinite(val) && val > 0) {
      totalSeconds += Math.round(val * 60);
      matched = true;
    }
  }

  if (!matched || totalSeconds <= 0) return null;
  // Cap at 24 hours (86400s) for safety
  return Math.min(86400, Math.max(60, totalSeconds));
}

export function parseSiriCommand(input: string): ParsedSiriIntent {
  const cleaned = input
    .trim()
    .replace(/^(hey\s+siri|siri)[,\s]+/i, '')
    .trim();
  const lower = cleaned.toLowerCase();

  if (!lower) {
    return { intent: 'unknown', raw: input };
  }

  // Cancel timer intent
  if (
    /\b(cancel|stop|clear|remove|delete)\b.*\b(timer|schedule|shutdown)\b/.test(
      lower,
    )
  ) {
    return { intent: 'cancel_timer' };
  }

  // Turn on for duration (e.g. "turn on AC for 55 minutes", "turn on AC for 5 hours", "turn on AC at 23 degrees for 6 hours")
  if (
    /\b(turn\s+on|start|power\s+on|run|set\s+timer)\b/.test(lower) &&
    /\b(for|timer)\b/.test(lower)
  ) {
    const durationSeconds = parseDurationToSeconds(lower);
    if (durationSeconds !== null) {
      const tempMatch = lower.match(/\b(?:to|at)\s*(\d{2})\s*(?:degrees?|°|c\b)?/);
      const targetTemp = tempMatch
        ? clampTemperature(Number.parseInt(tempMatch[1], 10))
        : undefined;
      return {
        intent: 'turn_on_for_duration',
        durationSeconds,
        label: `Auto-OFF after ${formatDurationHuman(durationSeconds)}`,
        targetTemp,
      };
    }
  }

  // Standalone duration phrasing like "AC for 5 hours"
  if (/\bfor\b/.test(lower) && !/\bturn\s+off\b/.test(lower)) {
    const durationSeconds = parseDurationToSeconds(lower);
    if (durationSeconds !== null) {
      return {
        intent: 'turn_on_for_duration',
        durationSeconds,
        label: `Auto-OFF after ${formatDurationHuman(durationSeconds)}`,
      };
    }
  }

  // Turn off
  if (/\b(turn\s+off|power\s+off|shut\s+down|shut\s+off|stop\s+ac)\b/.test(lower)) {
    return { intent: 'turn_off' };
  }

  // Set temperature
  const setTempMatch = lower.match(
    /\b(?:set|change|make)\b.*?\b(\d{2})\s*(?:degrees?|°|celsius|c)?\b/,
  );
  if (setTempMatch) {
    return {
      intent: 'set_temperature',
      temperature: clampTemperature(Number.parseInt(setTempMatch[1], 10)),
    };
  }

  // Set fan speed
  if (/\bfan\b/.test(lower)) {
    if (/\bauto\b/.test(lower)) return { intent: 'set_fan_speed', fanSpeed: FanSpeed.Auto };
    if (/\bmed(?:ium)?[\s-]*high\b/.test(lower))
      return { intent: 'set_fan_speed', fanSpeed: FanSpeed.MediumHigh };
    if (/\bmed(?:ium)?[\s-]*low\b/.test(lower))
      return { intent: 'set_fan_speed', fanSpeed: FanSpeed.MediumLow };
    if (/\bhigh|max|fast\b/.test(lower))
      return { intent: 'set_fan_speed', fanSpeed: FanSpeed.High };
    if (/\bmed(?:ium)?\b/.test(lower))
      return { intent: 'set_fan_speed', fanSpeed: FanSpeed.Medium };
    if (/\blow|slow\b/.test(lower))
      return { intent: 'set_fan_speed', fanSpeed: FanSpeed.Low };
  }

  // Set operating mode
  if (/\bmode\b|\bswitch\s+to\b/.test(lower)) {
    if (/\bcool(?:ing)?\b/.test(lower)) return { intent: 'set_mode', mode: AcMode.Cool };
    if (/\bdry|dehumidif/.test(lower)) return { intent: 'set_mode', mode: AcMode.Dry };
    if (/\bfan\b/.test(lower)) return { intent: 'set_mode', mode: AcMode.Fan };
    if (/\bheat(?:ing)?\b/.test(lower)) return { intent: 'set_mode', mode: AcMode.Heat };
    if (/\bauto\b/.test(lower)) return { intent: 'set_mode', mode: AcMode.Auto };
  }

  // Turn on
  if (/\b(turn\s+on|power\s+on|start\s+ac)\b/.test(lower)) {
    return { intent: 'turn_on' };
  }

  // Status
  if (/\b(status|state|temperature|is\s+the\s+ac\s+on)\b/.test(lower)) {
    return { intent: 'status' };
  }

  return { intent: 'unknown', raw: input };
}
