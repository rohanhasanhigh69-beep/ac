import dgram from 'node:dgram';
import net from 'node:net';
import {
  GREE_GENERIC_AES_KEY,
  GREE_V2_GENERIC_KEY,
  decryptGreeV1,
  decryptGreeV2,
  encryptGreeV1,
  encryptGreeV2,
} from './greeCrypto';
import { GREE_STATUS_COLUMNS, parseGreeStatusValues } from '../src/shared/acLogic';

const GREE_UDP_PORT = 7000;

function isLanDebugEnabled(): boolean {
  const flag = process.env.GREE_LAN_DEBUG;
  return flag !== '0' && flag !== 'false';
}

function logLan(
  phase: 'scan' | 'bind' | 'status' | 'cmd',
  event: string,
  details: Record<string, unknown>,
): void {
  if (!isLanDebugEnabled()) return;
  console.log(`[GREE LAN][${phase}][${event}]`, JSON.stringify(details));
}

export type GreeCipherVersion = 'v1' | 'v2';

export interface DiscoveredGreeDevice {
  ip: string;
  mac: string;
  name: string;
  model: string;
  firmware: string;
  cipherVersion: GreeCipherVersion;
}

export function validateLanIp(ip: string): string {
  const trimmed = ip.trim();
  if (!net.isIPv4(trimmed)) {
    throw new Error('AC IP address must be a valid IPv4 address.');
  }
  if (
    trimmed.startsWith('127.') ||
    trimmed.startsWith('169.254.') ||
    trimmed === '0.0.0.0'
  ) {
    throw new Error('Loopback and link-local addresses are not permitted.');
  }
  return trimmed;
}

export function normalizeMac(mac: string): string {
  const hex = mac.trim().toLowerCase().replace(/[^0-9a-f]/g, '');
  if (hex.length !== 12) {
    throw new Error('MAC address must contain 12 hexadecimal characters.');
  }
  return hex;
}

function sendUdpPacket<T = Record<string, unknown>>(
  ip: string,
  payload: Record<string, unknown>,
  timeoutMs = 2500,
  phase: 'bind' | 'status' | 'cmd' = 'cmd',
): Promise<{ response: T; remoteIp: string }> {
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket('udp4');
    const rawJson = JSON.stringify(payload);
    const message = Buffer.from(rawJson, 'utf8');
    let settled = false;

    logLan(phase, 'UDP_TX', {
      target: `${ip}:${GREE_UDP_PORT}`,
      bytes: message.length,
      json: rawJson,
      hex: message.toString('hex'),
    });

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        socket.close();
        reject(new Error(`UDP request to ${ip}:${GREE_UDP_PORT} timed out after ${timeoutMs}ms`));
      }
    }, timeoutMs);

    socket.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        socket.close();
        reject(err);
      }
    });

    socket.on('message', (msg, rinfo) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        socket.close();
        const recvJson = msg.toString('utf8');
        logLan(phase, 'UDP_RX', {
          from: `${rinfo.address}:${rinfo.port}`,
          bytes: msg.length,
          json: recvJson,
          hex: msg.toString('hex'),
        });
        try {
          const parsed = JSON.parse(recvJson) as T;
          resolve({ response: parsed, remoteIp: rinfo.address });
        } catch (err) {
          reject(err);
        }
      }
    });

    socket.send(message, 0, message.length, GREE_UDP_PORT, ip, (err) => {
      if (err && !settled) {
        settled = true;
        clearTimeout(timer);
        socket.close();
        reject(err);
      }
    });
  });
}

export async function scanLanForGreeDevices(
  broadcastAddress = '255.255.255.255',
  timeoutMs = 3000,
): Promise<DiscoveredGreeDevice[]> {
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket('udp4');
    const devices = new Map<string, DiscoveredGreeDevice>();
    const scanPayload = Buffer.from(JSON.stringify({ t: 'scan' }), 'utf8');

    const finish = () => {
      try {
        socket.close();
      } catch {
        // ignore double-close
      }
      resolve(Array.from(devices.values()));
    };

    const timer = setTimeout(finish, timeoutMs);

    socket.on('error', (err) => {
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // ignore
      }
      reject(err);
    });

    socket.on('message', (msg, rinfo) => {
      try {
        const envelope = JSON.parse(msg.toString('utf8')) as {
          t?: string;
          pack?: string;
          tag?: string;
        };
        if (envelope.t === 'pack' && typeof envelope.pack === 'string') {
          let info: {
            mac?: string;
            name?: string;
            model?: string;
            ver?: string;
          } | null = null;
          let detectedCipher: GreeCipherVersion = 'v1';

          if (typeof envelope.tag === 'string' && envelope.tag.length > 0) {
            detectedCipher = 'v2';
            info = decryptGreeV2(
              envelope.pack,
              envelope.tag,
              GREE_V2_GENERIC_KEY,
            );
          } else {
            try {
              info = decryptGreeV1(envelope.pack, GREE_GENERIC_AES_KEY);
            } catch {
              info = null;
            }
          }

          if (info?.mac) {
            const fw = info.ver ?? 'unknown';
            if (fw.toUpperCase().startsWith('V2')) {
              detectedCipher = 'v2';
            }
            devices.set(info.mac, {
              ip: rinfo.address,
              mac: info.mac,
              name: info.name ?? 'GREE AC',
              model: info.model ?? 'GS-18XZNA3V/I',
              firmware: fw,
              cipherVersion: detectedCipher,
            });
          }
        }
      } catch {
        // ignore non-GREE responses
      }
    });

    socket.bind(0, () => {
      try {
        socket.setBroadcast(true);
        socket.send(
          scanPayload,
          0,
          scanPayload.length,
          GREE_UDP_PORT,
          broadcastAddress,
        );
      } catch (err) {
        clearTimeout(timer);
        socket.close();
        reject(err);
      }
    });
  });
}

async function bindWithCipher(
  ip: string,
  mac: string,
  cipherVersion: GreeCipherVersion,
): Promise<{ key: string; cipherVersion: GreeCipherVersion }> {
  const bindPayload = { mac, t: 'bind', uid: 0 };
  logLan('bind', 'PLAIN_TX', { cipherVersion, ip, payload: bindPayload });

  if (cipherVersion === 'v2') {
    const { pack, tag } = encryptGreeV2(bindPayload, GREE_V2_GENERIC_KEY);
    const { response } = await sendUdpPacket<{
      t?: string;
      pack?: string;
      tag?: string;
    }>(
      ip,
      {
        cid: 'app',
        i: 1,
        t: 'pack',
        uid: 0,
        tcid: mac,
        pack,
        tag,
      },
      2500,
      'bind',
    );

    if (response.t !== 'pack' || !response.pack) {
      throw new Error('Unexpected V2 bind response from GREE AC unit.');
    }
    const unpacked = response.tag
      ? decryptGreeV2<{ t?: string; key?: string; r?: number }>(
          response.pack,
          response.tag,
          GREE_V2_GENERIC_KEY,
        )
      : decryptGreeV1<{ t?: string; key?: string; r?: number }>(
          response.pack,
          GREE_GENERIC_AES_KEY,
        );
    logLan('bind', 'PLAIN_RX', { cipherVersion: 'v2', payload: unpacked });
    if (typeof unpacked.r === 'number' && unpacked.r !== 200) {
      throw new Error(`GREE AC V2 bind returned status code ${unpacked.r}`);
    }
    if (!unpacked.key) {
      throw new Error('GREE AC V2 bind response did not include an encryption key.');
    }
    return { key: unpacked.key, cipherVersion: 'v2' };
  }

  const pack = encryptGreeV1(bindPayload, GREE_GENERIC_AES_KEY);
  const { response } = await sendUdpPacket<{ t?: string; pack?: string }>(
    ip,
    {
      cid: 'app',
      i: 1,
      t: 'pack',
      uid: 0,
      tcid: mac,
      pack,
    },
    2500,
    'bind',
  );

  if (response.t !== 'pack' || !response.pack) {
    throw new Error('Unexpected bind response from GREE AC unit.');
  }

  const unpacked = decryptGreeV1<{ t?: string; key?: string; r?: number }>(
    response.pack,
    GREE_GENERIC_AES_KEY,
  );
  logLan('bind', 'PLAIN_RX', { cipherVersion: 'v1', payload: unpacked });
  if (typeof unpacked.r === 'number' && unpacked.r !== 200) {
    throw new Error(`GREE AC V1 bind returned status code ${unpacked.r}`);
  }
  if (!unpacked.key) {
    throw new Error('GREE AC bind response did not include an encryption key.');
  }
  return { key: unpacked.key, cipherVersion: 'v1' };
}

export async function bindGreeLanDevice(
  ip: string,
  mac: string,
  preferredCipher?: GreeCipherVersion,
): Promise<{ key: string; cipherVersion: GreeCipherVersion }> {
  const validIp = validateLanIp(ip);
  const validMac = normalizeMac(mac);

  const order: GreeCipherVersion[] =
    preferredCipher === 'v2' ? ['v2', 'v1'] : ['v1', 'v2'];

  let lastError: unknown;
  for (const cipher of order) {
    try {
      return await bindWithCipher(validIp, validMac, cipher);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Unable to bind with GREE AC using V1 or V2 cipher.');
}

function buildEncryptedEnvelope(
  payload: Record<string, unknown>,
  mac: string,
  deviceKey: string,
  cipherVersion: GreeCipherVersion,
): Record<string, unknown> {
  if (cipherVersion === 'v2') {
    const { pack, tag } = encryptGreeV2(payload, deviceKey);
    return {
      cid: 'app',
      i: 0,
      t: 'pack',
      uid: 0,
      tcid: mac,
      pack,
      tag,
    };
  }
  const pack = encryptGreeV1(payload, deviceKey);
  return {
    cid: 'app',
    i: 0,
    t: 'pack',
    uid: 0,
    tcid: mac,
    pack,
  };
}

function decryptResponseEnvelope<T = Record<string, unknown>>(
  response: { t?: string; pack?: string; tag?: string },
  deviceKey: string,
  cipherVersion: GreeCipherVersion,
): T {
  if (response.t !== 'pack' || !response.pack) {
    throw new Error('Invalid packet from GREE AC.');
  }
  if (cipherVersion === 'v2' || response.tag) {
    if (!response.tag) {
      return decryptGreeV1<T>(response.pack, deviceKey);
    }
    return decryptGreeV2<T>(response.pack, response.tag, deviceKey);
  }
  return decryptGreeV1<T>(response.pack, deviceKey);
}

export async function queryGreeLanStatus(
  ip: string,
  mac: string,
  deviceKey: string,
  cipherVersion: GreeCipherVersion = 'v1',
) {
  const validIp = validateLanIp(ip);
  const validMac = normalizeMac(mac);

  const attempt = async (cipher: GreeCipherVersion) => {
    const statusPayload = {
      cols: [...GREE_STATUS_COLUMNS],
      mac: validMac,
      t: 'status',
    };
    logLan('status', 'PLAIN_TX', { cipher, ip: validIp, payload: statusPayload });

    const envelope = buildEncryptedEnvelope(
      statusPayload,
      validMac,
      deviceKey,
      cipher,
    );

    const { response } = await sendUdpPacket<{
      t?: string;
      pack?: string;
      tag?: string;
    }>(validIp, envelope, 2500, 'status');

    const unpacked = decryptResponseEnvelope<{
      t?: string;
      cols?: string[];
      dat?: number[];
      r?: number;
    }>(response, deviceKey, cipher);
    logLan('status', 'PLAIN_RX', { cipher, payload: unpacked });

    if (!unpacked.cols || !unpacked.dat) {
      throw new Error('GREE AC status packet missing cols/dat.');
    }

    return parseGreeStatusValues(unpacked.cols, unpacked.dat);
  };

  try {
    return await attempt(cipherVersion);
  } catch (primaryErr) {
    const alt: GreeCipherVersion = cipherVersion === 'v2' ? 'v1' : 'v2';
    try {
      return await attempt(alt);
    } catch {
      throw primaryErr;
    }
  }
}

export async function sendGreeLanCommand(
  ip: string,
  mac: string,
  deviceKey: string,
  opt: string[],
  p: number[],
  cipherVersion: GreeCipherVersion = 'v1',
): Promise<{ ok: boolean }> {
  const validIp = validateLanIp(ip);
  const validMac = normalizeMac(mac);

  const attempt = async (cipher: GreeCipherVersion) => {
    const cmdPayload = {
      mac: validMac,
      opt,
      p,
      t: 'cmd',
    };
    logLan('cmd', 'PLAIN_TX', { cipher, ip: validIp, payload: cmdPayload });

    const envelope = buildEncryptedEnvelope(
      cmdPayload,
      validMac,
      deviceKey,
      cipher,
    );

    const { response } = await sendUdpPacket<{
      t?: string;
      pack?: string;
      tag?: string;
    }>(validIp, envelope, 2500, 'cmd');

    const unpacked = decryptResponseEnvelope<{
      r?: number;
      t?: string;
      opt?: string[];
      p?: number[];
      val?: number[];
    }>(response, deviceKey, cipher);
    logLan('cmd', 'PLAIN_RX', { cipher, payload: unpacked });

    const isSuccess =
      unpacked.r === 200 ||
      (unpacked.t === 'res' && unpacked.r === undefined);
    if (!isSuccess) {
      throw new Error(`GREE AC returned status code ${unpacked.r ?? 'unknown'}`);
    }
    return { ok: true };
  };

  try {
    return await attempt(cipherVersion);
  } catch (primaryErr) {
    const alt: GreeCipherVersion = cipherVersion === 'v2' ? 'v1' : 'v2';
    console.warn(
      `[GREE LAN] ${cipherVersion.toUpperCase()} cmd to ${validIp} failed (${
        primaryErr instanceof Error ? primaryErr.message : primaryErr
      }), retrying with ${alt.toUpperCase()}...`,
    );
    try {
      return await attempt(alt);
    } catch (altErr) {
      console.error(
        `[GREE LAN] Both ${cipherVersion.toUpperCase()} and ${alt.toUpperCase()} cmd failed:`,
        altErr,
      );
      throw primaryErr;
    }
  }
}
