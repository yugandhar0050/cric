import { useMemo, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { useExchange } from '../context/ExchangeContext';
import { placeAtomicBet, settleAtomicBet } from '../lib/firebase';
import type { CricketBet } from '../types/cricket';
import { formatCurrencyCents } from '../utils/format';

interface BetSlipPanelProps {
  onOpenCashier: () => void;
  onOpenBets: () => void;
}

export function BetSlipPanel({ onOpenCashier, onOpenBets }: BetSlipPanelProps) {
  const { user, wallet, matches, bets, slip, setSlip, login, getIdToken } = useExchange();
  const [stakeDollars, setStakeDollars] = useState('25');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyBetId, setBusyBetId] = useState<string | null>(null);

  // Sync live odds from WebSocket feed for the active slip selection
  const syncedOdds = useMemo(() => {
    if (!slip) return 0;
    const match = matches.find((m) => m.id === slip.matchId);
    const mkt = match?.markets.find((mk) => mk.type === slip.marketType);
    const sel = mkt?.selections.find((s) => s.id === slip.selectionId);
    if (!sel) return slip.odds;
    return slip.side === 'back' ? sel.backOdds : sel.layOdds;
  }, [matches, slip]);

  const stakeCents = Math.max(0, Math.round((Number.parseFloat(stakeDollars) || 0) * 100));
  const liabilityCents = useMemo(() => {
    if (!slip || stakeCents <= 0) return 0;
    return slip.side === 'back'
      ? stakeCents
      : Math.max(100, Math.round(stakeCents * (syncedOdds - 1)));
  }, [slip, stakeCents, syncedOdds]);

  const potentialReturnCents = useMemo(() => {
    if (!slip || stakeCents <= 0) return 0;
    return slip.side === 'back'
      ? Math.round(stakeCents * syncedOdds)
      : liabilityCents + stakeCents;
  }, [slip, stakeCents, syncedOdds, liabilityCents]);

  const potentialProfitCents = Math.max(0, potentialReturnCents - liabilityCents);
  const availableCents = wallet?.balanceCents ?? 0;
  const openBets = useMemo(() => bets.filter((b) => b.status === 'open').slice(0, 4), [bets]);

  async function handlePlaceBet() {
    if (!slip || !user) return;
    setFeedback(null);
    if (stakeCents < 100) {
      setFeedback({ type: 'err', text: 'Minimum stake is $1.00.' });
      return;
    }
    if (availableCents < liabilityCents) {
      setFeedback({ type: 'err', text: 'Insufficient wallet balance for this liability.' });
      return;
    }

    setSubmitting(true);
    try {
      await placeAtomicBet({
        uid: user.uid,
        matchId: slip.matchId,
        matchTitle: slip.matchTitle,
        marketType: slip.marketType,
        marketLabel: slip.marketLabel,
        selectionName: slip.selectionName,
        side: slip.side,
        odds: syncedOdds,
        stakeCents,
      });
      setFeedback({
        type: 'ok',
        text: `Placed ${slip.side.toUpperCase()} on ${slip.selectionName} at ${syncedOdds.toFixed(2)}.`,
      });
      setSlip(null);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to place bet.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleQuickAction(bet: CricketBet, action: 'cashout' | 'settle') {
    if (!user) return;
    setBusyBetId(bet.betId);
    setFeedback(null);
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
      const json = (await res.json()) as {
        outcome?: 'won' | 'lost' | 'cashed_out';
        payoutCents?: number;
        reason?: string;
        error?: string;
      };
      if (!res.ok || !json.outcome) {
        throw new Error(json.error || 'Evaluation failed');
      }

      await settleAtomicBet({
        uid: user.uid,
        betId: bet.betId,
        outcome: json.outcome,
        payoutCents: json.payoutCents ?? 0,
      });
      setFeedback({
        type: 'ok',
        text: json.reason || `Bet updated to ${json.outcome}`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to process bet action',
      });
    } finally {
      setBusyBetId(null);
    }
  }

  return (
    <aside className="space-y-4">
      <div className="rounded-xl bg-slate-900 border border-slate-800 p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
          <h2 className="font-display text-base font-semibold text-slate-100">Bet Slip</h2>
          {user && (
            <span className="font-mono text-xs text-slate-300 tabular-nums">
              Bal {formatCurrencyCents(availableCents)}
            </span>
          )}
        </div>

        {feedback && (
          <div
            className={`rounded-lg px-3 py-2 text-xs border flex items-start gap-2 ${
              feedback.type === 'ok'
                ? 'bg-emerald-950/60 border-emerald-800/60 text-emerald-200'
                : 'bg-rose-950/60 border-rose-800/60 text-rose-200'
            }`}
          >
            {feedback.type === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />}
            <span>{feedback.text}</span>
          </div>
        )}

        {!slip ? (
          <div className="py-6 text-center space-y-2">
            <p className="text-sm font-medium text-slate-200">No selection active</p>
            <p className="text-xs text-slate-400">
              Select any Back or Lay price on a live or upcoming cricket market to build a ticket.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-800/80">
              <div className="min-w-0 space-y-0.5">
                <div className="text-[11px] font-medium text-slate-400">
                  {slip.side === 'back' ? 'Back (For)' : 'Lay (Against)'} · {slip.marketLabel}
                </div>
                <div className="text-sm font-semibold text-slate-100 truncate">
                  {slip.selectionName}
                </div>
                <div className="text-xs text-slate-400 truncate">{slip.matchTitle}</div>
              </div>
              <button
                type="button"
                onClick={() => setSlip(null)}
                aria-label="Clear selection"
                className="p-1 text-slate-400 hover:text-slate-200 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Live Odds</label>
                <div className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 font-mono text-sm font-semibold text-slate-100 tabular-nums">
                  {syncedOdds.toFixed(2)}
                </div>
              </div>
              <div>
                <label htmlFor="bet-stake-input" className="block text-[11px] text-slate-400 mb-1">
                  Stake (USD)
                </label>
                <input
                  id="bet-stake-input"
                  type="number"
                  min="1"
                  max="100000"
                  step="1"
                  value={stakeDollars}
                  onChange={(e) => setStakeDollars(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 font-mono text-sm font-semibold text-slate-100 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {['10', '25', '50', '100'].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setStakeDollars(amt)}
                  className="flex-1 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-xs font-mono text-slate-200 tabular-nums transition-colors"
                >
                  ${amt}
                </button>
              ))}
              {user && (
                <button
                  type="button"
                  onClick={() => setStakeDollars(String(Math.floor(availableCents / 100)))}
                  className="flex-1 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors"
                >
                  Max
                </button>
              )}
            </div>

            <div className="space-y-1.5 pt-2 border-t border-slate-800/80 text-xs">
              <div className="flex items-center justify-between text-slate-400">
                <span>Wallet Liability</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {formatCurrencyCents(liabilityCents)}
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-400">
                <span>Potential Profit</span>
                <span className="font-mono text-emerald-400 tabular-nums">
                  +{formatCurrencyCents(potentialProfitCents)}
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-200 font-medium">
                <span>Total Return</span>
                <span className="font-mono tabular-nums">
                  {formatCurrencyCents(potentialReturnCents)}
                </span>
              </div>
            </div>

            {!user ? (
              <button
                type="button"
                onClick={() => void login()}
                className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-sm font-semibold text-white transition-colors"
              >
                Sign In to Place Bet
              </button>
            ) : availableCents < liabilityCents ? (
              <button
                type="button"
                onClick={onOpenCashier}
                className="w-full py-2.5 px-4 rounded-lg bg-amber-600 hover:bg-amber-500 text-sm font-semibold text-white transition-colors"
              >
                Deposit Funds in Cashier
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting || stakeCents < 100}
                onClick={() => void handlePlaceBet()}
                className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-sm font-semibold text-white transition-colors"
              >
                {submitting
                  ? 'Confirming Bet...'
                  : `Place ${slip.side === 'back' ? 'Back' : 'Lay'} Bet`}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Active Open Positions */}
      {user && (
        <div className="rounded-xl bg-slate-900 border border-slate-800 p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-2.5">
            <h3 className="font-display text-sm font-semibold text-slate-100">
              Active Positions
            </h3>
            <button
              type="button"
              onClick={onOpenBets}
              className="text-xs font-medium text-emerald-400 hover:text-emerald-300"
            >
              View All
            </button>
          </div>

          {openBets.length === 0 ? (
            <p className="text-xs text-slate-400 py-2">
              No open positions right now.
            </p>
          ) : (
            <div className="space-y-3">
              {openBets.map((bet) => (
                <div
                  key={bet.betId}
                  className="pb-3 border-b border-slate-800/70 last:border-b-0 last:pb-0 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-100 truncate">
                        {bet.selectionName}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {bet.side.toUpperCase()} at {bet.odds.toFixed(2)} · {bet.matchTitle}
                      </div>
                    </div>
                    <span className="font-mono text-xs text-slate-200 tabular-nums shrink-0">
                      {formatCurrencyCents(bet.liabilityCents)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyBetId === bet.betId}
                      onClick={() => void handleQuickAction(bet, 'cashout')}
                      className="flex-1 py-1.5 px-2.5 rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs font-medium text-slate-100 transition-colors"
                    >
                      Cash Out
                    </button>
                    <button
                      type="button"
                      disabled={busyBetId === bet.betId}
                      onClick={() => void handleQuickAction(bet, 'settle')}
                      className="flex-1 py-1.5 px-2.5 rounded-md bg-emerald-950/70 hover:bg-emerald-900/70 border border-emerald-800/50 disabled:opacity-50 text-xs font-medium text-emerald-200 transition-colors"
                    >
                      Settle Result
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
