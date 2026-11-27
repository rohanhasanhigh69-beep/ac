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
      fanSpeed?: FanSpeed;
      displayLight?: boolean;
    }
  | {
      intent: 'turn_on';
      targetTemp?: number;
      mode?: AcMode;
      fanSpeed?: FanSpeed;
      displayLight?: boolean;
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
      intent: 'set_display_light';
      displayLight: boolean;
    }
  | {
      intent: 'set_feature';
      feature: 'turbo' | 'quiet' | 'eco' | 'health';
      enabled: boolean;
    }
  | {
      intent: 'set_swing';
      swingVertical: SwingVertical;
    }
  | {
      intent: 'adjust_temperature';
      delta: number;
    }
  | {
      intent: 'apply_preset';
      preset: 'sleep' | 'quick_cool' | 'eco_chill';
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

function extractOptionalAcOverrides(lower: string): {
  targetTemp?: number;
  mode?: AcMode;
  fanSpeed?: FanSpeed;
  displayLight?: boolean;
} {
  const withoutDurations = lower
    .replace(/\bhalf\s+(?:an?\s+)?hour\b/gi, ' ')
    .replace(/\b(?:an|one)\s+hour\b/gi, ' ')
    .replace(/\b\d+(?:\.\d+)?\s*(?:hours?|hrs?|h|minutes?|mins?|m)\b/gi, ' ');

  const tempMatch =
    withoutDurations.match(
      /\b(?:to|at|in|on)\s*(\d{2})\s*(?:°\s*c?|degrees?(?:\s*celsius)?|celsius|c)?\b/i,
    ) ??
    withoutDurations.match(
      /\b(\d{2})\s*(?:°\s*c?|degrees?(?:\s*celsius)?|celsius)\b/i,
    );
  const targetTemp = tempMatch
    ? clampTemperature(Number.parseInt(tempMatch[1], 10))
    : undefined;

  let mode: AcMode | undefined;
  if (/\bdry(?:\s+mode)?|dehumidif/.test(withoutDurations)) {
    mode = AcMode.Dry;
  } else if (/\bfan\s+mode\b/.test(withoutDurations)) {
    mode = AcMode.Fan;
  } else if (/\bheat(?:ing)?(?:\s+mode)?\b/.test(withoutDurations)) {
    mode = AcMode.Heat;
  } else if (/\bauto\s+mode\b/.test(withoutDurations)) {
    mode = AcMode.Auto;
  } else if (/\bcool(?:ing)?(?:\s+mode)?\b/.test(withoutDurations)) {
    mode = AcMode.Cool;
  }

  let fanSpeed: FanSpeed | undefined;
  if (/\bfan\b/.test(withoutDurations) && !/\bfan\s+mode\b/.test(withoutDurations)) {
    if (/\bauto\b/.test(withoutDurations)) fanSpeed = FanSpeed.Auto;
    else if (/\bmed(?:ium)?[\s-]*high\b/.test(withoutDurations))
      fanSpeed = FanSpeed.MediumHigh;
    else if (/\bmed(?:ium)?[\s-]*low\b/.test(withoutDurations))
      fanSpeed = FanSpeed.MediumLow;
    else if (/\bhigh|max|fast\b/.test(withoutDurations)) fanSpeed = FanSpeed.High;
    else if (/\bmed(?:ium)?\b/.test(withoutDurations)) fanSpeed = FanSpeed.Medium;
    else if (/\blow|slow\b/.test(withoutDurations)) fanSpeed = FanSpeed.Low;
  }

  let displayLight: boolean | undefined;
  if (/\b(?:led|display\s*(?:light)?|panel\s*light|screen\s*light)\b/.test(withoutDurations)) {
    if (/\b(?:off|disable|disabled|hide|dim|without)\b/.test(withoutDurations)) {
      displayLight = false;
    } else if (/\b(?:on|enable|enabled|show|with)\b/.test(withoutDurations)) {
      displayLight = true;
    }
  }

  return {
    ...(targetTemp !== undefined ? { targetTemp } : {}),
    ...(mode !== undefined ? { mode } : {}),
    ...(fanSpeed !== undefined ? { fanSpeed } : {}),
    ...(displayLight !== undefined ? { displayLight } : {}),
  };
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

  // Turn on for duration (e.g. "turn on AC for 55 minutes", "turn on AC for 5 hours in 23°C", "turn on AC at 23 degrees for 6 hours")
  if (
    /\b(turn\s+on|start|power\s+on|run|set\s+timer)\b/.test(lower) &&
    /\b(for|timer)\b/.test(lower)
  ) {
    const durationSeconds = parseDurationToSeconds(lower);
    if (durationSeconds !== null) {
      const overrides = extractOptionalAcOverrides(lower);
      return {
        intent: 'turn_on_for_duration',
        durationSeconds,
        label: `Auto-OFF after ${formatDurationHuman(durationSeconds)}`,
        ...overrides,
      };
    }
  }

  // Standalone duration phrasing like "AC for 5 hours" or "AC for 5 hours in 23°C"
  if (/\bfor\b/.test(lower) && !/\bturn\s+off\b/.test(lower)) {
    const durationSeconds = parseDurationToSeconds(lower);
    if (durationSeconds !== null) {
      const overrides = extractOptionalAcOverrides(lower);
      return {
        intent: 'turn_on_for_duration',
        durationSeconds,
        label: `Auto-OFF after ${formatDurationHuman(durationSeconds)}`,
        ...overrides,
      };
    }
  }

  // Display LED / panel light control (checked before general AC power off/on)
  if (
    /\b(?:led|display\s*(?:light)?|panel\s*light|screen\s*light)\b/.test(lower) &&
    !/\b(?:turn\s+on|power\s+on|start)\s+(?:the\s+)?(?:ac|air\s*conditioner)\b/.test(lower)
  ) {
    if (/\b(?:off|disable|hide|dim)\b/.test(lower)) {
      return { intent: 'set_display_light', displayLight: false };
    }
    if (/\b(?:on|enable|show|bright)\b/.test(lower)) {
      return { intent: 'set_display_light', displayLight: true };
    }
  }

  // Comfort presets ("sleep mode", "bedtime AC", "quick cool", "max cool", "eco chill")
  if (/\b(sleep\s*mode|bedtime|night\s*mode|good\s*night)\b/.test(lower)) {
    return { intent: 'apply_preset', preset: 'sleep' };
  }
  if (/\b(quick\s*cool|max\s*cool|super\s*cool|blast\s*ac)\b/.test(lower)) {
    return { intent: 'apply_preset', preset: 'quick_cool' };
  }
  if (/\b(eco\s*chill|energy\s*sav(?:e|er|ing)\s*cool|eco\s*comfort)\b/.test(lower)) {
    return { intent: 'apply_preset', preset: 'eco_chill' };
  }

  // Feature toggles: turbo, quiet, eco, health
  if (
    /\b(turbo|quiet|silent|eco|energy\s*sav(?:e|er|ing)|health|ionizer)\b/.test(
      lower,
    ) &&
    !/\bturn\s+off\s+(?:the\s+)?ac\b/.test(lower)
  ) {
    const enabled = !/\b(off|disable|stop|cancel)\b/.test(lower);
    if (/\bturbo\b/.test(lower)) {
      return { intent: 'set_feature', feature: 'turbo', enabled };
    }
    if (/\bquiet|silent\b/.test(lower)) {
      return { intent: 'set_feature', feature: 'quiet', enabled };
    }
    if (/\beco|energy\s*sav(?:e|er|ing)\b/.test(lower)) {
      return { intent: 'set_feature', feature: 'eco', enabled };
    }
    if (/\bhealth|ionizer\b/.test(lower)) {
      return { intent: 'set_feature', feature: 'health', enabled };
    }
  }

  // Vertical swing / louver control
  if (/\b(swing|louver|flap|airflow)\b/.test(lower)) {
    if (/\b(off|stop|default|disable)\b/.test(lower)) {
      return { intent: 'set_swing', swingVertical: SwingVertical.Default };
    }
    if (/\btop|up\b/.test(lower)) {
      return { intent: 'set_swing', swingVertical: SwingVertical.FixedTop };
    }
    if (/\bmid(?:dle)?|center\b/.test(lower)) {
      return { intent: 'set_swing', swingVertical: SwingVertical.FixedMid };
    }
    if (/\bbottom|down\b/.test(lower)) {
      return { intent: 'set_swing', swingVertical: SwingVertical.FixedBottom };
    }
    return { intent: 'set_swing', swingVertical: SwingVertical.Full };
  }

  // Relative temperature adjustment ("make it cooler", "warmer", "raise temperature by 2")
  if (
    /\b(cooler|colder|lower|decrease|down|warmer|hotter|raise|increase|up)\b/.test(
      lower,
    ) &&
    !/\b(turn\s+on|turn\s+off|fan|swing)\b/.test(lower)
  ) {
    const stepMatch = lower.match(/\b(\d)\s*(?:degrees?|°|c)?\b/);
    const step = stepMatch ? Math.max(1, Math.min(5, Number.parseInt(stepMatch[1], 10))) : 1;
    if (/\b(cooler|colder|lower|decrease|down)\b/.test(lower)) {
      return { intent: 'adjust_temperature', delta: -step };
    }
    if (/\b(warmer|hotter|raise|increase|up)\b/.test(lower)) {
      return { intent: 'adjust_temperature', delta: step };
    }
  }

  // Turn off
  if (/\b(turn\s+off|power\s+off|shut\s+down|shut\s+off|stop\s+ac)\b/.test(lower)) {
    return { intent: 'turn_off' };
  }

  // Set temperature
  const setTempMatch = lower.match(
    /\b(?:set|change|make)\b.*?\b(\d{2})\s*(?:degrees?|°\s*c?|celsius|c)?\b/,
  );
  if (setTempMatch) {
    return {
      intent: 'set_temperature',
      temperature: clampTemperature(Number.parseInt(setTempMatch[1], 10)),
    };
  }

  // Set fan speed
  if (/\bfan\b/.test(lower) && !/\bfan\s+mode\b|\bmode\s+to\s+fan\b/.test(lower)) {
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

  // Turn on (optionally with temp/mode/fan/LED overrides)
  if (/\b(turn\s+on|power\s+on|start\s+ac)\b/.test(lower)) {
    const overrides = extractOptionalAcOverrides(lower);
    return {
      intent: 'turn_on',
      ...overrides,
    };
  }

  // Status
  if (/\b(status|state|temperature|is\s+the\s+ac\s+on)\b/.test(lower)) {
    return { intent: 'status' };
  }

  return { intent: 'unknown', raw: input };
}
