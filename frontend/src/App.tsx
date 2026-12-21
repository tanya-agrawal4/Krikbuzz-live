import { useEffect, useState } from 'react';
import { fetchHealth } from './lib/api';

type HealthState =
  | { status: 'loading' }
  | { status: 'ok'; payload: { status: 'ok' } }
  | { status: 'error'; message: string };

export function App() {
  const [health, setHealth] = useState<HealthState>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();

    fetchHealth(controller.signal)
      .then((payload) => {
        setHealth({ status: 'ok', payload });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        const message =
          error instanceof Error ? error.message : 'Unable to reach backend health endpoint';
        setHealth({ status: 'error', message });
      });

    return () => {
      controller.abort();
    };
  }, []);

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-6 py-16">
      <header className="mb-8">
        <p className="text-sm font-medium tracking-wide text-emerald-400 uppercase">
          India AI Open Full Stack Challenge
        </p>
        <h1 className="mt-2 text-4xl font-bold tracking-tight text-white">Krikbuzz Live</h1>
        <p className="mt-2 text-base text-slate-400">
          Real-time AI-powered cricket match centre — foundation setup.
        </p>
      </header>

      <section
        aria-live="polite"
        className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 shadow-sm"
      >
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-sm font-semibold text-slate-200">Backend API Health</h2>
          <span className="font-mono text-xs text-slate-400">GET /api/health</span>
        </div>

        <div className="mt-4">
          {health.status === 'loading' && (
            <p className="text-sm text-slate-300">Checking backend connectivity…</p>
          )}
          {health.status === 'ok' && (
            <div className="flex items-center gap-3">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-400" />
              <p className="text-sm font-medium text-emerald-300">
                Connected — response:{' '}
                <code className="font-mono">{JSON.stringify(health.payload)}</code>
              </p>
            </div>
          )}
          {health.status === 'error' && (
            <div className="flex items-center gap-3">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-rose-400" />
              <p className="text-sm text-rose-300">Backend unreachable: {health.message}</p>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

export default App;
