import { useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, Clock, XCircle } from 'lucide-react';
import {
  ScheduledTimer,
  formatCountdownHMS,
  formatDurationHuman,
} from '../shared/acLogic';

interface TimersViewProps {
  timers: ScheduledTimer[];
  busy: boolean;
  onCreateTimer: (
    durationSeconds: number,
    turnOnAc: boolean,
    label?: string,
  ) => Promise<void>;
  onUpdateTimer: (timerId: string, durationSeconds: number) => Promise<void>;
  onCancelTimer: (timerId: string) => Promise<void>;
}

export function TimersView({
  timers,
  busy,
  onCreateTimer,
  onUpdateTimer,
  onCancelTimer,
}: TimersViewProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [hours, setHours] = useState('5');
  const [minutes, setMinutes] = useState('0');
  const [label, setLabel] = useState('');
  const [turnOnAc, setTurnOnAc] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'history'>('all');

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const activeTimer = timers.find((t) => t.status === 'active') ?? null;

  const filteredTimers = timers.filter((t) => {
    if (statusFilter === 'active') return t.status === 'active';
    if (statusFilter === 'history') return t.status !== 'active';
    return true;
  });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const h = Math.max(0, Number.parseInt(hours || '0', 10) || 0);
    const m = Math.max(0, Number.parseInt(minutes || '0', 10) || 0);
    const durationSeconds = h * 3600 + m * 60;
    if (durationSeconds < 60) return;

    if (editingId) {
      await onUpdateTimer(editingId, durationSeconds);
      setEditingId(null);
    } else {
      await onCreateTimer(durationSeconds, turnOnAc, label.trim() || undefined);
      setLabel('');
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Create / Edit Timer Form */}
        <section className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6">
          <h1 className="font-display text-lg font-bold text-slate-900">
            {editingId ? 'Edit Scheduled Shutdown' : 'Schedule Persistent OFF Timer'}
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Timers run on the controller backend so the AC shuts off on time even if your iPhone reboots or Siri closes.
          </p>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="timer-hours"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Hours
                </label>
                <input
                  id="timer-hours"
                  type="number"
                  min={0}
                  max={24}
                  value={hours}
                  onChange={(e) => setHours(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-sky-600 focus:outline-none focus:ring-1 focus:ring-sky-600"
                />
              </div>
              <div>
                <label
                  htmlFor="timer-minutes"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Minutes
                </label>
                <input
                  id="timer-minutes"
                  type="number"
                  min={0}
                  max={59}
                  value={minutes}
                  onChange={(e) => setMinutes(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-sky-600 focus:outline-none focus:ring-1 focus:ring-sky-600"
                />
              </div>
            </div>

            {!editingId && (
              <>
                <div>
                  <label
                    htmlFor="timer-label"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Schedule Label (optional)
                  </label>
                  <input
                    id="timer-label"
                    type="text"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="e.g. Overnight Sleep Cool"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-1 focus:ring-sky-600"
                  />
                </div>

                <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={turnOnAc}
                    onChange={(e) => setTurnOnAc(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-600"
                  />
                  <span>Turn ON AC immediately when timer starts</span>
                </label>
              </>
            )}

            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
              Estimated shutdown time:{' '}
              <strong className="font-mono font-semibold text-slate-900 tabular-nums">
                {new Date(
                  nowMs +
                    ((Number.parseInt(hours || '0', 10) || 0) * 3600 +
                      (Number.parseInt(minutes || '0', 10) || 0) * 60) *
                      1000,
                ).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </strong>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={busy}
                className="flex-1 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {editingId ? 'Save Timer Changes' : 'Create Shutdown Timer'}
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel Edit
                </button>
              )}
            </div>
          </form>
        </section>

        {/* Active Timer & Full Schedule Table */}
        <section className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Timers &amp; Shutdown History
              </h2>
              <p className="text-xs text-slate-500">
                Manual OFF automatically cancels any pending active shutdown timer
              </p>
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'active', label: 'Active' },
                  { id: 'history', label: 'Completed' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    statusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {activeTimer && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-amber-200 bg-amber-50/70 p-4">
              <div>
                <div className="text-xs font-semibold text-amber-900">
                  {activeTimer.label}
                </div>
                <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                  {formatCountdownHMS(
                    Math.max(
                      0,
                      new Date(activeTimer.scheduledOffAt).getTime() - nowMs,
                    ),
                  )}
                </div>
                <div className="text-xs text-slate-600 tabular-nums">
                  Scheduled OFF:{' '}
                  {new Date(activeTimer.scheduledOffAt).toLocaleString()}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(activeTimer.id);
                    setHours(String(Math.floor(activeTimer.durationSeconds / 3600)));
                    setMinutes(
                      String(Math.floor((activeTimer.durationSeconds % 3600) / 60)),
                    );
                  }}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  Edit
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onCancelTimer(activeTimer.id)}
                  className="rounded-md border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {filteredTimers.length === 0 ? (
            <div className="mt-6 rounded-lg border border-dashed border-slate-200 py-10 text-center">
              <CalendarClock
                className="mx-auto h-8 w-8 text-slate-300"
                aria-hidden="true"
              />
              <p className="mt-2 text-sm font-medium text-slate-700">
                No timers match this filter
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Create a schedule on the left or run a Siri duration command.
              </p>
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-xs font-medium text-slate-500">
                    <th className="py-2.5 pr-3">Schedule</th>
                    <th className="py-2.5 px-3">Duration</th>
                    <th className="py-2.5 px-3">Target OFF</th>
                    <th className="py-2.5 pl-3">State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTimers.map((t) => (
                    <tr key={t.id}>
                      <td className="py-3 pr-3">
                        <div className="text-xs font-semibold text-slate-900">
                          {t.label}
                        </div>
                        <div className="text-xs text-slate-500 capitalize">
                          via {t.createdBy}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {formatDurationHuman(t.durationSeconds)}
                      </td>
                      <td className="py-3 px-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {new Date(t.scheduledOffAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="py-3 pl-3 text-xs whitespace-nowrap">
                        {t.status === 'active' && (
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            Active
                          </span>
                        )}
                        {t.status === 'executed' && (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                            <CheckCircle2
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            Executed
                          </span>
                        )}
                        {t.status === 'cancelled' && (
                          <span className="inline-flex items-center gap-1 font-medium text-slate-500">
                            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            Cancelled
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
