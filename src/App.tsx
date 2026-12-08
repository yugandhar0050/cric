import { useMemo, useState } from 'react';
import { BetSlipPanel } from './components/BetSlipPanel';
import { CashierView } from './components/CashierView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FeaturedMatchHero } from './components/FeaturedMatchHero';
import { MatchMarketsBoard } from './components/MatchMarketsBoard';
import { MyBetsView } from './components/MyBetsView';
import { NavTab, TopNav } from './components/TopNav';
import { ExchangeProvider, useExchange } from './context/ExchangeContext';

function ExchangeWorkspace() {
  const [activeTab, setActiveTab] = useState<NavTab>('live');
  const { matches, authError } = useExchange();

  const featuredMatch = useMemo(() => {
    return matches.find((m) => m.status === 'live') || matches[0];
  }, [matches]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <TopNav activeTab={activeTab} onSelectTab={setActiveTab} />

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {authError && (
          <div className="rounded-lg bg-rose-950/70 border border-rose-800/60 px-4 py-2.5 text-xs text-rose-200">
            {authError}
          </div>
        )}

        {(activeTab === 'live' || activeTab === 'upcoming') && (
          <>
            {activeTab === 'live' && <FeaturedMatchHero match={featuredMatch} />}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-8">
                <MatchMarketsBoard mode={activeTab} />
              </div>
              <div className="lg:col-span-4 lg:sticky lg:top-20">
                <BetSlipPanel
                  onOpenCashier={() => setActiveTab('cashier')}
                  onOpenBets={() => setActiveTab('bets')}
                />
              </div>
            </div>
          </>
        )}

        {activeTab === 'bets' && (
          <MyBetsView onBrowseMarkets={() => setActiveTab('live')} />
        )}

        {activeTab === 'cashier' && <CashierView />}
      </main>

      <footer className="border-t border-slate-800/80 py-5 px-4 sm:px-6 text-xs text-slate-500">
        <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>CreaseLine Exchange · Cricket Odds &amp; Wallet Platform</span>
          <span>18+ Responsible Play · Verified Firebase &amp; Payment Rails</span>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ExchangeProvider>
        <ExchangeWorkspace />
      </ExchangeProvider>
    </ErrorBoundary>
  );
}
