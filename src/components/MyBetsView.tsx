import { useMemo, useState } from 'react';
import { CheckCircle2, Clock, XCircle } from 'lucide-react';
import { useExchange } from '../context/ExchangeContext';
import { settleAtomicBet } from '../lib/firebase';
import type { BetStatus, CricketBet } from '../types/cricket';
import { formatCurrencyCents, formatFirestoreDate } from '../utils/format';

interface MyBetsViewProps {
  onBrowseMarkets: () => void;
}

export function MyBetsView({ onBrowseMarkets }: MyBetsViewProps) {
  const { user, wallet, bets, login, getIdToken } = useExchange();
  const [filter, setFilter] = useState<'all' | BetStatus>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const filteredBets = useMemo(() => {
    if (filter === 'all') return bets;
    return bets.filter((b) => b.status === filter);
  }, [bets, filter]);

  async function handleBetAction(bet: CricketBet, action: 'cashout' | 'settle') {
    if (!user) return;
    setBusyId(bet.betId);
    setActionMsg(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Authentication required');
      const res = await fetch('/api/bets/evaluate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          matchId: bet.matchId,
          marketType: bet.marketType,
          selectionName: bet.selectionName,
          side: bet.side,
          odds: bet.odds,
          stakeCents: bet.stakeCents,
          liabilityCents: bet.liabilityCents,
          potentialPayoutCents: bet.potentialPayoutCents,
          action,
        }),
      });
      const data = (await res.json()) as {
        outcome?: 'won' | 'lost' | 'cashed_out';
        payoutCents?: number;
        reason?: string;
        error?: string;
      };
      if (!res.ok || !data.outcome) {
        throw new Error(data.error || 'Failed to evaluate bet');
      }
      await settleAtomicBet({
        uid: user.uid,
        betId: bet.betId,
        outcome: data.outcome,
        payoutCents: data.payoutCents ?? 0,
      });
      setActionMsg(data.reason || 'Bet settled.');
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Unable to settle bet.');
    } finally {
      setBusyId(null);
    }
  }

  if (!user) {
    return (
      <section className="rounded-xl bg-slate-900 border border-slate-800 p-10 text-center space-y-4">
        <h2 className="font-display text-xl font-semibold text-slate-100">
          Sign in to track your cricket bets
        </h2>
        <p className="text-sm text-slate-400 max-w-md mx-auto">
          View open exchange positions, execute mark-to-market cash-outs, and audit your settled bet history.
        </p>
        <button
          type="button"
          onClick={() => void login()}
          className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-sm font-semibold text-white transition-colors"
        >
          Sign In with Google
        </button>
      </section>
    );
  }

  const filterTabs: { id: 'all' | BetStatus; label: string }[] = [
    { id: 'all', label: 'All Bets' },
    { id: 'open', label: 'Open' },
    { id: 'won', label: 'Won' },
    { id: 'cashed_out', label: 'Cashed Out' },
    { id: 'lost', label: 'Lost' },
  ];

  return (
    <div className="space-y-6">
      {/* 4-column summary strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Available Balance', value: formatCurrencyCents(wallet?.balanceCents ?? 0) },
          { label: 'Total Deposited', value: formatCurrencyCents(wallet?.totalDepositedCents ?? 0) },
          { label: 'Total Wagered', value: formatCurrencyCents(wallet?.totalWageredCents ?? 0) },
          { label: 'Total Won', value: formatCurrencyCents(wallet?.totalWonCents ?? 0) },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl bg-slate-900 border border-slate-800 p-4 space-y-1"
          >
            <div className="text-xs text-slate-400">{kpi.label}</div>
            <div className="font-mono text-xl font-semibold text-slate-50 tabular-nums">
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {/* Filter Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg overflow-x-auto">
          {filterTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                filter === tab.id
                  ? 'bg-slate-800 text-slate-50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {actionMsg && <div className="text-xs text-emerald-300">{actionMsg}</div>}
      </div>

      {/* Bets Table */}
      {filteredBets.length === 0 ? (
        <div className="rounded-xl bg-slate-900 border border-slate-800 p-8 text-center space-y-3">
          <p className="text-sm font-medium text-slate-200">No bets found for this filter.</p>
          <p className="text-xs text-slate-400">
            Select a Back or Lay price in Live Markets to place your first cricket wager.
          </p>
          <button
            type="button"
            onClick={onBrowseMarkets}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
          >
            Browse Live Markets
          </button>
        </div>
      ) : (
        <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[760px]">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] font-medium text-slate-400">
                <th className="py-3 px-4">Match &amp; Selection</th>
                <th className="py-3 px-4">Side</th>
                <th className="py-3 px-4 text-right">Odds</th>
                <th className="py-3 px-4 text-right">Liability</th>
                <th className="py-3 px-4 text-right">Potential / Payout</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {filteredBets.map((bet) => (
                <tr key={bet.betId} className="hover:bg-slate-800/30 transition-colors">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-100">{bet.selectionName}</div>
                    <div className="text-[11px] text-slate-400">
                      {bet.matchTitle} · {bet.marketLabel} · {formatFirestoreDate(bet.createdAt)}
                    </div>
                  </td>
                  <td className="py-3 px-4 font-medium text-slate-300">
                    {bet.side === 'back' ? 'Back' : 'Lay'}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-100">
                    {bet.odds.toFixed(2)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-200">
                    {formatCurrencyCents(bet.liabilityCents)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-100">
                    {bet.status === 'open'
                      ? formatCurrencyCents(bet.potentialPayoutCents)
                      : formatCurrencyCents(bet.payoutCents)}
                  </td>
                  <td className="py-3 px-4">
                    {bet.status === 'open' && (
                      <span className="inline-flex items-center gap-1.5 text-amber-300 font-medium">
                        <Clock className="w-3.5 h-3.5" /> Open
                      </span>
                    )}
                    {(bet.status === 'won' || bet.status === 'cashed_out') && (
                      <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {bet.status === 'won' ? 'Won' : 'Cashed Out'}
                      </span>
                    )}
                    {bet.status === 'lost' && (
                      <span className="inline-flex items-center gap-1.5 text-rose-400 font-medium">
                        <XCircle className="w-3.5 h-3.5" /> Lost
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right">
                    {bet.status === 'open' ? (
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyId === bet.betId}
                          onClick={() => void handleBetAction(bet, 'cashout')}
                          className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium transition-colors"
                        >
                          Cash Out
                        </button>
                        <button
                          type="button"
                          disabled={busyId === bet.betId}
                          onClick={() => void handleBetAction(bet, 'settle')}
                          className="px-2.5 py-1 rounded bg-emerald-950/80 hover:bg-emerald-900 border border-emerald-800/50 text-emerald-200 font-medium transition-colors"
                        >
                          Settle
                        </button>
                      </div>
                    ) : (
                      <span className="text-slate-500">Settled</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
