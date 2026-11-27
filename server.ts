import 'dotenv/config';
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  AcMode,
  FAN_LABELS,
  FanSpeed,
  MODE_LABELS,
  SwingVertical,
  clampTemperature,
  formatDurationHuman,
  parseSiriCommand,
} from './src/shared/acLogic';
import {
  claimPasscode,
  createIosApiToken,
  extractBearerToken,
  getAuthStatus,
  isAuthorizedBearer,
  loginWithPasscode,
  requireAuthMiddleware,
  revokeIosApiToken,
} from './server/auth';
import {
  getGreeCloudConfigStatus,
  testGreeCloudLogin,
} from './server/greeCloudClient';
import {
  bindGreeLanDevice,
  normalizeMac,
  scanLanForGreeDevices,
  validateLanIp,
} from './server/greeLanClient';
import { listIosProjectFiles } from './server/projectFiles';
import {
  applyAcPatch,
  cancelTimerById,
  createOrReplaceDurationTimer,
  refreshHardwareStatus,
  startPersistentScheduler,
  updateActiveTimer,
} from './server/scheduler';
import {
  appendActivity,
  loadStore,
  persistStore,
  sanitizeDeviceConfig,
} from './server/store';

const PORT = Number.parseInt(process.env.PORT || '3000', 10);

async function bootstrap() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  // Start background scheduler immediately
  startPersistentScheduler();

  // --- Health ---
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'gree-smart-ac-controller', time: new Date().toISOString() });
  });

  // --- Auth & iOS Token Pairing ---
  app.get('/api/auth/status', async (req, res) => {
    const status = await getAuthStatus();
    const bearer = extractBearerToken(req);
    const authorized = await isAuthorizedBearer(bearer);
    res.json({ ...status, authorized });
  });

  app.post('/api/auth/claim', async (req, res) => {
    try {
      const passcode = String(req.body?.passcode ?? '');
      const sessionToken = await claimPasscode(passcode);
      const status = await getAuthStatus();
      res.status(201).json({ sessionToken, status });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to claim passcode.',
      });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const passcode = String(req.body?.passcode ?? '');
      const sessionToken = await loginWithPasscode(passcode);
      if (!sessionToken) {
        res.status(401).json({ error: 'Invalid passcode.' });
        return;
      }
      const status = await getAuthStatus();
      res.json({ sessionToken, status });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Login failed.',
      });
    }
  });

  app.post('/api/auth/tokens', requireAuthMiddleware, async (req, res) => {
    try {
      const label = String(req.body?.label ?? 'iPhone Siri & App');
      const token = await createIosApiToken(label);
      res.status(201).json(token);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to create token.',
      });
    }
  });

  app.delete('/api/auth/tokens/:id', requireAuthMiddleware, async (req, res) => {
    const id = String(req.params.id ?? '');
    const removed = await revokeIosApiToken(id);
    if (!removed) {
      res.status(404).json({ error: 'Token not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // --- AC Status & Control ---
  app.get('/api/ac/status', async (_req, res) => {
    const store = await loadStore();
    const cloudStatus = getGreeCloudConfigStatus({
      region: store.device.cloudRegion,
      username: store.device.cloudUsername,
      password: store.device.cloudPassword,
    });
    res.json({
      acState: store.acState,
      device: sanitizeDeviceConfig(store),
      cloudNote: cloudStatus.note,
      timers: store.timers,
      activity: store.activity,
    });
  });

  app.post('/api/ac/sync', requireAuthMiddleware, async (_req, res) => {
    const syncResult = await refreshHardwareStatus();
    const store = await loadStore();
    res.json({
      ...syncResult,
      acState: store.acState,
      device: sanitizeDeviceConfig(store),
    });
  });

  app.post('/api/ac/control', requireAuthMiddleware, async (req, res) => {
    try {
      const body = req.body ?? {};
      const patch: Record<string, unknown> = {};
      const parts: string[] = [];

      if (typeof body.power === 'boolean') {
        patch.power = body.power;
        parts.push(body.power ? 'Power ON' : 'Power OFF');
      }
      if (typeof body.targetTemp === 'number') {
        const clamped = clampTemperature(body.targetTemp);
        patch.targetTemp = clamped;
        parts.push(`Temp ${clamped}°C`);
      }
      if (
        typeof body.mode === 'number' &&
        Object.values(AcMode).includes(body.mode)
      ) {
        patch.mode = body.mode;
        parts.push(`Mode ${MODE_LABELS[body.mode as AcMode]}`);
      }
      if (
        typeof body.fanSpeed === 'number' &&
        Object.values(FanSpeed).includes(body.fanSpeed)
      ) {
        patch.fanSpeed = body.fanSpeed;
        parts.push(`Fan ${FAN_LABELS[body.fanSpeed as FanSpeed]}`);
      }
      if (
        typeof body.swingVertical === 'number' &&
        Object.values(SwingVertical).includes(body.swingVertical)
      ) {
        patch.swingVertical = body.swingVertical;
      }
      if (typeof body.displayLight === 'boolean') patch.displayLight = body.displayLight;
      if (typeof body.quiet === 'boolean') patch.quiet = body.quiet;
      if (typeof body.turbo === 'boolean') patch.turbo = body.turbo;
      if (typeof body.eco === 'boolean') patch.eco = body.eco;
      if (typeof body.health === 'boolean') patch.health = body.health;

      const source =
        body.source === 'ios_app' || body.source === 'siri' || body.source === 'api'
          ? body.source
          : 'dashboard';

      const result = await applyAcPatch(
        patch,
        source,
        parts.length > 0 ? parts.join(' · ') : 'Updated AC settings',
      );
      const store = await loadStore();
      res.json({
        ...result,
        device: sanitizeDeviceConfig(store),
        activity: store.activity,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid AC control payload.',
      });
    }
  });

  // --- Timers & Persistent Shutdown Scheduler ---
  app.get('/api/timers', async (_req, res) => {
    const store = await loadStore();
    res.json({ timers: store.timers });
  });

  app.post('/api/timers', requireAuthMiddleware, async (req, res) => {
    try {
      const durationSeconds = Number(req.body?.durationSeconds);
      if (!Number.isFinite(durationSeconds) || durationSeconds < 60) {
        res.status(400).json({
          error: 'durationSeconds must be at least 60 seconds (1 minute).',
        });
        return;
      }
      const turnOnAc = req.body?.turnOnAc !== false;
      const targetTemp =
        typeof req.body?.targetTemp === 'number'
          ? clampTemperature(req.body.targetTemp)
          : undefined;
      const mode =
        typeof req.body?.mode === 'number' &&
        Object.values(AcMode).includes(req.body.mode)
          ? (req.body.mode as AcMode)
          : undefined;
      const fanSpeed =
        typeof req.body?.fanSpeed === 'number' &&
        Object.values(FanSpeed).includes(req.body.fanSpeed)
          ? (req.body.fanSpeed as FanSpeed)
          : undefined;
      const displayLight =
        typeof req.body?.displayLight === 'boolean'
          ? req.body.displayLight
          : undefined;
      const source =
        req.body?.source === 'ios_app' || req.body?.source === 'siri'
          ? req.body.source
          : 'dashboard';

      const result = await createOrReplaceDurationTimer({
        durationSeconds,
        label: typeof req.body?.label === 'string' ? req.body.label : undefined,
        source,
        turnOnAc,
        targetTemp,
        mode,
        fanSpeed,
        displayLight,
      });
      const store = await loadStore();
      res.status(201).json({
        ...result,
        activity: store.activity,
        device: sanitizeDeviceConfig(store),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to create timer.',
      });
    }
  });

  app.patch('/api/timers/:id', requireAuthMiddleware, async (req, res) => {
    try {
      const durationSeconds = Number(req.body?.durationSeconds);
      if (!Number.isFinite(durationSeconds) || durationSeconds < 60) {
        res.status(400).json({
          error: 'durationSeconds must be at least 60 seconds.',
        });
        return;
      }
      const timer = await updateActiveTimer(
        String(req.params.id),
        durationSeconds,
        typeof req.body?.label === 'string' ? req.body.label : undefined,
      );
      const store = await loadStore();
      res.json({
        timer,
        timers: store.timers,
        activity: store.activity,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to update timer.',
      });
    }
  });

  app.delete('/api/timers/:id', requireAuthMiddleware, async (req, res) => {
    try {
      const timer = await cancelTimerById(String(req.params.id), 'dashboard');
      const store = await loadStore();
      res.json({
        timer,
        timers: store.timers,
        activity: store.activity,
      });
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'Timer not found.',
      });
    }
  });

  // --- Siri Natural-Language & App Intents Bridge Endpoint ---
  app.post('/api/siri/command', requireAuthMiddleware, async (req, res) => {
    const commandText = String(req.body?.command ?? '').trim();
    if (!commandText) {
      res.status(400).json({ error: 'Provide a Siri command string.' });
      return;
    }

    const parsed = parseSiriCommand(commandText);
    const store = await loadStore();

    switch (parsed.intent) {
      case 'turn_on': {
        const patch: {
          power: boolean;
          mode: AcMode;
          fanSpeed: FanSpeed;
          displayLight: boolean;
          targetTemp?: number;
        } = {
          power: true,
          mode: parsed.mode ?? AcMode.Cool,
          fanSpeed: parsed.fanSpeed ?? FanSpeed.Auto,
          displayLight: parsed.displayLight ?? true,
        };
        if (parsed.targetTemp !== undefined) {
          patch.targetTemp = parsed.targetTemp;
        }
        const detailSuffix =
          parsed.targetTemp !== undefined ? ` at ${parsed.targetTemp}°C` : '';
        const result = await applyAcPatch(
          patch,
          'siri',
          `Siri: Turn on AC${detailSuffix}`,
        );
        res.json({
          parsed,
          spokenResponse: `GREE AC is now on at ${result.acState.targetTemp}°C (${MODE_LABELS[result.acState.mode]} mode, ${FAN_LABELS[result.acState.fanSpeed]} fan).`,
          acState: result.acState,
          timers: result.timers,
          activity: (await loadStore()).activity,
        });
        return;
      }
      case 'turn_off': {
        const result = await applyAcPatch(
          { power: false },
          'siri',
          'Siri: Turn off AC',
        );
        const cancelNote =
          result.cancelledTimerCount > 0
            ? ' Pending shutdown timer has been cancelled.'
            : '';
        res.json({
          parsed,
          spokenResponse: `GREE AC is now off.${cancelNote}`,
          acState: result.acState,
          timers: result.timers,
          activity: (await loadStore()).activity,
        });
        return;
      }
      case 'set_temperature': {
        const result = await applyAcPatch(
          { targetTemp: parsed.temperature },
          'siri',
          `Siri: Set temperature to ${parsed.temperature}°C`,
        );
        res.json({
          parsed,
          spokenResponse: `Set GREE AC target temperature to ${result.acState.targetTemp}°C.`,
          acState: result.acState,
          timers: result.timers,
          activity: (await loadStore()).activity,
        });
        return;
      }
      case 'set_mode': {
        const result = await applyAcPatch(
          { mode: parsed.mode },
          'siri',
          `Siri: Mode ${MODE_LABELS[parsed.mode]}`,
        );
        res.json({
          parsed,
          spokenResponse: `Switched GREE AC to ${MODE_LABELS[parsed.mode]} mode.`,
          acState: result.acState,
          timers: result.timers,
          activity: (await loadStore()).activity,
        });
        return;
      }
      case 'set_fan_speed': {
        const result = await applyAcPatch(
          { fanSpeed: parsed.fanSpeed },
          'siri',
          `Siri: Fan ${FAN_LABELS[parsed.fanSpeed]}`,
        );
        res.json({
          parsed,
          spokenResponse: `Set GREE AC fan speed to ${FAN_LABELS[parsed.fanSpeed]}.`,
          acState: result.acState,
          timers: result.timers,
          activity: (await loadStore()).activity,
        });
        return;
      }
      case 'set_display_light': {
        const result = await applyAcPatch(
          { displayLight: parsed.displayLight },
          'siri',
          `Siri: Display LED ${parsed.displayLight ? 'ON' : 'OFF'}`,
        );
        res.json({
          parsed,
          spokenResponse: `Turned ${result.acState.displayLight ? 'on' : 'off'} the GREE AC display LED.`,
          acState: result.acState,
          timers: result.timers,
          activity: (await loadStore()).activity,
        });
        return;
      }
      case 'set_feature': {
        const featureNames = {
          turbo: 'Turbo',
          quiet: 'Quiet',
          eco: 'Eco',
          health: 'Health',
        } as const;
        const result = await applyAcPatch(
          { [parsed.feature]: parsed.enabled },
          'siri',
          `Siri: ${featureNames[parsed.feature]} ${parsed.enabled ? 'ON' : 'OFF'}`,
        );
        res.json({
          parsed,
          spokenResponse: `Turned ${parsed.enabled ? 'on' : 'off'} GREE AC ${featureNames[parsed.feature]} mode.`,
          acState: result.acState,
          timers: result.timers,
          activity: (await loadStore()).activity,
        });
        return;
      }
      case 'set_swing': {
        const result = await applyAcPatch(
          { swingVertical: parsed.swingVertical },
          'siri',
          `Siri: Vertical Swing (${SwingVertical[parsed.swingVertical]})`,
        );
        res.json({
          parsed,
          spokenResponse:
            parsed.swingVertical === SwingVertical.Default
              ? 'Turned off GREE AC vertical swing.'
              : `Set GREE AC vertical swing to ${SwingVertical[parsed.swingVertical]}.`,
          acState: result.acState,
          timers: result.timers,
          activity: (await loadStore()).activity,
        });
        return;
      }
      case 'adjust_temperature': {
        const nextTemp = clampTemperature(store.acState.targetTemp + parsed.delta);
        const result = await applyAcPatch(
          { targetTemp: nextTemp },
          'siri',
          `Siri: Adjust temperature ${parsed.delta > 0 ? `+${parsed.delta}` : parsed.delta}°C → ${nextTemp}°C`,
        );
        res.json({
          parsed,
          spokenResponse: `Adjusted GREE AC target temperature to ${result.acState.targetTemp}°C.`,
          acState: result.acState,
          timers: result.timers,
          activity: (await loadStore()).activity,
        });
        return;
      }
      case 'apply_preset': {
        const presetPatch =
          parsed.preset === 'sleep'
            ? {
                power: true,
                mode: AcMode.Cool,
                targetTemp: 25,
                fanSpeed: FanSpeed.Low,
                quiet: true,
                turbo: false,
                eco: false,
                displayLight: false,
              }
            : parsed.preset === 'quick_cool'
              ? {
                  power: true,
                  mode: AcMode.Cool,
                  targetTemp: 18,
                  fanSpeed: FanSpeed.High,
                  turbo: true,
                  quiet: false,
                  eco: false,
                  displayLight: true,
                }
              : {
                  power: true,
                  mode: AcMode.Cool,
                  targetTemp: 26,
                  fanSpeed: FanSpeed.Auto,
                  eco: true,
                  turbo: false,
                  quiet: false,
                  displayLight: true,
                };
        const presetLabel =
          parsed.preset === 'sleep'
            ? 'Sleep Mode (25°C, Quiet, LED OFF)'
            : parsed.preset === 'quick_cool'
              ? 'Quick Cool (18°C, Turbo, High Fan)'
              : 'Eco Chill (26°C, Eco, Auto Fan)';
        const result = await applyAcPatch(
          presetPatch,
          'siri',
          `Siri Preset: ${presetLabel}`,
        );
        res.json({
          parsed,
          spokenResponse: `Activated ${presetLabel} on your GREE AC.`,
          acState: result.acState,
          timers: result.timers,
          activity: (await loadStore()).activity,
        });
        return;
      }
      case 'turn_on_for_duration': {
        const result = await createOrReplaceDurationTimer({
          durationSeconds: parsed.durationSeconds,
          label: parsed.label,
          source: 'siri',
          turnOnAc: true,
          targetTemp: parsed.targetTemp,
          mode: parsed.mode ?? AcMode.Cool,
          fanSpeed: parsed.fanSpeed ?? FanSpeed.Auto,
          displayLight: parsed.displayLight ?? true,
        });
        const offTimeFormatted = new Date(
          result.timer.scheduledOffAt,
        ).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        res.json({
          parsed,
          spokenResponse: `GREE AC is on at ${result.acState.targetTemp}°C (${MODE_LABELS[result.acState.mode]} mode, ${FAN_LABELS[result.acState.fanSpeed]} fan) and scheduled to turn off automatically in ${formatDurationHuman(parsed.durationSeconds)} at ${offTimeFormatted}.`,
          acState: result.acState,
          timer: result.timer,
          timers: result.timers,
          activity: (await loadStore()).activity,
        });
        return;
      }
      case 'cancel_timer': {
        const active = store.timers.find((t) => t.status === 'active');
        if (!active) {
          res.json({
            parsed,
            spokenResponse: 'There is no active AC shutdown timer to cancel.',
            acState: store.acState,
            timers: store.timers,
            activity: store.activity,
          });
          return;
        }
        await cancelTimerById(active.id, 'siri', 'Cancelled via Siri command.');
        const updated = await loadStore();
        res.json({
          parsed,
          spokenResponse: 'Cancelled the scheduled AC shutdown timer.',
          acState: updated.acState,
          timers: updated.timers,
          activity: updated.activity,
        });
        return;
      }
      case 'status': {
        const active = store.timers.find((t) => t.status === 'active');
        const timerStr = active
          ? ` Auto-off is scheduled for ${new Date(active.scheduledOffAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`
          : '';
        res.json({
          parsed,
          spokenResponse: `GREE AC is currently ${store.acState.power ? 'ON' : 'OFF'} at ${store.acState.targetTemp}°C in ${MODE_LABELS[store.acState.mode]} mode.${timerStr}`,
          acState: store.acState,
          timers: store.timers,
          activity: store.activity,
        });
        return;
      }
      default: {
        res.status(422).json({
          parsed,
          error:
            'Could not match a supported AC command. Try "Turn on AC for 5 hours in 23°C", "Turn off the LED", or "Set AC temperature to 23 degrees".',
        });
      }
    }
  });

  // --- Device & GREE Protocol Configuration ---
  app.get('/api/device', async (_req, res) => {
    const store = await loadStore();
    const cloudStatus = getGreeCloudConfigStatus({
      region: store.device.cloudRegion,
      username: store.device.cloudUsername,
      password: store.device.cloudPassword,
    });
    res.json({
      device: sanitizeDeviceConfig(store),
      cloudStatus,
    });
  });

  app.put('/api/device', requireAuthMiddleware, async (req, res) => {
    try {
      const store = await loadStore();
      const body = req.body ?? {};

      if (typeof body.name === 'string' && body.name.trim()) {
        store.device.name = body.name.trim().slice(0, 60);
      }
      if (typeof body.ip === 'string') {
        store.device.ip = body.ip.trim() ? validateLanIp(body.ip) : '';
      }
      if (typeof body.mac === 'string') {
        store.device.mac = body.mac.trim() ? normalizeMac(body.mac) : '';
      }
      if (typeof body.lanKey === 'string' && body.lanKey.trim()) {
        const k = body.lanKey.trim();
        if (Buffer.from(k, 'utf8').length !== 16) {
          res.status(400).json({
            error: 'GREE LAN AES key must be exactly 16 UTF-8 characters.',
          });
          return;
        }
        store.device.lanKey = k;
      }
      if (
        body.transportMode === 'auto' ||
        body.transportMode === 'lan' ||
        body.transportMode === 'cloud'
      ) {
        store.device.transportMode = body.transportMode;
      }
      if (
        body.cloudRegion === 'ap' ||
        body.cloudRegion === 'eu' ||
        body.cloudRegion === 'na' ||
        body.cloudRegion === 'cn'
      ) {
        store.device.cloudRegion = body.cloudRegion;
      }
      if (typeof body.cloudUsername === 'string') {
        store.device.cloudUsername = body.cloudUsername.trim();
      }
      if (typeof body.cloudPassword === 'string' && body.cloudPassword.trim()) {
        store.device.cloudPassword = body.cloudPassword;
      }

      appendActivity(store, {
        source: 'dashboard',
        action: 'Updated Hardware & Transport Config',
        detail: `Transport: ${store.device.transportMode.toUpperCase()}`,
        transport: 'backend_scheduler',
        outcome: 'delivered',
      });
      await persistStore(store);

      const cloudStatus = getGreeCloudConfigStatus({
        region: store.device.cloudRegion,
        username: store.device.cloudUsername,
        password: store.device.cloudPassword,
      });

      res.json({
        device: sanitizeDeviceConfig(store),
        cloudStatus,
        activity: store.activity,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid device configuration.',
      });
    }
  });

  app.post('/api/device/scan', requireAuthMiddleware, async (_req, res) => {
    try {
      const devices = await scanLanForGreeDevices('255.255.255.255', 2500);
      res.json({ devices });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'UDP scan failed.',
      });
    }
  });

  app.post('/api/device/bind', requireAuthMiddleware, async (req, res) => {
    try {
      const ip = validateLanIp(String(req.body?.ip ?? ''));
      const mac = normalizeMac(String(req.body?.mac ?? ''));
      const preferredCipher =
        req.body?.cipherVersion === 'v2'
          ? 'v2'
          : req.body?.cipherVersion === 'v1'
            ? 'v1'
            : undefined;
      const { key, cipherVersion } = await bindGreeLanDevice(
        ip,
        mac,
        preferredCipher,
      );
      const store = await loadStore();
      store.device.ip = ip;
      store.device.mac = mac;
      store.device.lanKey = key;
      store.device.cipherVersion = cipherVersion;
      store.device.lastConnectedAt = new Date().toISOString();
      store.device.lastError = null;
      appendActivity(store, {
        source: 'dashboard',
        action: `Bound GREE AC over LAN UDP (${cipherVersion.toUpperCase()})`,
        detail: `Paired ${ip}:7000 (${mac}) using Cipher ${cipherVersion.toUpperCase()}.`,
        transport: 'lan_udp',
        outcome: 'delivered',
      });
      await persistStore(store);
      res.json({
        ok: true,
        device: sanitizeDeviceConfig(store),
        activity: store.activity,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'LAN bind failed.',
      });
    }
  });

  app.post('/api/device/cloud-test', requireAuthMiddleware, async (_req, res) => {
    const store = await loadStore();
    if (!store.device.cloudUsername || !store.device.cloudPassword) {
      res.status(400).json({
        ok: false,
        message: 'Save your GREE+ email/username and password first.',
      });
      return;
    }
    const result = await testGreeCloudLogin({
      region: store.device.cloudRegion,
      username: store.device.cloudUsername,
      password: store.device.cloudPassword,
    });
    res.json(result);
  });

  // --- Read-only iOS Xcode & GitHub Actions Bundle Viewer ---
  app.get('/api/ios-bundle', async (_req, res) => {
    const files = await listIosProjectFiles();
    res.json({ files });
  });

  // --- Vite Dev / Production Static Serving ---
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', async (_req, res) => {
      const html = await fs.readFile(path.join(distDir, 'index.html'), 'utf8');
      res.status(200).type('html').send(html);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GREE Smart AC Controller listening on http://0.0.0.0:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
