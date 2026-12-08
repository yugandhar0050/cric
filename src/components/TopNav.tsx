import { useExchange } from '../context/ExchangeContext';
import { formatCurrencyCents } from '../utils/format';

export type NavTab = 'live' | 'upcoming' | 'bets' | 'cashier';

interface TopNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
}

export function TopNav({ activeTab, onSelectTab }: TopNavProps) {
  const { user, wallet, authBusy, login } = useExchange();

  const navItems: { id: NavTab; label: string }[] = [
    { id: 'live', label: 'Live Markets' },
    { id: 'upcoming', label: 'Upcoming' },
    { id: 'bets', label: 'My Bets' },
    { id: 'cashier', label: 'Cashier' },
  ];

  return (
    <header className="sticky top-0 z-30 bg-slate-950/95 backdrop-blur-sm border-b border-slate-800/80">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        <button
          type="button"
          onClick={() => onSelectTab('live')}
          className="font-display text-xl font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded"
        >
          CreaseLine
        </button>

        <nav className="hidden md:flex items-center gap-6">
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`py-2 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                  isActive
                    ? 'text-slate-50 border-emerald-500'
                    : 'text-slate-400 border-transparent hover:text-slate-200 hover:border-slate-700'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center shrink-0">
          {user ? (
            <button
              type="button"
              onClick={() => onSelectTab('cashier')}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap shrink-0 tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              Wallet · {formatCurrencyCents(wallet?.balanceCents ?? 0)}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void login()}
              disabled={authBusy}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              {authBusy ? 'Signing In...' : 'Sign In'}
            </button>
          )}
        </div>
      </div>

      {/* Compact single-row mobile navigation */}
      <nav className="flex md:hidden items-center justify-between px-4 border-t border-slate-800/70 overflow-x-auto">
        {navItems.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`py-2.5 px-2 text-xs font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                isActive
                  ? 'text-slate-50 border-emerald-500'
                  : 'text-slate-400 border-transparent hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
