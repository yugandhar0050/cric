import { useState } from 'react';
import { useExchange } from '../context/ExchangeContext';
import type { CricketMatch } from '../types/cricket';
import { formatLiquidity } from '../utils/format';

interface FeaturedMatchHeroProps {
  match: CricketMatch | undefined;
}

export function FeaturedMatchHero({ match }: FeaturedMatchHeroProps) {
  const { setSlip, slip } = useExchange();
  const [imgError, setImgError] = useState(false);

  if (!match) return null;

  const primaryMarket = match.markets[0];

  return (
    <section className="relative overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
      <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
        {/* Left: Stadium Visual + Live Scoreboard */}
        <div className="lg:col-span-7 relative min-h-[260px] flex flex-col justify-between p-6">
          {!imgError ? (
            <img
              src="/src/assets/images/cricket_stadium_night_1796733012887.jpg"
              alt="Floodlit international cricket stadium pitch"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="absolute inset-0 w-full h-full object-cover opacity-35"
            />
          ) : (
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-br from-emerald-950/70 via-slate-900 to-slate-950"
            />
          )}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-slate-950/95 via-slate-950/85 to-slate-950/65"
          />

          <div className="relative z-10 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
              <span className="font-semibold text-emerald-400">
                {match.status === 'live' ? 'In-Play' : 'Featured'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{match.series}</span>
              <span aria-hidden="true">·</span>
              <span>{match.format}</span>
              <span aria-hidden="true">·</span>
              <span className="truncate max-w-[260px]">{match.venue}</span>
            </div>

            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-50">
              {match.homeTeam.name} vs {match.awayTeam.name}
            </h1>
            <p className="text-sm text-slate-300">{match.statusText}</p>
          </div>

          <div className="relative z-10 mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-800/80">
            <div className="flex items-baseline justify-between gap-4">
              <div>
                <div className="text-xs text-slate-400">{match.homeTeam.name}</div>
                <div className="font-mono text-2xl font-semibold text-slate-50 tabular-nums mt-0.5">
                  {match.homeTeam.score}
                </div>
              </div>
              <div className="text-right font-mono text-xs text-slate-400 tabular-nums">
                <div>{match.homeTeam.overs} ov</div>
                <div>RR {match.homeTeam.runRate}</div>
              </div>
            </div>

            <div className="flex items-baseline justify-between gap-4">
              <div>
                <div className="text-xs text-slate-400">{match.awayTeam.name}</div>
                <div className="font-mono text-2xl font-semibold text-slate-50 tabular-nums mt-0.5">
                  {match.awayTeam.score}
                </div>
              </div>
              <div className="text-right font-mono text-xs text-slate-400 tabular-nums">
                <div>{match.awayTeam.overs} ov</div>
                <div>RR {match.awayTeam.runRate}</div>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Ball-by-Ball Telemetry & Quick Market */}
        <div className="lg:col-span-5 bg-slate-900/95 border-t lg:border-t-0 lg:border-l border-slate-800 p-6 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            {match.recentBalls.length > 0 && (
              <div className="flex items-center justify-between gap-4">
                <span className="text-xs font-medium text-slate-400">Recent Balls</span>
                <div className="flex items-center gap-1.5">
                  {match.recentBalls.map((ball, idx) => (
                    <span
                      key={`${ball}-${idx}`}
                      className={`w-7 h-7 rounded-md font-mono text-xs font-semibold flex items-center justify-center tabular-nums border ${
                        ball === 'W'
                          ? 'bg-rose-950/80 border-rose-700/60 text-rose-300'
                          : ball === '6' || ball === '4'
                            ? 'bg-emerald-950/80 border-emerald-700/60 text-emerald-300'
                            : 'bg-slate-800/80 border-slate-700/70 text-slate-200'
                      }`}
                    >
                      {ball}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {match.currentBatters.length > 0 && (
              <div className="space-y-1.5 text-xs border-t border-slate-800/80 pt-3">
                {match.currentBatters.map((b) => (
                  <div key={b.name} className="flex items-center justify-between text-slate-300">
                    <span className="font-medium text-slate-200">
                      {b.name}
                      {b.onStrike ? ' *' : ''}
                    </span>
                    <span className="font-mono tabular-nums text-slate-400">
                      <strong className="text-slate-100">{b.runs}</strong> ({b.balls}) · {b.fours}×4 · {b.sixes}×6
                    </span>
                  </div>
                ))}
                {match.currentBowler && (
                  <div className="flex items-center justify-between text-slate-400 pt-1">
                    <span>{match.currentBowler.name}</span>
                    <span className="font-mono tabular-nums">
                      {match.currentBowler.wickets}-{match.currentBowler.runs} ({match.currentBowler.overs} ov · Econ {match.currentBowler.economy})
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {primaryMarket && (
            <div className="space-y-2.5 border-t border-slate-800/80 pt-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span className="font-medium text-slate-200">{primaryMarket.label}</span>
                <span>Back / Lay</span>
              </div>
              <div className="space-y-2">
                {primaryMarket.selections.map((sel) => {
                  const backActive =
                    slip?.matchId === match.id &&
                    slip?.selectionId === sel.id &&
                    slip?.side === 'back';
                  const layActive =
                    slip?.matchId === match.id &&
                    slip?.selectionId === sel.id &&
                    slip?.side === 'lay';
                  return (
                    <div
                      key={sel.id}
                      className="flex items-center justify-between gap-3"
                    >
                      <span className="text-sm font-medium text-slate-200 truncate">
                        {sel.name}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setSlip({
                              matchId: match.id,
                              matchTitle: `${match.homeTeam.shortName} vs ${match.awayTeam.shortName}`,
                              marketType: primaryMarket.type,
                              marketLabel: primaryMarket.label,
                              selectionId: sel.id,
                              selectionName: sel.name,
                              side: 'back',
                              odds: sel.backOdds,
                            })
                          }
                          className={`min-w-[76px] px-3 py-1.5 rounded-lg border text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                            backActive
                              ? 'bg-emerald-600 border-emerald-400 text-white'
                              : 'bg-emerald-950/60 hover:bg-emerald-900/70 border-emerald-800/50 text-emerald-200'
                          }`}
                        >
                          <div className="font-mono text-sm font-semibold tabular-nums leading-tight">
                            {sel.backOdds.toFixed(2)}
                          </div>
                          <div className="font-mono text-[10px] opacity-75 tabular-nums">
                            {formatLiquidity(sel.backLiquidity)}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSlip({
                              matchId: match.id,
                              matchTitle: `${match.homeTeam.shortName} vs ${match.awayTeam.shortName}`,
                              marketType: primaryMarket.type,
                              marketLabel: primaryMarket.label,
                              selectionId: sel.id,
                              selectionName: sel.name,
                              side: 'lay',
                              odds: sel.layOdds,
                            })
                          }
                          className={`min-w-[76px] px-3 py-1.5 rounded-lg border text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 ${
                            layActive
                              ? 'bg-rose-600 border-rose-400 text-white'
                              : 'bg-rose-950/50 hover:bg-rose-900/60 border-rose-800/50 text-rose-200'
                          }`}
                        >
                          <div className="font-mono text-sm font-semibold tabular-nums leading-tight">
                            {sel.layOdds.toFixed(2)}
                          </div>
                          <div className="font-mono text-[10px] opacity-75 tabular-nums">
                            {formatLiquidity(sel.layLiquidity)}
                          </div>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
