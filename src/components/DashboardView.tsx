import { useEffect, useState } from 'react';
import {
  Clock,
  Droplets,
  Fan,
  Flame,
  Lightbulb,
  Minus,
  Plus,
  Power,
  RefreshCw,
  Snowflake,
  Sparkles,
  VolumeX,
  Wind,
  Zap,
} from 'lucide-react';
import {
  AcMode,
  AcState,
  ActivityEntry,
  DeviceConfig,
  FAN_LABELS,
  FanSpeed,
  MAX_TEMP_C,
  MIN_TEMP_C,
  MODE_LABELS,
  ScheduledTimer,
  formatCountdownHMS,
  formatDurationHuman,
} from '../shared/acLogic';

interface DashboardViewProps {
  acState: AcState;
  device: DeviceConfig;
  timers: ScheduledTimer[];
  activity: ActivityEntry[];
  busy: boolean;
  onPatchAc: (patch: Partial<AcState>) => Promise<void>;
  onSyncHardware: () => Promise<void>;
  onCreateTimer: (durationSeconds: number, turnOnAc: boolean) => Promise<void>;
  onUpdateTimer: (timerId: string, durationSeconds: number) => Promise<void>;
  onCancelTimer: (timerId: string) => Promise<void>;
}

const MODE_OPTIONS: Array<{
  mode: AcMode;
  label: string;
  Icon: typeof Snowflake;
}> = [
  { mode: AcMode.Auto, label: 'Auto', Icon: Sparkles },
  { mode: AcMode.Cool, label: 'Cool', Icon: Snowflake },
  { mode: AcMode.Dry, label: 'Dry', Icon: Droplets },
  { mode: AcMode.Fan, label: 'Fan', Icon: Wind },
  { mode: AcMode.Heat, label: 'Heat', Icon: Flame },
];

const QUICK_TIMERS: Array<{ label: string; seconds: number }> = [
  { label: '55m', seconds: 55 * 60 },
  { label: '2h', seconds: 2 * 3600 },
  { label: '5h', seconds: 5 * 3600 },
  { label: '6h', seconds: 6 * 3600 },
];

export function DashboardView({
  acState,
  device,
  timers,
  activity,
  busy,
  onPatchAc,
  onSyncHardware,
  onCreateTimer,
  onUpdateTimer,
  onCancelTimer,
}: DashboardViewProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [customHours, setCustomHours] = useState('5');
  const [customMinutes, setCustomMinutes] = useState('0');
  const [editingActive, setEditingActive] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const activeTimer = timers.find((t) => t.status === 'active') ?? null;
  const remainingMs = activeTimer
    ? Math.max(0, new Date(activeTimer.scheduledOffAt).getTime() - nowMs)
    : 0;

  const progressRatio = (acState.targetTemp - MIN_TEMP_C) / (MAX_TEMP_C - MIN_TEMP_C);
  const strokeDasharray = 2 * Math.PI * 84;
  const strokeDashoffset = strokeDasharray * (1 - Math.max(0.06, progressRatio));

  const connectionMeta = (() => {
    switch (device.connectionStatus) {
      case 'lan_connected':
        return { label: `LAN UDP Connected (${device.ip}:7000)`, tone: 'text-emerald-700' };
      case 'cloud_connected':
        return { label: `GREE Cloud Connected (${device.cloudRegion.toUpperCase()})`, tone: 'text-emerald-700' };
      case 'error':
        return {
          label: device.lastError
            ? `LAN Error: ${device.lastError}`
            : 'Hardware Unreachable (Backend Active)',
          tone: 'text-rose-700',
        };
      default:
        return { label: 'Backend Ready · Pair AC in iOS & Hardware', tone: 'text-slate-600' };
    }
  })();

  async function handleSubmitCustomTimer(e: React.FormEvent) {
    e.preventDefault();
    const h = Math.max(0, Number.parseInt(customHours || '0', 10) || 0);
    const m = Math.max(0, Number.parseInt(customMinutes || '0', 10) || 0);
    const totalSec = h * 3600 + m * 60;
    if (totalSec < 60) return;

    if (editingActive && activeTimer) {
      await onUpdateTimer(activeTimer.id, totalSec);
      setEditingActive(false);
    } else {
      await onCreateTimer(totalSec, true);
    }
  }

  return (
    <div className="space-y-6">
      {/* Primary two-column control stage */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Climate Instrument Card (7 cols) */}
        <section
          aria-label="AC Climate Control"
          className="lg:col-span-7 flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6"
        >
          <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>Model {device.model}</span>
                <span aria-hidden="true">·</span>
                <span className={`font-medium ${connectionMeta.tone}`}>
                  {connectionMeta.label}
                </span>
              </div>
              <h1 className="mt-1 font-display text-xl font-bold text-slate-900">
                {device.name}
              </h1>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onSyncHardware}
                disabled={busy}
                aria-label="Sync hardware status"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sync</span>
              </button>

              <button
                type="button"
                data-testid="power-toggle"
                onClick={() => onPatchAc({ power: !acState.power })}
                disabled={busy}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap ${
                  acState.power
                    ? 'bg-sky-600 text-white hover:bg-sky-700'
                    : 'bg-slate-900 text-white hover:bg-slate-800'
                } disabled:opacity-50`}
              >
                <Power className="h-4 w-4" aria-hidden="true" />
                <span>{acState.power ? 'Turn Off AC' : 'Turn On AC'}</span>
              </button>
            </div>
          </div>

          {/* Center Dial + Temperature Stepper */}
          <div className="my-6 flex flex-col items-center justify-center sm:flex-row sm:justify-around gap-6">
            <div className="relative flex h-52 w-52 items-center justify-center">
              <svg
                className="h-52 w-52 -rotate-90"
                viewBox="0 0 200 200"
                aria-hidden="true"
              >
                <circle
                  cx="100"
                  cy="100"
                  r="84"
                  fill="none"
                  stroke="#E2E8F0"
                  strokeWidth="12"
                />
                <circle
                  cx="100"
                  cy="100"
                  r="84"
                  fill="none"
                  stroke={acState.power ? '#0284C7' : '#94A3B8'}
                  strokeWidth="12"
                  strokeLinecap="round"
                  strokeDasharray={strokeDasharray}
                  strokeDashoffset={strokeDashoffset}
                  className="transition-all duration-200"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-xs font-medium text-slate-500">
                  {acState.power ? `${MODE_LABELS[acState.mode]} Active` : 'Standby'}
                </span>
                <span
                  data-testid="target-temp-readout"
                  className="mt-0.5 font-display text-5xl font-bold tracking-tight text-slate-900 tabular-nums"
                >
                  {acState.targetTemp}°C
                </span>
                <span className="mt-1 text-xs text-slate-500 tabular-nums">
                  {acState.indoorTemp !== null
                    ? `Room ${acState.indoorTemp}°C`
                    : 'Room sensor awaiting LAN sync'}
                </span>
              </div>
            </div>

            <div className="flex flex-col items-center gap-4">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  aria-label="Decrease target temperature"
                  disabled={busy || acState.targetTemp <= MIN_TEMP_C}
                  onClick={() =>
                    onPatchAc({ targetTemp: Math.max(MIN_TEMP_C, acState.targetTemp - 1) })
                  }
                  className="flex h-12 w-12 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100 disabled:opacity-40"
                >
                  <Minus className="h-5 w-5" />
                </button>
                <div className="w-20 text-center">
                  <div className="text-xs text-slate-500">Range</div>
                  <div className="font-mono text-xs font-medium text-slate-700 tabular-nums">
                    16°C – 30°C
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Increase target temperature"
                  disabled={busy || acState.targetTemp >= MAX_TEMP_C}
                  onClick={() =>
                    onPatchAc({ targetTemp: Math.min(MAX_TEMP_C, acState.targetTemp + 1) })
                  }
                  className="flex h-12 w-12 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100 disabled:opacity-40"
                >
                  <Plus className="h-5 w-5" />
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                {[20, 22, 23, 24, 26].map((presetTemp) => (
                  <button
                    key={presetTemp}
                    type="button"
                    disabled={busy}
                    onClick={() => onPatchAc({ targetTemp: presetTemp })}
                    className={`rounded-md px-2.5 py-1.5 font-mono text-xs font-medium tabular-nums transition-colors ${
                      acState.targetTemp === presetTemp
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {presetTemp}°
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Mode & Fan Speed Controls */}
          <div className="space-y-4 border-t border-slate-100 pt-5">
            <div>
              <span className="block text-xs font-medium text-slate-500 mb-2">
                Operating Mode
              </span>
              <div className="grid grid-cols-5 gap-2">
                {MODE_OPTIONS.map(({ mode, label, Icon }) => {
                  const selected = acState.mode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      disabled={busy}
                      onClick={() => onPatchAc({ mode })}
                      className={`flex items-center justify-center gap-1.5 rounded-lg border px-2 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        selected
                          ? 'border-sky-600 bg-sky-50 text-sky-800'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <span className="block text-xs font-medium text-slate-500 mb-2">
                  Fan Speed
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      FanSpeed.Auto,
                      FanSpeed.Low,
                      FanSpeed.MediumLow,
                      FanSpeed.Medium,
                      FanSpeed.MediumHigh,
                      FanSpeed.High,
                    ] as FanSpeed[]
                  ).map((speed) => {
                    const selected = acState.fanSpeed === speed;
                    return (
                      <button
                        key={speed}
                        type="button"
                        disabled={busy}
                        onClick={() => onPatchAc({ fanSpeed: speed })}
                        className={`flex items-center justify-center gap-1 rounded-md border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          selected
                            ? 'border-sky-600 bg-sky-50 text-sky-800'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <Fan className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>{FAN_LABELS[speed]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-500 mb-2">
                  Unit Features
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    {
                      key: 'displayLight' as const,
                      label: 'LED Display',
                      value: acState.displayLight,
                      Icon: Lightbulb,
                    },
                    {
                      key: 'quiet' as const,
                      label: 'Quiet',
                      value: acState.quiet,
                      Icon: VolumeX,
                    },
                    {
                      key: 'turbo' as const,
                      label: 'Turbo',
                      value: acState.turbo,
                      Icon: Zap,
                    },
                    {
                      key: 'eco' as const,
                      label: 'Eco Save',
                      value: acState.eco,
                      Icon: Sparkles,
                    },
                  ].map(({ key, label, value, Icon }) => (
                    <button
                      key={key}
                      type="button"
                      disabled={busy}
                      onClick={() => onPatchAc({ [key]: !value })}
                      className={`flex items-center justify-center gap-1.5 rounded-md border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        value
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Active Shutdown Timer & Quick Scheduler (5 cols) */}
        <section
          aria-label="Automatic Shutdown Timer"
          className="lg:col-span-5 flex flex-col gap-5 rounded-xl border border-slate-200 bg-white p-6"
        >
          <div>
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900">
                  Automatic Shutdown Timer
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Persists on server across app closes &amp; phone reboots
                </p>
              </div>
              <Clock className="h-5 w-5 text-slate-400 shrink-0" aria-hidden="true" />
            </div>

            {activeTimer ? (
              <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50/70 p-4">
                <div className="flex items-center justify-between text-xs text-amber-900">
                  <span className="font-semibold">Scheduled Shutdown Active</span>
                  <span className="font-mono tabular-nums">
                    {formatDurationHuman(activeTimer.durationSeconds)}
                  </span>
                </div>
                <div
                  data-testid="active-countdown"
                  className="mt-2 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums"
                >
                  {formatCountdownHMS(remainingMs)}
                </div>
                <p
                  data-testid="scheduled-off-time"
                  className="mt-1 text-xs text-slate-700 tabular-nums"
                >
                  Turns OFF automatically at{' '}
                  <strong className="font-semibold text-slate-900">
                    {new Date(activeTimer.scheduledOffAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </strong>{' '}
                  ({new Date(activeTimer.scheduledOffAt).toLocaleDateString()})
                </p>
                <div className="mt-4 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCustomHours(
                        String(Math.floor(activeTimer.durationSeconds / 3600)),
                      );
                      setCustomMinutes(
                        String(Math.floor((activeTimer.durationSeconds % 3600) / 60)),
                      );
                      setEditingActive((v) => !v);
                    }}
                    className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                  >
                    {editingActive ? 'Close Edit' : 'Edit Timer'}
                  </button>
                  <button
                    type="button"
                    data-testid="cancel-active-timer"
                    disabled={busy}
                    onClick={() => onCancelTimer(activeTimer.id)}
                    className="rounded-md border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50 whitespace-nowrap"
                  >
                    Cancel Timer
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-5 rounded-lg border border-dashed border-slate-200 bg-slate-50/60 p-4">
                <p className="text-sm font-medium text-slate-800">
                  No shutdown timer running
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Pick a quick duration or enter any minutes/hours below to turn ON the AC and schedule an automatic OFF.
                </p>
              </div>
            )}

            {/* Quick Duration Presets */}
            <div className="mt-5">
              <span className="block text-xs font-medium text-slate-500 mb-2">
                Turn On &amp; Auto-OFF Presets
              </span>
              <div className="grid grid-cols-4 gap-2">
                {QUICK_TIMERS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={busy}
                    onClick={() => onCreateTimer(preset.seconds, true)}
                    className="rounded-lg border border-slate-200 bg-white py-2 font-mono text-xs font-semibold text-slate-800 hover:border-sky-600 hover:bg-sky-50 hover:text-sky-800 disabled:opacity-50 tabular-nums"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Custom Flexible Minutes & Hours Form */}
          <form
            onSubmit={handleSubmitCustomTimer}
            className="mt-5 border-t border-slate-100 pt-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">
                {editingActive && activeTimer
                  ? 'Update Active Timer Duration'
                  : 'Custom Flexible Duration'}
              </span>
              <span className="text-xs text-slate-500 tabular-nums">
                Any minutes &amp; hours
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="dash-hours"
                  className="block text-xs text-slate-500 mb-1"
                >
                  Hours
                </label>
                <input
                  id="dash-hours"
                  type="number"
                  min={0}
                  max={24}
                  value={customHours}
                  onChange={(e) => setCustomHours(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-sky-600 focus:outline-none focus:ring-1 focus:ring-sky-600"
                />
              </div>
              <div>
                <label
                  htmlFor="dash-minutes"
                  className="block text-xs text-slate-500 mb-1"
                >
                  Minutes
                </label>
                <input
                  id="dash-minutes"
                  type="number"
                  min={0}
                  max={59}
                  value={customMinutes}
                  onChange={(e) => setCustomMinutes(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-sky-600 focus:outline-none focus:ring-1 focus:ring-sky-600"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {editingActive && activeTimer
                ? 'Save Updated Shutdown Time'
                : 'Turn On AC & Start Timer'}
            </button>
          </form>
        </section>
      </div>

      {/* Recent Command & Scheduler Audit Table */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Controller &amp; Scheduler Log
            </h2>
            <p className="text-xs text-slate-500">
              Real-time command history across Dashboard, Siri App Intents, and Auto-OFF Scheduler
            </p>
          </div>
          <span className="font-mono text-xs text-slate-500 tabular-nums">
            {activity.length} events
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-xs font-medium text-slate-500">
                <th className="px-6 py-3">Time</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Delivery</th>
                <th className="px-6 py-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {activity.slice(0, 8).map((entry) => (
                <tr key={entry.id} className="hover:bg-slate-50/70">
                  <td className="px-6 py-2.5 font-mono text-xs text-slate-500 whitespace-nowrap tabular-nums">
                    {new Date(entry.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </td>
                  <td className="px-4 py-2.5 text-xs font-medium text-slate-700 whitespace-nowrap capitalize">
                    {entry.source.replace('_', ' ')}
                  </td>
                  <td className="px-4 py-2.5 text-xs font-semibold text-slate-900 whitespace-nowrap">
                    {entry.action}
                  </td>
                  <td className="px-4 py-2.5 text-xs whitespace-nowrap">
                    <span
                      className={
                        entry.outcome === 'error'
                          ? 'font-medium text-rose-700'
                          : entry.outcome === 'queued_local'
                            ? 'font-medium text-amber-700'
                            : 'font-medium text-emerald-700'
                      }
                    >
                      {entry.transport === 'lan_udp'
                        ? 'LAN UDP'
                        : entry.transport === 'gree_cloud'
                          ? 'GREE Cloud'
                          : 'Scheduler'}
                    </span>
                  </td>
                  <td className="px-6 py-2.5 text-xs text-slate-600 max-w-md truncate">
                    {entry.detail}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
