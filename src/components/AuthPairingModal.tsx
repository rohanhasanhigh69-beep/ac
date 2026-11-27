import { useState } from 'react';
import { Copy, Check, KeyRound, Trash2, X } from 'lucide-react';
import { apiClient, type AuthStatusResponse } from '../types/api';

interface AuthPairingModalProps {
  open: boolean;
  onClose: () => void;
  authStatus: AuthStatusResponse | null;
  onAuthUpdated: () => Promise<void>;
}

export function AuthPairingModal({
  open,
  onClose,
  authStatus,
  onAuthUpdated,
}: AuthPairingModalProps) {
  const [passcode, setPasscode] = useState('');
  const [tokenLabel, setTokenLabel] = useState('iPhone 16 Pro — Siri & App');
  const [newToken, setNewToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const isUnclaimed = authStatus?.mode === 'unclaimed_preview';
  const needsLogin = Boolean(authStatus?.protected) && !authStatus?.authorized;

  async function handleClaimOrLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const endpoint = isUnclaimed ? '/api/auth/claim' : '/api/auth/login';
      const res = await apiClient.request<{ sessionToken: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ passcode }),
      });
      apiClient.setBearerToken(res.sessionToken);
      setPasscode('');
      await onAuthUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateToken(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const created = await apiClient.request<{ rawToken: string }>(
        '/api/auth/tokens',
        {
          method: 'POST',
          body: JSON.stringify({ label: tokenLabel }),
        },
      );
      setNewToken(created.rawToken);
      await onAuthUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create token.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke(id: string) {
    setError(null);
    setBusy(true);
    try {
      await apiClient.request(`/api/auth/tokens/${id}`, { method: 'DELETE' });
      await onAuthUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not revoke token.');
    } finally {
      setBusy(false);
    }
  }

  async function copyToken() {
    if (!newToken) return;
    await navigator.clipboard.writeText(newToken);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pairing-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h2
              id="pairing-modal-title"
              className="font-display text-lg font-semibold text-slate-900"
            >
              Remote Access &amp; iOS Keychain Pairing
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Protect remote AC control and issue Bearer tokens for your iOS app &amp; Siri Shortcuts.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close pairing dialog"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-5">
          {(isUnclaimed || needsLogin) && (
            <form onSubmit={handleClaimOrLogin} className="space-y-3">
              <label
                htmlFor="passcode-input"
                className="block text-sm font-medium text-slate-800"
              >
                {isUnclaimed
                  ? 'Claim Admin Passcode (minimum 6 characters)'
                  : 'Enter Admin Passcode or BACKEND_API_SECRET'}
              </label>
              <div className="flex gap-2">
                <input
                  id="passcode-input"
                  type="password"
                  required
                  minLength={isUnclaimed ? 6 : 1}
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder={
                    isUnclaimed
                      ? 'Choose a strong passcode to lock remote writes'
                      : 'Enter passcode to unlock'
                  }
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-1 focus:ring-sky-600"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                >
                  {isUnclaimed ? 'Set Passcode' : 'Unlock'}
                </button>
              </div>
              {isUnclaimed && (
                <p className="text-xs text-slate-500">
                  Tip: You can also set <code className="font-mono">BACKEND_API_SECRET</code> in server environment variables to override this passcode.
                </p>
              )}
            </form>
          )}

          {(!needsLogin || !authStatus?.protected) && (
            <div className="space-y-4">
              <form onSubmit={handleCreateToken} className="space-y-2.5">
                <label
                  htmlFor="ios-token-label"
                  className="block text-sm font-medium text-slate-800"
                >
                  Generate iOS App &amp; Siri Bearer Token
                </label>
                <div className="flex gap-2">
                  <input
                    id="ios-token-label"
                    type="text"
                    value={tokenLabel}
                    onChange={(e) => setTokenLabel(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-1 focus:ring-sky-600"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50 whitespace-nowrap"
                  >
                    <KeyRound className="h-4 w-4" aria-hidden="true" />
                    <span>Issue Token</span>
                  </button>
                </div>
              </form>

              {newToken && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3.5">
                  <p className="text-xs font-semibold text-emerald-900">
                    Copy this token into the iOS app&apos;s Settings screen (shown once):
                  </p>
                  <div className="mt-2 flex items-center justify-between gap-2 rounded border border-emerald-200 bg-white px-3 py-2">
                    <code className="truncate font-mono text-xs text-slate-900">
                      {newToken}
                    </code>
                    <button
                      type="button"
                      onClick={copyToken}
                      className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
                    >
                      {copied ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{copied ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>
              )}

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Active iOS Tokens ({authStatus?.tokens.length ?? 0})
                </h3>
                {authStatus && authStatus.tokens.length > 0 ? (
                  <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {authStatus.tokens.map((t) => (
                      <li
                        key={t.id}
                        className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-slate-900">
                            {t.label}
                          </p>
                          <p className="font-mono text-xs text-slate-500">
                            {t.prefix}… · Created{' '}
                            {new Date(t.createdAt).toLocaleDateString()}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRevoke(t.id)}
                          aria-label={`Revoke ${t.label}`}
                          className="rounded-md p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-xs text-slate-500">
                    No iOS tokens issued yet. Issue one to connect your iPhone over mobile data.
                  </p>
                )}
              </div>
            </div>
          )}

          {error && (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
