import crypto from 'node:crypto';
import {
  AcMode,
  AcState,
  CommandSource,
  FanSpeed,
  ScheduledTimer,
  buildGreeCommandPayload,
  computeScheduledShutdown,
  formatDurationHuman,
} from '../src/shared/acLogic';
import {
  sendGreeCloudCommand,
  testGreeCloudLogin,
} from './greeCloudClient';
import {
  queryGreeLanStatus,
  sendGreeLanCommand,
} from './greeLanClient';
import {
  PersistedStoreData,
  appendActivity,
  loadStore,
  persistStore,
} from './store';

export interface CommandDispatchOutcome {
  transport: 'lan_udp' | 'gree_cloud' | 'backend_scheduler';
  outcome: 'delivered' | 'queued_local' | 'error';
  message: string;
}

export async function dispatchHardwareCommand(
  store: PersistedStoreData,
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
): Promise<CommandDispatchOutcome> {
  const { opt, p } = buildGreeCommandPayload(patch);
  if (opt.length === 0) {
    return {
      transport: 'backend_scheduler',
      outcome: 'delivered',
      message: 'No hardware parameters changed.',
    };
  }

  const { device } = store;
  const hasLan = Boolean(device.ip && device.mac && device.lanKey);
  const canTryLan = hasLan && device.transportMode !== 'cloud';
  const canTryCloud =
    Boolean(device.cloudUsername && device.cloudPassword) &&
    device.transportMode !== 'lan';

  if (canTryLan) {
    try {
      await sendGreeLanCommand(
        device.ip,
        device.mac,
        device.lanKey,
        opt,
        p,
        device.cipherVersion ?? 'v1',
      );
      device.lastConnectedAt = new Date().toISOString();
      device.lastError = null;
      store.acState.lastSyncedVia = 'lan_udp';
      return {
        transport: 'lan_udp',
        outcome: 'delivered',
        message: `Delivered via LAN UDP (${device.ip}:7000).`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'LAN UDP send failed';
      device.lastError = msg;
      if (device.transportMode === 'lan' || !canTryCloud) {
        return {
          transport: 'lan_udp',
          outcome: 'error',
          message: `LAN delivery failed (${msg}). State saved on controller.`,
        };
      }
    }
  }

  if (canTryCloud) {
    const cloudRes = await sendGreeCloudCommand(
      {
        region: device.cloudRegion,
        username: device.cloudUsername,
        password: device.cloudPassword,
      },
      device.mac,
      opt,
      p,
    );
    if (cloudRes.ok) {
      device.lastConnectedAt = new Date().toISOString();
      device.lastError = null;
      store.acState.lastSyncedVia = 'gree_cloud';
      return {
        transport: 'gree_cloud',
        outcome: 'delivered',
        message: cloudRes.message,
      };
    }
    device.lastError = cloudRes.message;
    return {
      transport: 'gree_cloud',
      outcome: 'error',
      message: cloudRes.message,
    };
  }

  store.acState.lastSyncedVia = 'local_state';
  return {
    transport: 'backend_scheduler',
    outcome: 'queued_local',
    message:
      'State persisted on backend. Configure GREE LAN IP/MAC/Key or GREE Cloud credentials in Hardware Setup to transmit to physical unit.',
  };
}

export async function refreshHardwareStatus(): Promise<{
  synced: boolean;
  message: string;
}> {
  const store = await loadStore();
  const { device } = store;

  if (device.ip && device.mac && device.lanKey && device.transportMode !== 'cloud') {
    try {
      const live = await queryGreeLanStatus(
        device.ip,
        device.mac,
        device.lanKey,
        device.cipherVersion ?? 'v1',
      );
      store.acState = {
        ...store.acState,
        ...live,
        updatedAt: new Date().toISOString(),
        lastSyncedVia: 'lan_udp',
      };
      device.lastConnectedAt = new Date().toISOString();
      device.lastError = null;
      await persistStore(store);
      return { synced: true, message: `Synced live state from ${device.ip}:7000.` };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'LAN status query failed';
      device.lastError = msg;
      await persistStore(store);
      return { synced: false, message: msg };
    }
  }

  if (device.cloudUsername && device.cloudPassword) {
    const check = await testGreeCloudLogin({
      region: device.cloudRegion,
      username: device.cloudUsername,
      password: device.cloudPassword,
    });
    if (!check.ok) {
      device.lastError = check.message;
      await persistStore(store);
    }
    return { synced: check.ok, message: check.message };
  }

  return {
    synced: false,
    message: 'No hardware LAN IP/key or Cloud credentials configured yet.',
  };
}

export async function applyAcPatch(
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
  source: CommandSource,
  actionLabel: string,
): Promise<{
  acState: AcState;
  timers: ScheduledTimer[];
  cancelledTimerCount: number;
  dispatch: CommandDispatchOutcome;
}> {
  const store = await loadStore();

  const updatedState: AcState = {
    ...store.acState,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  store.acState = updatedState;

  let cancelledTimerCount = 0;
  // Critical rule: If manually turned OFF before scheduled time, cancel pending OFF timers
  if (patch.power === false) {
    const nowIso = new Date().toISOString();
    store.timers = store.timers.map((timer) => {
      if (timer.status === 'active') {
        cancelledTimerCount += 1;
        return {
          ...timer,
          status: 'cancelled',
          cancelledAt: nowIso,
          cancelReason: `Cancelled automatically when AC was turned OFF (${source}).`,
        };
      }
      return timer;
    });
  }

  const dispatch = await dispatchHardwareCommand(store, patch);
  appendActivity(store, {
    source,
    action: actionLabel,
    detail:
      cancelledTimerCount > 0
        ? `${dispatch.message} Cancelled ${cancelledTimerCount} active OFF timer(s).`
        : dispatch.message,
    transport: dispatch.transport,
    outcome: dispatch.outcome,
  });

  await persistStore(store);
  return {
    acState: store.acState,
    timers: store.timers,
    cancelledTimerCount,
    dispatch,
  };
}

export async function createOrReplaceDurationTimer(options: {
  durationSeconds: number;
  label?: string;
  source: CommandSource;
  turnOnAc?: boolean;
  targetTemp?: number;
  mode?: AcMode;
  fanSpeed?: FanSpeed;
  displayLight?: boolean;
}): Promise<{
  timer: ScheduledTimer;
  acState: AcState;
  timers: ScheduledTimer[];
  dispatch?: CommandDispatchOutcome;
}> {
  const store = await loadStore();
  const nowMs = Date.now();
  const { createdAt, scheduledOffAt, durationSeconds } =
    computeScheduledShutdown(options.durationSeconds, nowMs);

  // Cancel any prior active timer so there is one unambiguous scheduled shutdown
  store.timers = store.timers.map((t) =>
    t.status === 'active'
      ? {
          ...t,
          status: 'cancelled',
          cancelledAt: createdAt,
          cancelReason: 'Replaced by new scheduled shutdown timer.',
        }
      : t,
  );

  const newTimer: ScheduledTimer = {
    id: crypto.randomUUID(),
    label:
      options.label?.trim() ||
      `Auto-OFF after ${formatDurationHuman(durationSeconds)}`,
    durationSeconds,
    createdAt,
    scheduledOffAt,
    status: 'active',
    createdBy: options.source,
  };

  store.timers = [newTimer, ...store.timers].slice(0, 50);

  let dispatch: CommandDispatchOutcome | undefined;
  if (options.turnOnAc) {
    const patch: Partial<AcState> = { power: true };
    if (options.targetTemp !== undefined) {
      patch.targetTemp = options.targetTemp;
    }
    if (options.mode !== undefined) {
      patch.mode = options.mode;
    } else if (options.source === 'siri') {
      patch.mode = AcMode.Cool;
    }
    if (options.fanSpeed !== undefined) {
      patch.fanSpeed = options.fanSpeed;
    } else if (options.source === 'siri') {
      patch.fanSpeed = FanSpeed.Auto;
    }
    if (options.displayLight !== undefined) {
      patch.displayLight = options.displayLight;
    } else if (options.source === 'siri') {
      patch.displayLight = true;
    }
    store.acState = {
      ...store.acState,
      ...patch,
      updatedAt: createdAt,
    };
    dispatch = await dispatchHardwareCommand(store, patch);
  }

  appendActivity(store, {
    source: options.source,
    action: options.turnOnAc
      ? `Turned ON AC for ${formatDurationHuman(durationSeconds)}`
      : `Scheduled OFF in ${formatDurationHuman(durationSeconds)}`,
    detail: `Shutdown scheduled for ${new Date(scheduledOffAt).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    })}. ${dispatch ? dispatch.message : ''}`.trim(),
    transport: dispatch?.transport ?? 'backend_scheduler',
    outcome: dispatch?.outcome ?? 'delivered',
  });

  await persistStore(store);
  return {
    timer: newTimer,
    acState: store.acState,
    timers: store.timers,
    dispatch,
  };
}

export async function updateActiveTimer(
  timerId: string,
  durationSeconds: number,
  label?: string,
): Promise<ScheduledTimer> {
  const store = await loadStore();
  const idx = store.timers.findIndex((t) => t.id === timerId);
  if (idx === -1) {
    throw new Error('Timer not found.');
  }
  const current = store.timers[idx];
  if (current.status !== 'active') {
    throw new Error('Only active timers can be edited.');
  }

  const nowMs = Date.now();
  const { scheduledOffAt, durationSeconds: safeDuration } =
    computeScheduledShutdown(durationSeconds, nowMs);

  const updated: ScheduledTimer = {
    ...current,
    durationSeconds: safeDuration,
    scheduledOffAt,
    label:
      label?.trim() || `Auto-OFF after ${formatDurationHuman(safeDuration)}`,
  };
  store.timers[idx] = updated;

  appendActivity(store, {
    source: 'dashboard',
    action: `Updated Shutdown Timer (${formatDurationHuman(safeDuration)})`,
    detail: `New shutdown time: ${new Date(scheduledOffAt).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    })}.`,
    transport: 'backend_scheduler',
    outcome: 'delivered',
  });

  await persistStore(store);
  return updated;
}

export async function cancelTimerById(
  timerId: string,
  source: CommandSource = 'dashboard',
  reason = 'Cancelled manually by user.',
): Promise<ScheduledTimer> {
  const store = await loadStore();
  const idx = store.timers.findIndex((t) => t.id === timerId);
  if (idx === -1) {
    throw new Error('Timer not found.');
  }
  const current = store.timers[idx];
  if (current.status !== 'active') {
    return current;
  }
  const cancelled: ScheduledTimer = {
    ...current,
    status: 'cancelled',
    cancelledAt: new Date().toISOString(),
    cancelReason: reason,
  };
  store.timers[idx] = cancelled;

  appendActivity(store, {
    source,
    action: 'Cancelled Shutdown Timer',
    detail: current.label,
    transport: 'backend_scheduler',
    outcome: 'delivered',
  });

  await persistStore(store);
  return cancelled;
}

let schedulerInterval: ReturnType<typeof setInterval> | null = null;
let checkingDue = false;

export async function processDueTimers(): Promise<number> {
  if (checkingDue) return 0;
  checkingDue = true;
  let executedCount = 0;

  try {
    const store = await loadStore();
    const nowMs = Date.now();
    const dueTimers = store.timers.filter(
      (t) =>
        t.status === 'active' &&
        new Date(t.scheduledOffAt).getTime() <= nowMs,
    );

    if (dueTimers.length === 0) return 0;

    const nowIso = new Date(nowMs).toISOString();
    store.acState = {
      ...store.acState,
      power: false,
      updatedAt: nowIso,
    };

    const dispatch = await dispatchHardwareCommand(store, { power: false });

    for (const due of dueTimers) {
      due.status = 'executed';
      due.executedAt = nowIso;
      if (dispatch.outcome === 'error') {
        due.error = dispatch.message;
      }
      executedCount += 1;

      appendActivity(store, {
        source: 'scheduler',
        action: 'Executed Scheduled Auto-OFF',
        detail: `${due.label} completed. ${dispatch.message}`,
        transport: dispatch.transport,
        outcome: dispatch.outcome,
      });
    }

    await persistStore(store);
  } finally {
    checkingDue = false;
  }

  return executedCount;
}

export function startPersistentScheduler(): void {
  // Check immediately on boot in case an OFF timer became due while server/host was rebooting
  void processDueTimers();
  if (!schedulerInterval) {
    schedulerInterval = setInterval(() => {
      void processDueTimers();
    }, 5000);
  }
}
