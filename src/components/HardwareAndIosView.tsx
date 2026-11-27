import { useEffect, useState } from 'react';
import {
  Check,
  Cloud,
  Copy,
  FileCode2,
  Radar,
  Server,
  Wifi,
} from 'lucide-react';
import type { DeviceConfig, TransportMode } from '../shared/acLogic';
import {
  apiClient,
  type CloudStatusInfo,
  type IosProjectFile,
} from '../types/api';

interface HardwareAndIosViewProps {
  device: DeviceConfig;
  cloudNote: string;
  onConfigSaved: () => Promise<void>;
}

interface DiscoveredDevice {
  ip: string;
  mac: string;
  name: string;
  model: string;
  firmware: string;
  cipherVersion?: 'v1' | 'v2';
}

export function HardwareAndIosView({
  device,
  cloudNote,
  onConfigSaved,
}: HardwareAndIosViewProps) {
  const [name, setName] = useState(device.name);
  const [ip, setIp] = useState(device.ip);
  const [mac, setMac] = useState(device.mac);
  const [lanKey, setLanKey] = useState('');
  const [transportMode, setTransportMode] = useState<TransportMode>(
    device.transportMode,
  );
  const [cloudRegion, setCloudRegion] = useState(device.cloudRegion);
  const [cloudUsername, setCloudUsername] = useState(device.cloudUsername);
  const [cloudPassword, setCloudPassword] = useState('');

  const [scanning, setScanning] = useState(false);
  const [discovered, setDiscovered] = useState<DiscoveredDevice[]>([]);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [cloudInfo, setCloudInfo] = useState<CloudStatusInfo | null>(null);

  const [iosFiles, setIosFiles] = useState<IosProjectFile[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>('');
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    setName(device.name);
    setIp(device.ip);
    setMac(device.mac);
    setTransportMode(device.transportMode);
    setCloudRegion(device.cloudRegion);
    setCloudUsername(device.cloudUsername);
  }, [device]);

  useEffect(() => {
    apiClient
      .request<{ files: IosProjectFile[] }>('/api/ios-bundle')
      .then((res) => {
        setIosFiles(res.files);
        if (res.files.length > 0 && !selectedPath) {
          const preferred =
            res.files.find((f) => f.path.includes('GreeACIntents.swift')) ??
            res.files[0];
          setSelectedPath(preferred.path);
        }
      })
      .catch(() => {
        // ignore
      });
  }, [selectedPath]);

  const activeFile =
    iosFiles.find((f) => f.path === selectedPath) ?? iosFiles[0] ?? null;

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiClient.request<{ cloudStatus: CloudStatusInfo }>(
        '/api/device',
        {
          method: 'PUT',
          body: JSON.stringify({
            name,
            ip,
            mac,
            lanKey: lanKey || undefined,
            transportMode,
            cloudRegion,
            cloudUsername,
            cloudPassword: cloudPassword || undefined,
          }),
        },
      );
      setCloudInfo(res.cloudStatus);
      setLanKey('');
      setCloudPassword('');
      setFeedback('Saved GREE hardware & transport settings.');
      await onConfigSaved();
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'Failed to save configuration.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleScanLan() {
    setScanning(true);
    setFeedback(null);
    try {
      const res = await apiClient.request<{ devices: DiscoveredDevice[] }>(
        '/api/device/scan',
        { method: 'POST' },
      );
      setDiscovered(res.devices);
      if (res.devices.length === 0) {
        setFeedback(
          'No GREE units responded on UDP broadcast 255.255.255.255:7000 from this server subnet. Run this backend on your home LAN or enter IP & MAC manually.',
        );
      } else {
        setFeedback(`Discovered ${res.devices.length} GREE device(s) on LAN.`);
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'LAN scan failed.');
    } finally {
      setScanning(false);
    }
  }

  async function handleBind(
    targetIp: string,
    targetMac: string,
    cipherVersion?: 'v1' | 'v2',
  ) {
    setSaving(true);
    setFeedback(null);
    try {
      await apiClient.request('/api/device/bind', {
        method: 'POST',
        body: JSON.stringify({ ip: targetIp, mac: targetMac, cipherVersion }),
      });
      setFeedback(`Successfully bound to GREE AC at ${targetIp}:7000.`);
      await onConfigSaved();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Bind failed.');
    } finally {
      setSaving(false);
    }
  }

  async function handleTestCloud() {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiClient.request<{ ok: boolean; message: string }>(
        '/api/device/cloud-test',
        { method: 'POST' },
      );
      setFeedback(res.message);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Cloud login test failed.');
    } finally {
      setSaving(false);
    }
  }

  async function copySelectedFile() {
    if (!activeFile) return;
    await navigator.clipboard.writeText(activeFile.content);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  }

  return (
    <div className="space-y-6">
      {/* Hardware & GREE Cloud / LAN Configuration */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h1 className="font-display text-lg font-bold text-slate-900">
                GREE GS-18XZNA3V/I Connection &amp; Protocol Setup
              </h1>
              <p className="mt-0.5 text-xs text-slate-500">
                Supports direct LAN UDP (port 7000, AES-128-ECB) and regional GREE+ Cloud gateways
              </p>
            </div>
            <button
              type="button"
              onClick={handleScanLan}
              disabled={scanning}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Radar className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{scanning ? 'Scanning UDP 7000…' : 'Scan Home LAN'}</span>
            </button>
          </div>

          {discovered.length > 0 && (
            <div className="mt-4 space-y-2">
              {discovered.map((d) => (
                <div
                  key={d.mac}
                  className="flex items-center justify-between rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <div className="font-semibold text-slate-900">
                      {d.name} ({d.model})
                    </div>
                    <div className="font-mono text-slate-600">
                      IP {d.ip} · MAC {d.mac} · FW {d.firmware} ({(d.cipherVersion ?? 'v1').toUpperCase()})
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleBind(d.ip, d.mac, d.cipherVersion)}
                    className="rounded-md bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-700"
                  >
                    Bind &amp; Fetch Key
                  </button>
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleSaveConfig} className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="dev-name"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Unit Label
                </label>
                <input
                  id="dev-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-600 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="transport-mode"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Routing Preference
                </label>
                <select
                  id="transport-mode"
                  value={transportMode}
                  onChange={(e) =>
                    setTransportMode(e.target.value as TransportMode)
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-sky-600 focus:outline-none"
                >
                  <option value="auto">Auto (LAN UDP first, Cloud fallback)</option>
                  <option value="lan">Home LAN UDP Port 7000 Only</option>
                  <option value="cloud">GREE+ Cloud Gateway Only</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="ac-ip"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  AC Local IPv4
                </label>
                <input
                  id="ac-ip"
                  type="text"
                  value={ip}
                  onChange={(e) => setIp(e.target.value)}
                  placeholder="192.168.1.45"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-sky-600 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="ac-mac"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  AC Wi-Fi MAC
                </label>
                <input
                  id="ac-mac"
                  type="text"
                  value={mac}
                  onChange={(e) => setMac(e.target.value)}
                  placeholder="f4911e123456"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-sky-600 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="ac-key"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  16-Char AES Key {device.hasLanKey ? '(Stored)' : ''}
                </label>
                <input
                  id="ac-key"
                  type="password"
                  value={lanKey}
                  onChange={(e) => setLanKey(e.target.value)}
                  placeholder={device.hasLanKey ? '••••••••••••' : 'Auto-filled on Bind'}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-sky-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="border-t border-slate-100 pt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="cloud-region"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  GREE+ Cloud Region
                </label>
                <select
                  id="cloud-region"
                  value={cloudRegion}
                  onChange={(e) =>
                    setCloudRegion(e.target.value as DeviceConfig['cloudRegion'])
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-sky-600 focus:outline-none"
                >
                  <option value="ap">Asia-Pacific (apgrih)</option>
                  <option value="eu">Europe (eugrih)</option>
                  <option value="na">North America (nagrih)</option>
                  <option value="cn">Global (grih)</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="cloud-user"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  GREE+ Account Email
                </label>
                <input
                  id="cloud-user"
                  type="text"
                  value={cloudUsername}
                  onChange={(e) => setCloudUsername(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-600 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="cloud-pass"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  GREE+ Password {device.hasCloudPassword ? '(Stored)' : ''}
                </label>
                <input
                  id="cloud-pass"
                  type="password"
                  value={cloudPassword}
                  onChange={(e) => setCloudPassword(e.target.value)}
                  placeholder={device.hasCloudPassword ? '••••••••' : 'Account password'}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                Save Hardware Settings
              </button>
              {ip && mac && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleBind(ip, mac)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
                >
                  <Wifi className="h-4 w-4" aria-hidden="true" />
                  <span>Bind LAN Key</span>
                </button>
              )}
              <button
                type="button"
                disabled={saving}
                onClick={handleTestCloud}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
              >
                <Cloud className="h-4 w-4" aria-hidden="true" />
                <span>Test GREE Cloud Login</span>
              </button>
            </div>

            {feedback && (
              <p className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-800">
                {feedback}
              </p>
            )}
          </form>
        </section>

        {/* Protocol Transparency & Remote Architecture */}
        <section className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Server className="h-5 w-5 text-sky-600" aria-hidden="true" />
            <h2 className="font-display text-base font-bold text-slate-900">
              How Remote Control &amp; GREE Cloud Work
            </h2>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            {cloudInfo?.note ?? cloudNote}
          </p>

          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
            <div>
              <strong className="font-semibold text-slate-900">
                1. Free Remote Access Without a VPS or Domain:
              </strong>{' '}
              Run this backend on your Windows PC on the same Wi-Fi as your GS-18XZNA3V/I and start a free Cloudflare Quick Tunnel (<code className="font-mono">cloudflared tunnel --url http://localhost:3000</code>). Paste the generated <code className="font-mono">https://*.trycloudflare.com</code> URL and your Bearer token into iPhone Settings or an Apple Shortcut calling <code className="font-mono">POST /api/siri/command</code>.
            </div>
            <div>
              <strong className="font-semibold text-slate-900">
                2. Direct GREE+ Cloud Path:
              </strong>{' '}
              GREE+ servers (<code className="font-mono">apgrih.gree.com</code> / <code className="font-mono">grih.gree.com</code>) validate MD5 signatures computed with <code className="font-mono">GREE_CLOUD_APP_ID</code> and <code className="font-mono">GREE_CLOUD_APP_KEY</code>. Supply those as server environment variables if you extracted them for your firmware.
            </div>
            <div>
              <strong className="font-semibold text-slate-900">
                3. Native iOS .ipa &amp; Apple Shortcuts:
              </strong>{' '}
              Use Apple&apos;s built-in Shortcuts app with <code className="font-mono">POST /api/siri/command</code> + <code className="font-mono">Authorization: Bearer &lt;token&gt;</code> immediately with zero signing, or add <code className="font-mono">APPLE_CERT_P12_BASE64</code>, <code className="font-mono">APPLE_CERT_PASSWORD</code>, <code className="font-mono">APPLE_PROVISIONING_PROFILE_BASE64</code>, and <code className="font-mono">APPLE_TEAM_ID</code> to GitHub Secrets to export the signed <code className="font-mono">.ipa</code>.
            </div>
          </div>
        </section>
      </div>

      {/* Native iOS SwiftUI & Workflow Code Inspector */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-2">
            <FileCode2 className="h-5 w-5 text-slate-700" aria-hidden="true" />
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Native SwiftUI iOS Project &amp; GitHub Actions Workflow
              </h2>
              <p className="text-xs text-slate-500">
                Live files from <code className="font-mono">ios/</code> and <code className="font-mono">.github/workflows/</code> ready to push from Windows
              </p>
            </div>
          </div>

          {activeFile && (
            <button
              type="button"
              onClick={copySelectedFile}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              {copiedCode ? (
                <Check className="h-3.5 w-3.5 text-emerald-700" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copiedCode ? 'Copied File' : 'Copy Source'}</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12">
          <aside className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-100 p-3 max-h-96 overflow-y-auto">
            <ul className="space-y-1">
              {iosFiles.map((file) => {
                const selected = file.path === activeFile?.path;
                return (
                  <li key={file.path}>
                    <button
                      type="button"
                      onClick={() => setSelectedPath(file.path)}
                      className={`w-full rounded-md px-3 py-2 text-left font-mono text-xs transition-colors truncate ${
                        selected
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {file.path}
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>

          <div className="lg:col-span-8 p-4 max-h-96 overflow-auto bg-slate-950 text-slate-100 rounded-b-xl lg:rounded-bl-none lg:rounded-br-xl">
            {activeFile ? (
              <pre className="font-mono text-xs leading-relaxed">
                <code>{activeFile.content}</code>
              </pre>
            ) : (
              <p className="text-xs text-slate-400">Loading repository files…</p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
