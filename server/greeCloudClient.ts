import crypto from 'node:crypto';

export type GreeCloudRegion = 'ap' | 'eu' | 'na' | 'cn';

const REGION_HOSTS: Record<GreeCloudRegion, string> = {
  ap: 'apgrih.gree.com',
  eu: 'eugrih.gree.com',
  na: 'nagrih.gree.com',
  cn: 'grih.gree.com',
};

export interface GreeCloudCredentials {
  region: GreeCloudRegion;
  username: string;
  password: string;
  appId?: string;
  appKey?: string;
}

export interface GreeCloudSession {
  token: string;
  uid: string;
  host: string;
  expiresAt: number;
}

export interface GreeCloudResult {
  ok: boolean;
  message: string;
  devices?: Array<{ mac: string; name: string; model: string; online: boolean }>;
}

function buildCloudSign(params: Record<string, string>, appKey: string): string {
  const sortedKeys = Object.keys(params).sort();
  const base = sortedKeys.map((k) => `${k}=${params[k]}`).join('&') + appKey;
  return crypto.createHash('md5').update(base, 'utf8').digest('hex');
}

export function getGreeCloudConfigStatus(creds: Partial<GreeCloudCredentials>): {
  hasAppSecret: boolean;
  hasUserCredentials: boolean;
  host: string;
  note: string;
} {
  const region = creds.region ?? 'ap';
  const host = REGION_HOSTS[region] ?? REGION_HOSTS.ap;
  const appId = creds.appId || process.env.GREE_CLOUD_APP_ID || '';
  const appKey = creds.appKey || process.env.GREE_CLOUD_APP_KEY || '';
  const username = creds.username || process.env.GREE_CLOUD_USERNAME || '';
  const password = creds.password || process.env.GREE_CLOUD_PASSWORD || '';

  const hasAppSecret = Boolean(appId && appKey);
  const hasUserCredentials = Boolean(username && password);

  let note =
    'GREE+ Cloud uses proprietary regional gateways (' +
    host +
    ') that require an appId/appKey signature from the GREE+ mobile client in addition to your GREE+ account login.';
  if (hasAppSecret && hasUserCredentials) {
    note = `Ready to authenticate against https://${host} with configured GREE+ Cloud app signature and account.`;
  } else if (!hasAppSecret) {
    note +=
      ' Set GREE_CLOUD_APP_ID and GREE_CLOUD_APP_KEY in environment secrets, or host this backend on your home network to bridge LAN UDP port 7000 securely to iOS over HTTPS.';
  }

  return { hasAppSecret, hasUserCredentials, host, note };
}

export async function testGreeCloudLogin(
  creds: GreeCloudCredentials,
): Promise<GreeCloudResult> {
  const appId = creds.appId || process.env.GREE_CLOUD_APP_ID;
  const appKey = creds.appKey || process.env.GREE_CLOUD_APP_KEY;
  const host = REGION_HOSTS[creds.region] ?? REGION_HOSTS.ap;

  if (!appId || !appKey) {
    return {
      ok: false,
      message:
        'GREE_CLOUD_APP_ID and GREE_CLOUD_APP_KEY are not configured. GREE+ Cloud servers reject unsigned logins without the mobile client appKey. Use LAN UDP Port 7000 on a home host (Raspberry Pi / PC + Tailscale/Cloudflare Tunnel) for 100% reliable remote access without undocumented cloud keys.',
    };
  }

  const timestamp = Math.floor(Date.now() / 1000).toString();
  const bodyObj: Record<string, string> = {
    appId,
    t: timestamp,
    user: creds.username,
    psw: crypto.createHash('md5').update(creds.password, 'utf8').digest('hex'),
  };
  bodyObj.sign = buildCloudSign(bodyObj, appKey);

  try {
    const response = await fetch(`https://${host}/App/UserLoginV2`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(bodyObj),
      signal: AbortSignal.timeout(6000),
    });

    if (!response.ok) {
      return {
        ok: false,
        message: `GREE Cloud (${host}) responded with HTTP ${response.status}.`,
      };
    }

    const data = (await response.json()) as {
      r?: number;
      token?: string;
      uid?: string;
      msg?: string;
    };

    if (data.r !== 200 || !data.token) {
      return {
        ok: false,
        message: `GREE Cloud rejected login (code ${data.r ?? 'unknown'}: ${data.msg ?? 'invalid credentials or app signature'}).`,
      };
    }

    return {
      ok: true,
      message: `Authenticated with GREE Cloud (${host}) as UID ${data.uid ?? 'verified'}.`,
    };
  } catch (err) {
    return {
      ok: false,
      message: `Unable to reach GREE Cloud (${host}): ${err instanceof Error ? err.message : 'network error'}.`,
    };
  }
}

export async function sendGreeCloudCommand(
  creds: GreeCloudCredentials,
  mac: string,
  opt: string[],
  p: number[],
): Promise<GreeCloudResult> {
  const appId = creds.appId || process.env.GREE_CLOUD_APP_ID;
  const appKey = creds.appKey || process.env.GREE_CLOUD_APP_KEY;
  const host = REGION_HOSTS[creds.region] ?? REGION_HOSTS.ap;

  if (!appId || !appKey) {
    return {
      ok: false,
      message:
        'GREE Cloud app credentials (GREE_CLOUD_APP_ID / GREE_CLOUD_APP_KEY) are not configured on the server.',
    };
  }

  const login = await testGreeCloudLogin(creds);
  if (!login.ok) return login;

  // Note: Full GREE Cloud control requires the session token returned from UserLoginV2
  // plus device sub-key from GetDevsOfUser. Since GREE updates cloud signing per app version,
  // we surface exact protocol responses rather than simulating success.
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const cmdParams: Record<string, string> = {
    appId,
    mac,
    t: timestamp,
    opt: JSON.stringify(opt),
    p: JSON.stringify(p),
  };
  cmdParams.sign = buildCloudSign(cmdParams, appKey);

  try {
    const res = await fetch(`https://${host}/App/SendCmd`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cmdParams),
      signal: AbortSignal.timeout(6000),
    });
    const json = (await res.json()) as { r?: number; msg?: string };
    if (json.r === 200) {
      return { ok: true, message: `Command delivered via GREE Cloud (${host}).` };
    }
    return {
      ok: false,
      message: `GREE Cloud SendCmd returned code ${json.r ?? 'unknown'}: ${json.msg ?? 'rejected'}`,
    };
  } catch (err) {
    return {
      ok: false,
      message: `GREE Cloud command error: ${err instanceof Error ? err.message : 'network error'}`,
    };
  }
}
