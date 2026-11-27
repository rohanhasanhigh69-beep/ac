/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import type { AcState } from './shared/acLogic';
import {
  apiClient,
  type AcStatusSnapshot,
  type AuthStatusResponse,
} from './types/api';
import { TopBar, type NavTab } from './components/TopBar';
import { DashboardView } from './components/DashboardView';
import { TimersView } from './components/TimersView';
import { SiriIntentsView } from './components/SiriIntentsView';
import { HardwareAndIosView } from './components/HardwareAndIosView';
import { AuthPairingModal } from './components/AuthPairingModal';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [snapshot, setSnapshot] = useState<AcStatusSnapshot | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [pairingOpen, setPairingOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [statusRes, authRes] = await Promise.all([
        apiClient.request<AcStatusSnapshot>('/api/ac/status'),
        apiClient.request<AuthStatusResponse>('/api/auth/status'),
      ]);
      setSnapshot(statusRes);
      setAuthStatus(authRes);
      setErrorBanner(null);
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Unable to reach controller backend.',
      );
    }
  }, []);

  useEffect(() => {
    void loadAll();
    const interval = setInterval(() => {
      void loadAll();
    }, 8000);
    return () => clearInterval(interval);
  }, [loadAll]);

  async function handlePatchAc(patch: Partial<AcState>) {
    setBusy(true);
    setErrorBanner(null);
    try {
      await apiClient.request('/api/ac/control', {
        method: 'POST',
        body: JSON.stringify({ ...patch, source: 'dashboard' }),
      });
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Command failed.';
      setErrorBanner(msg);
      if (msg.toLowerCase().includes('unauthorized')) {
        setPairingOpen(true);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleSyncHardware() {
    setBusy(true);
    setErrorBanner(null);
    try {
      const res = await apiClient.request<{ synced: boolean; message: string }>(
        '/api/ac/sync',
        { method: 'POST' },
      );
      if (!res.synced) {
        setErrorBanner(res.message);
      }
      await loadAll();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Sync failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateTimer(
    durationSeconds: number,
    turnOnAc: boolean,
    label?: string,
  ) {
    setBusy(true);
    setErrorBanner(null);
    try {
      await apiClient.request('/api/timers', {
        method: 'POST',
        body: JSON.stringify({
          durationSeconds,
          turnOnAc,
          label,
          source: 'dashboard',
        }),
      });
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Timer creation failed.';
      setErrorBanner(msg);
      if (msg.toLowerCase().includes('unauthorized')) {
        setPairingOpen(true);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateTimer(timerId: string, durationSeconds: number) {
    setBusy(true);
    setErrorBanner(null);
    try {
      await apiClient.request(`/api/timers/${timerId}`, {
        method: 'PATCH',
        body: JSON.stringify({ durationSeconds }),
      });
      await loadAll();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Timer update failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelTimer(timerId: string) {
    setBusy(true);
    setErrorBanner(null);
    try {
      await apiClient.request(`/api/timers/${timerId}`, { method: 'DELETE' });
      await loadAll();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Timer cancellation failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        authStatus={authStatus}
        onOpenPairingModal={() => setPairingOpen(true)}
      />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {authStatus?.mode === 'unclaimed_preview' && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5">
            <p className="text-xs text-slate-700">
              <strong className="font-semibold text-slate-900">
                Remote Access Unclaimed:
              </strong>{' '}
              Claim an admin passcode to protect remote endpoints and generate iOS Keychain Bearer tokens.
            </p>
            <button
              type="button"
              onClick={() => setPairingOpen(true)}
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
            >
              Claim Passcode &amp; Pair iOS
            </button>
          </div>
        )}

        {errorBanner && (
          <div
            role="alert"
            className="mb-6 flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900"
          >
            <span>{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="text-amber-800 underline hover:text-amber-950 whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>
        )}

        {!snapshot ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7 h-96 animate-pulse rounded-xl border border-slate-200 bg-white" />
            <div className="lg:col-span-5 h-96 animate-pulse rounded-xl border border-slate-200 bg-white" />
          </div>
        ) : (
          <>
            {activeTab === 'dashboard' && (
              <DashboardView
                acState={snapshot.acState}
                device={snapshot.device}
                timers={snapshot.timers}
                activity={snapshot.activity}
                busy={busy}
                onPatchAc={handlePatchAc}
                onSyncHardware={handleSyncHardware}
                onCreateTimer={handleCreateTimer}
                onUpdateTimer={handleUpdateTimer}
                onCancelTimer={handleCancelTimer}
              />
            )}

            {activeTab === 'timers' && (
              <TimersView
                timers={snapshot.timers}
                busy={busy}
                onCreateTimer={handleCreateTimer}
                onUpdateTimer={handleUpdateTimer}
                onCancelTimer={handleCancelTimer}
              />
            )}

            {activeTab === 'siri' && (
              <SiriIntentsView onCommandExecuted={loadAll} />
            )}

            {activeTab === 'hardware' && (
              <HardwareAndIosView
                device={snapshot.device}
                cloudNote={snapshot.cloudNote}
                onConfigSaved={loadAll}
              />
            )}
          </>
        )}
      </main>

      <AuthPairingModal
        open={pairingOpen}
        onClose={() => setPairingOpen(false)}
        authStatus={authStatus}
        onAuthUpdated={loadAll}
      />
    </div>
  );
}
