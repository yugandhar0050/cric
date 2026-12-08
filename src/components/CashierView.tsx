import { useState } from 'react';
import { CheckCircle2, Lock, LogOut, ShieldCheck } from 'lucide-react';
import { useExchange } from '../context/ExchangeContext';
import { recordDepositTransaction, recordWithdrawalTransaction } from '../lib/firebase';
import type { PaymentMethod, PaymentProvider } from '../types/cricket';
import { formatCurrencyCents, formatFirestoreDate } from '../utils/format';

export function CashierView() {
  const {
    user,
    wallet,
    transactions,
    capabilities,
    login,
    logout,
    getIdToken,
  } = useExchange();

  const [mode, setMode] = useState<'deposit' | 'withdraw'>('deposit');
  const [method, setMethod] = useState<PaymentMethod>('card');
  const [amountDollars, setAmountDollars] = useState('100');
  const [cardNumber, setCardNumber] = useState('4242 4242 4242 4242');
  const [cardExpiry, setCardExpiry] = useState('12/28');
  const [cardCvc, setCardCvc] = useState('424');
  const [upiId, setUpiId] = useState('bettor@oksbi');
  const [bankRef, setBankRef] = useState('NEFT-8841209');
  const [withdrawDest, setWithdrawDest] = useState('Bank ·••• 4821');
  const [processing, setProcessing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [ballImgError, setBallImgError] = useState(false);

  if (!user) {
    return (
      <section className="rounded-xl bg-slate-900 border border-slate-800 p-10 text-center space-y-4">
        <h2 className="font-display text-xl font-semibold text-slate-100">
          Authenticate to Access Cashier
        </h2>
        <p className="text-sm text-slate-400 max-w-md mx-auto">
          Sign in with your Google account to manage wallet funds, process verified deposits, and audit your transaction ledger.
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

  const amountCents = Math.max(0, Math.round((Number.parseFloat(amountDollars) || 0) * 100));

  async function handleDeposit() {
    if (!user) return;
    setStatusMsg(null);
    if (amountCents < 100 || amountCents > 5000000) {
      setStatusMsg({ type: 'err', text: 'Deposit must be between $1.00 and $50,000.00.' });
      return;
    }

    setProcessing(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Authentication token unavailable');

      // Step 1: Create authenticated server payment intent
      const intentRes = await fetch('/api/payments/create-intent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ amountCents, method }),
      });
      const intentJson = (await intentRes.json()) as {
        intentId?: string;
        provider?: PaymentProvider;
        error?: string;
      };
      if (!intentRes.ok || !intentJson.intentId) {
        throw new Error(intentJson.error || 'Failed to initialize payment intent');
      }

      // Step 2: Confirm payment & receive server-signed receipt
      const confirmRes = await fetch('/api/payments/confirm', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          intentId: intentJson.intentId,
          cardNumber: method === 'card' ? cardNumber : undefined,
          upiId: method === 'upi' ? upiId : undefined,
          bankRef: method === 'bank_transfer' ? bankRef : undefined,
        }),
      });
      const confirmJson = (await confirmRes.json()) as {
        verified?: boolean;
        amountCents?: number;
        method?: PaymentMethod;
        provider?: PaymentProvider;
        receiptRef?: string;
        error?: string;
      };
      if (!confirmRes.ok || !confirmJson.verified || !confirmJson.receiptRef) {
        throw new Error(confirmJson.error || 'Payment verification failed');
      }

      // Step 3: Commit atomic Firestore wallet credit + immutable transaction record
      await recordDepositTransaction({
        uid: user.uid,
        amountCents: confirmJson.amountCents ?? amountCents,
        method: confirmJson.method ?? method,
        provider: confirmJson.provider ?? 'sandbox',
        receiptRef: confirmJson.receiptRef,
      });

      setStatusMsg({
        type: 'ok',
        text: `Deposited ${formatCurrencyCents(amountCents)} · Receipt ${confirmJson.receiptRef}`,
      });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Deposit failed.',
      });
    } finally {
      setProcessing(false);
    }
  }

  async function handleWithdraw() {
    if (!user) return;
    setStatusMsg(null);
    const bal = wallet?.balanceCents ?? 0;
    if (amountCents < 100 || amountCents > bal) {
      setStatusMsg({
        type: 'err',
        text: 'Withdrawal amount exceeds available wallet balance or is below $1.00.',
      });
      return;
    }

    setProcessing(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Authentication token unavailable');

      const res = await fetch('/api/payments/withdraw', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          amountCents,
          method,
          destination: withdrawDest,
        }),
      });
      const json = (await res.json()) as {
        verified?: boolean;
        provider?: PaymentProvider;
        receiptRef?: string;
        error?: string;
      };
      if (!res.ok || !json.verified || !json.receiptRef) {
        throw new Error(json.error || 'Withdrawal authorization failed');
      }

      await recordWithdrawalTransaction({
        uid: user.uid,
        amountCents,
        method,
        provider: json.provider ?? 'sandbox',
        receiptRef: json.receiptRef,
      });

      setStatusMsg({
        type: 'ok',
        text: `Withdrew ${formatCurrencyCents(amountCents)} · Receipt ${json.receiptRef}`,
      });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Withdrawal failed.',
      });
    } finally {
      setProcessing(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Account & Balance Summary */}
      <div className="rounded-xl bg-slate-900 border border-slate-800 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          {!ballImgError ? (
            <img
              src="/src/assets/images/cricket_leather_ball_1796733011988.jpg"
              alt="Stitched leather cricket ball"
              referrerPolicy="no-referrer"
              onError={() => setBallImgError(true)}
              className="w-12 h-12 rounded-lg object-cover border border-slate-700 shrink-0"
            />
          ) : (
            <div className="w-12 h-12 rounded-lg bg-rose-950 border border-rose-800 shrink-0" />
          )}
          <div>
            <div className="text-sm font-semibold text-slate-100">
              {wallet?.displayName || user.displayName || 'Account'}
            </div>
            <div className="text-xs text-slate-400">
              {wallet?.email || user.email} · Verified Account
            </div>
          </div>
        </div>

        <div className="flex items-center gap-6">
          <div className="text-right">
            <div className="text-xs text-slate-400">Available Wallet</div>
            <div className="font-mono text-2xl font-bold text-slate-50 tabular-nums">
              {formatCurrencyCents(wallet?.balanceCents ?? 0)}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {/* Cashier Form & Security Info */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 rounded-xl bg-slate-900 border border-slate-800 p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-4">
            <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setMode('deposit');
                  setStatusMsg(null);
                }}
                className={`px-4 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  mode === 'deposit'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Deposit Funds
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('withdraw');
                  setStatusMsg(null);
                }}
                className={`px-4 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  mode === 'withdraw'
                    ? 'bg-slate-800 text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Withdraw
              </button>
            </div>

            <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
              <Lock className="w-3.5 h-3.5 text-emerald-400" />
              {capabilities?.stripeConfigured ? 'Stripe Live' : 'Sandbox Rail'}
            </span>
          </div>

          {statusMsg && (
            <div
              className={`rounded-lg px-3.5 py-2.5 text-xs border flex items-start gap-2 ${
                statusMsg.type === 'ok'
                  ? 'bg-emerald-950/60 border-emerald-800/60 text-emerald-200'
                  : 'bg-rose-950/60 border-rose-800/60 text-rose-200'
              }`}
            >
              {statusMsg.type === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />}
              <span>{statusMsg.text}</span>
            </div>
          )}

          {/* Amount Selector */}
          <div className="space-y-2">
            <label htmlFor="cashier-amount" className="block text-xs font-medium text-slate-300">
              Amount (USD)
            </label>
            <input
              id="cashier-amount"
              type="number"
              min="1"
              max="50000"
              step="1"
              value={amountDollars}
              onChange={(e) => setAmountDollars(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-800 font-mono text-base font-semibold text-slate-100 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <div className="flex items-center gap-2">
              {['25', '50', '100', '250', '500'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAmountDollars(preset)}
                  className="flex-1 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-xs font-mono text-slate-200 tabular-nums transition-colors"
                >
                  ${preset}
                </button>
              ))}
            </div>
          </div>

          {/* Payment Rail */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-slate-300">Payment Method</span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'card', label: 'Card' },
                  { id: 'upi', label: 'UPI' },
                  { id: 'bank_transfer', label: 'Bank Transfer' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMethod(opt.id)}
                  className={`py-2 px-3 rounded-lg border text-xs font-medium transition-colors ${
                    method === opt.id
                      ? 'bg-slate-800 border-emerald-500 text-slate-50'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {mode === 'deposit' ? (
            <div className="space-y-3 pt-1">
              {method === 'card' && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Card Number (Luhn-verified test/card)
                    </label>
                    <input
                      type="text"
                      value={cardNumber}
                      onChange={(e) => setCardNumber(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 font-mono text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Expiry</label>
                      <input
                        type="text"
                        value={cardExpiry}
                        onChange={(e) => setCardExpiry(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 font-mono text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">CVC</label>
                      <input
                        type="password"
                        maxLength={4}
                        value={cardCvc}
                        onChange={(e) => setCardCvc(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 font-mono text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </div>
                </div>
              )}

              {method === 'upi' && (
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">UPI VPA Handle</label>
                  <input
                    type="text"
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="name@bank"
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 font-mono text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              )}

              {method === 'bank_transfer' && (
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Transfer Reference ID
                  </label>
                  <input
                    type="text"
                    value={bankRef}
                    onChange={(e) => setBankRef(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 font-mono text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              )}

              <button
                type="button"
                disabled={processing}
                onClick={() => void handleDeposit()}
                className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-sm font-semibold text-white transition-colors"
              >
                {processing
                  ? 'Verifying Payment...'
                  : `Confirm Deposit · ${formatCurrencyCents(amountCents)}`}
              </button>
            </div>
          ) : (
            <div className="space-y-3 pt-1">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Payout Destination
                </label>
                <input
                  type="text"
                  value={withdrawDest}
                  onChange={(e) => setWithdrawDest(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <button
                type="button"
                disabled={processing}
                onClick={() => void handleWithdraw()}
                className="w-full py-2.5 px-4 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-sm font-semibold text-slate-100 transition-colors"
              >
                {processing
                  ? 'Authorizing Payout...'
                  : `Request Withdrawal · ${formatCurrencyCents(amountCents)}`}
              </button>
            </div>
          )}
        </div>

        {/* Payment Verification Details */}
        <div className="lg:col-span-5 rounded-xl bg-slate-900 border border-slate-800 p-6 space-y-4">
          <div className="flex items-center gap-2.5 text-slate-100">
            <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
            <h3 className="font-display text-base font-semibold">Payment &amp; Ledger Safeguards</h3>
          </div>
          <ul className="space-y-3 text-xs text-slate-300 leading-relaxed">
            <li className="pb-3 border-b border-slate-800/70">
              Every deposit and withdrawal request verifies your signed-in Firebase ID token on the server before issuing an HMAC-signed receipt.
            </li>
            <li className="pb-3 border-b border-slate-800/70">
              Card numbers are validated for Luhn format on the server and are never persisted in Firestore or logs.
            </li>
            <li>
              {capabilities?.stripeConfigured
                ? 'Live Stripe PaymentIntents are enabled on the server.'
                : 'Running in verified Sandbox Payment Mode. Add STRIPE_SECRET_KEY in AI Studio Secrets to enable live Stripe charges.'}
            </li>
          </ul>
        </div>
      </div>

      {/* Immutable Transaction Ledger */}
      <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-x-auto">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-slate-100">
            Transaction History
          </h3>
          <span className="text-xs text-slate-400">{transactions.length} entries</span>
        </div>

        {transactions.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            No deposits or withdrawals recorded yet.
          </div>
        ) : (
          <table className="w-full text-left border-collapse min-w-[640px]">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] font-medium text-slate-400">
                <th className="py-2.5 px-4">Type</th>
                <th className="py-2.5 px-4">Method &amp; Rail</th>
                <th className="py-2.5 px-4">Receipt Reference</th>
                <th className="py-2.5 px-4">Date</th>
                <th className="py-2.5 px-4 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {transactions.map((tx) => (
                <tr key={tx.txId} className="hover:bg-slate-800/30">
                  <td className="py-2.5 px-4 font-medium text-slate-200 capitalize">
                    {tx.type}
                  </td>
                  <td className="py-2.5 px-4 text-slate-300">
                    {tx.method.replace('_', ' ')} · {tx.provider}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-slate-400">
                    {tx.receiptRef}
                  </td>
                  <td className="py-2.5 px-4 text-slate-400">
                    {formatFirestoreDate(tx.createdAt)}
                  </td>
                  <td
                    className={`py-2.5 px-4 text-right font-mono font-semibold tabular-nums ${
                      tx.type === 'deposit' ? 'text-emerald-400' : 'text-slate-200'
                    }`}
                  >
                    {tx.type === 'deposit' ? '+' : '-'}
                    {formatCurrencyCents(tx.amountCents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
