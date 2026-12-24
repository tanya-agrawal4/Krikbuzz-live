import type { MatchSocketStatus } from '../hooks/useMatchSocket';
import type { AppView, PublicUser } from '../types/cricket';
import { ConnectionIndicator } from './ConnectionIndicator';

interface HeaderProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  socketStatus: MatchSocketStatus;
  reconnectAttempt: number;
  user: PublicUser | null;
  onLogout: () => void;
}

const PRIMARY_NAV: Array<{ id: AppView; label: string }> = [
  { id: 'live', label: 'Live' },
  { id: 'scorecard', label: 'Scorecard' },
  { id: 'feed', label: 'Ball-by-Ball' },
  { id: 'predictions', label: 'Predictions' },
  { id: 'chat', label: 'Chat' },
  { id: 'ask', label: 'Ask AI' },
];

export function Header({
  activeView,
  onNavigate,
  socketStatus,
  reconnectAttempt,
  user,
  onLogout,
}: HeaderProps) {
  const navItems =
    user?.role === 'admin'
      ? [...PRIMARY_NAV, { id: 'admin' as AppView, label: 'Admin' }]
      : PRIMARY_NAV;

  return (
    <header className="border-b border-[#24324d] bg-[#0b1220]/95">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:h-16">
        <div className="flex min-w-0 items-center gap-6">
          <button
            type="button"
            onClick={() => onNavigate('live')}
            className="flex shrink-0 items-center gap-2.5 text-left"
            aria-label="Krikbuzz Live home"
          >
            <span
              className="flex h-8 w-8 items-center justify-center rounded-md border border-emerald-500/40 bg-emerald-500/15 text-sm font-bold text-emerald-400"
              aria-hidden="true"
            >
              K
            </span>
            <span className="text-sm font-semibold tracking-tight text-slate-100 sm:text-base">
              Krikbuzz <span className="text-emerald-400">Live</span>
            </span>
          </button>

          <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
            {navItems.map((item) => {
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-[#162238] text-emerald-300'
                      : 'text-slate-300 hover:bg-[#111b2e] hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <div className="hidden sm:block">
            <ConnectionIndicator status={socketStatus} reconnectAttempt={reconnectAttempt} />
          </div>

          {user ? (
            <div className="flex items-center gap-2">
              <div className="hidden text-right lg:block">
                <p className="max-w-[140px] truncate text-xs font-medium text-slate-100">
                  {user.name}
                </p>
                <p className="text-[11px] uppercase tracking-wider text-slate-400">{user.role}</p>
              </div>
              <button
                type="button"
                onClick={onLogout}
                className="min-h-[36px] rounded-md border border-[#2f4060] bg-[#111b2e] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-[#3d537c] hover:text-white"
              >
                Sign out
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('signin')}
                className="min-h-[36px] rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:text-white sm:px-3 sm:text-sm"
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => onNavigate('signup')}
                className="min-h-[36px] rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 sm:text-sm"
              >
                Sign up
              </button>
            </div>
          )}
        </div>
      </div>

      <nav
        aria-label="Mobile navigation"
        className="flex items-center gap-1 overflow-x-auto border-t border-[#1b2740] px-2 py-1 md:hidden"
      >
        {navItems.map((item) => {
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`min-h-[40px] shrink-0 rounded-md px-3.5 text-xs font-medium whitespace-nowrap transition-colors ${
                isActive
                  ? 'bg-[#162238] text-emerald-300'
                  : 'text-slate-300 hover:bg-[#111b2e] hover:text-slate-100'
              }`}
            >
              {item.label}
            </button>
          );
        })}
        <div className="ml-auto shrink-0 pl-2 sm:hidden">
          <ConnectionIndicator status={socketStatus} compact />
        </div>
      </nav>
    </header>
  );
}
