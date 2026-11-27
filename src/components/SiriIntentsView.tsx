import { useState } from 'react';
import { Mic, Play, CheckCircle2, AlertCircle } from 'lucide-react';
import { apiClient } from '../types/api';

interface SiriIntentsViewProps {
  onCommandExecuted: () => Promise<void>;
}

const SAMPLE_SIRI_PHRASES = [
  'Hey Siri, turn on AC.',
  'Hey Siri, turn off AC.',
  'Hey Siri, set AC temperature to 23 degrees.',
  'Hey Siri, turn on AC for 55 minutes.',
  'Hey Siri, turn on AC for 5 hours.',
  'Hey Siri, turn on AC for 6 hours.',
  'Hey Siri, turn on AC for 1 hour 30 minutes.',
  'Hey Siri, cancel AC timer.',
];

interface SiriResponseState {
  spokenResponse?: string;
  parsed?: Record<string, unknown>;
  error?: string;
}

export function SiriIntentsView({ onCommandExecuted }: SiriIntentsViewProps) {
  const [commandInput, setCommandInput] = useState(
    'Hey Siri, turn on AC for 5 hours.',
  );
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SiriResponseState | null>(null);

  async function runSiriPhrase(phrase: string) {
    setCommandInput(phrase);
    setBusy(true);
    setResult(null);
    try {
      const res = await apiClient.request<{
        spokenResponse: string;
        parsed: Record<string, unknown>;
      }>('/api/siri/command', {
        method: 'POST',
        body: JSON.stringify({ command: phrase }),
      });
      setResult({
        spokenResponse: res.spokenResponse,
        parsed: res.parsed,
      });
      await onCommandExecuted();
    } catch (err) {
      setResult({
        error: err instanceof Error ? err.message : 'Siri command failed.',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <section className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h1 className="font-display text-lg font-bold text-slate-900">
              Siri &amp; Apple App Intents Endpoint Tester
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              Executes the exact <code className="font-mono">/api/siri/command</code> route invoked by <code className="font-mono">GreeACIntents.swift</code>, updating live AC state and persistent OFF timers.
            </p>
          </div>
          <Mic className="h-5 w-5 text-sky-600 shrink-0" aria-hidden="true" />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runSiriPhrase(commandInput);
          }}
          className="mt-5 space-y-3"
        >
          <label
            htmlFor="siri-phrase-input"
            className="block text-xs font-semibold text-slate-700"
          >
            Natural-Language Voice Command (supports any minutes or hours)
          </label>
          <div className="flex gap-2">
            <input
              id="siri-phrase-input"
              type="text"
              value={commandInput}
              onChange={(e) => setCommandInput(e.target.value)}
              placeholder='e.g. "Hey Siri, turn on AC for 55 minutes"'
              className="flex-1 rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-1 focus:ring-sky-600"
            />
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50 whitespace-nowrap"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              <span>Run Intent</span>
            </button>
          </div>
        </form>

        <div className="mt-5">
          <span className="block text-xs font-medium text-slate-500 mb-2">
            Verified Voice Phrases (click to run live)
          </span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {SAMPLE_SIRI_PHRASES.map((phrase) => (
              <button
                key={phrase}
                type="button"
                disabled={busy}
                onClick={() => void runSiriPhrase(phrase)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs font-medium text-slate-800 hover:border-sky-600 hover:bg-sky-50 hover:text-sky-900 disabled:opacity-50"
              >
                &ldquo;{phrase}&rdquo;
              </button>
            ))}
          </div>
        </div>

        {result && (
          <div
            data-testid="siri-command-result"
            className={`mt-5 rounded-lg border p-4 ${
              result.error
                ? 'border-rose-200 bg-rose-50'
                : 'border-emerald-200 bg-emerald-50'
            }`}
          >
            {result.error ? (
              <div className="flex items-start gap-2.5 text-sm text-rose-900">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{result.error}</span>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-start gap-2 text-sm font-semibold text-emerald-950">
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-700" />
                  <span>Siri Dialog: &ldquo;{result.spokenResponse}&rdquo;</span>
                </div>
                {result.parsed && (
                  <pre className="overflow-x-auto rounded border border-emerald-200 bg-white/80 p-2.5 font-mono text-xs text-slate-800">
                    {JSON.stringify(result.parsed, null, 2)}
                  </pre>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      <section className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <h2 className="font-display text-base font-bold text-slate-900">
          Native iOS App Intents Mapping
        </h2>
        <p className="text-xs text-slate-600 leading-relaxed">
          In <code className="font-mono">ios/GreeSmartAC/Intents/GreeACIntents.swift</code>,
          Apple&apos;s <code className="font-mono">AppIntents</code> framework registers native Siri Shortcuts with <code className="font-mono">openAppWhenRun = false</code> so commands execute silently from Lock Screen, CarPlay, HomePod, or Apple Watch.
        </p>

        <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {[
            {
              intent: 'TurnOnACIntent',
              siri: 'Turn on AC in GREE Smart AC',
              behavior: 'Sends Power ON to GS-18XZNA3V/I',
            },
            {
              intent: 'TurnOffACIntent',
              siri: 'Turn off AC in GREE Smart AC',
              behavior: 'Turns OFF AC and cancels pending OFF timers',
            },
            {
              intent: 'SetACTemperatureIntent',
              siri: 'Set AC temperature to 23°C',
              behavior: 'Validates 16–30°C and updates SetTem',
            },
            {
              intent: 'TurnOnACForDurationIntent',
              siri: 'Turn on AC for [N] [minutes/hours]',
              behavior: 'Turns ON AC + creates persistent server shutdown timer',
            },
            {
              intent: 'CancelACTimerIntent',
              siri: 'Cancel AC timer in GREE Smart AC',
              behavior: 'Cancels active scheduled shutdown',
            },
          ].map((row) => (
            <div key={row.intent} className="p-3">
              <div className="font-mono text-xs font-semibold text-sky-800">
                {row.intent}
              </div>
              <div className="mt-0.5 text-xs font-medium text-slate-900">
                &ldquo;{row.siri}&rdquo;
              </div>
              <div className="mt-0.5 text-xs text-slate-500">{row.behavior}</div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
