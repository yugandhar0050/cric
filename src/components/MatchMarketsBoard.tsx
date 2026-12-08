import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Search } from 'lucide-react';
import { useExchange } from '../context/ExchangeContext';
import type { CricketMatch, MatchFormat } from '../types/cricket';
import { formatLiquidity } from '../utils/format';

interface MatchMarketsBoardProps {
  mode: 'live' | 'upcoming';
}

export function MatchMarketsBoard({ mode }: MatchMarketsBoardProps) {
  const { matches, matchesLoading, dataSource, slip, setSlip } = useExchange();
  const [formatFilter, setFormatFilter] = useState<'ALL' | MatchFormat>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedMatchIds, setExpandedMatchIds] = useState<Record<string, boolean>>({});

  const filteredMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return matches.filter((m) => {
      if (mode === 'live' && m.status === 'upcoming') return false;
      if (mode === 'upcoming' && m.status !== 'upcoming') return false;
      if (formatFilter !== 'ALL' && m.format !== formatFilter) return false;
      if (!q) return true;
      return (
        m.homeTeam.name.toLowerCase().includes(q) ||
        m.awayTeam.name.toLowerCase().includes(q) ||
        m.series.toLowerCase().includes(q) ||
        m.venue.toLowerCase().includes(q)
      );
    });
  }, [matches, mode, formatFilter, searchQuery]);

  const toggleExpand = (id: string) => {
    setExpandedMatchIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const formatOptions: ('ALL' | MatchFormat)[] = ['ALL', 'T20', 'ODI', 'TEST'];

  return (
    <div className="space-y-4">
      {/* Toolbar: Title, Search & Format Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-100">
            {mode === 'live' ? 'In-Play & Active Fixtures' : 'Upcoming Fixtures'}
          </h2>
          <p className="text-xs text-slate-400">
            {dataSource === 'cricapi'
              ? 'Synced with CricketData live match feed'
              : 'Real-time exchange feed · Configure CRICKET_API_KEY in Secrets for CricAPI'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search team or series"
              aria-label="Search cricket matches"
              className="pl-9 pr-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 w-48 sm:w-56"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg">
            {formatOptions.map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => setFormatFilter(fmt)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  formatFilter === fmt
                    ? 'bg-slate-800 text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {fmt === 'ALL' ? 'All Formats' : fmt}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Loading Skeletons */}
      {matchesLoading && (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-36 rounded-xl bg-slate-900 border border-slate-800 animate-pulse p-5"
            />
          ))}
        </div>
      )}

      {/* Empty State */}
      {!matchesLoading && filteredMatches.length === 0 && (
        <div className="rounded-xl bg-slate-900 border border-slate-800 p-8 text-center space-y-3">
          <p className="text-sm font-medium text-slate-200">
            No {mode === 'live' ? 'active' : 'upcoming'} matches match your filter.
          </p>
          <p className="text-xs text-slate-400">
            Clear your search or switch formats to view available cricket markets.
          </p>
          <button
            type="button"
            onClick={() => {
              setFormatFilter('ALL');
              setSearchQuery('');
            }}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 transition-colors"
          >
            Reset Filters
          </button>
        </div>
      )}

      {/* Match Cards */}
      {!matchesLoading && (
        <div className="space-y-3">
          {filteredMatches.map((match: CricketMatch) => {
            const primaryMarket = match.markets[0];
            const extraMarkets = match.markets.slice(1);
            const isExpanded = Boolean(expandedMatchIds[match.id]);

            return (
              <article
                key={match.id}
                className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden"
              >
                {/* Unboxed 1-line metadata header */}
                <div className="px-5 py-3 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={
                        match.status === 'live'
                          ? 'font-semibold text-emerald-400'
                          : 'font-medium text-slate-300'
                      }
                    >
                      {match.status === 'live' ? 'Live' : 'Upcoming'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-200 font-medium">{match.series}</span>
                    <span aria-hidden="true">·</span>
                    <span>{match.format}</span>
                    <span aria-hidden="true">·</span>
                    <span>{match.venue}</span>
                  </div>
                  <span className="text-slate-300">{match.statusText}</span>
                </div>

                {/* Match Score & Primary Market Row */}
                <div className="p-5 grid grid-cols-1 xl:grid-cols-12 gap-5 items-center">
                  <div className="xl:col-span-5 space-y-3">
                    {[match.homeTeam, match.awayTeam].map((team) => (
                      <div
                        key={team.name}
                        className="flex items-center justify-between gap-4"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-7 h-7 rounded-md flex items-center justify-center font-mono text-[11px] font-semibold text-white shrink-0"
                            style={{ backgroundColor: team.color }}
                          >
                            {team.shortName}
                          </span>
                          <span className="text-sm font-semibold text-slate-100 truncate">
                            {team.name}
                          </span>
                        </div>
                        <div className="text-right font-mono tabular-nums shrink-0">
                          <span className="text-sm font-semibold text-slate-50">
                            {team.score}
                          </span>
                          {team.overs !== '0.0' && (
                            <span className="text-xs text-slate-400 ml-2">
                              ({team.overs} ov)
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Primary Match Winner Odds */}
                  <div className="xl:col-span-7 space-y-2 border-t xl:border-t-0 xl:border-l border-slate-800/80 pt-4 xl:pt-0 xl:pl-5">
                    {primaryMarket && (
                      <>
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span className="font-medium text-slate-300">
                            {primaryMarket.label}
                          </span>
                          <div className="flex items-center gap-2 pr-1">
                            <span className="w-[74px] text-center">Back</span>
                            <span className="w-[74px] text-center">Lay</span>
                          </div>
                        </div>

                        <div className="space-y-2">
                          {primaryMarket.selections.map((sel) => {
                            const backSelected =
                              slip?.matchId === match.id &&
                              slip?.selectionId === sel.id &&
                              slip?.side === 'back';
                            const laySelected =
                              slip?.matchId === match.id &&
                              slip?.selectionId === sel.id &&
                              slip?.side === 'lay';
                            return (
                              <div
                                key={sel.id}
                                className="flex items-center justify-between gap-3"
                              >
                                <span className="text-xs sm:text-sm font-medium text-slate-200 truncate">
                                  {sel.name}
                                </span>
                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    disabled={primaryMarket.suspended}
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
                                    className={`w-[74px] py-1.5 rounded-lg border text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                                      backSelected
                                        ? 'bg-emerald-600 border-emerald-400 text-white'
                                        : 'bg-emerald-950/60 hover:bg-emerald-900/70 border-emerald-800/50 text-emerald-200'
                                    }`}
                                  >
                                    <div className="font-mono text-xs font-semibold tabular-nums">
                                      {sel.backOdds.toFixed(2)}
                                    </div>
                                    <div className="font-mono text-[10px] opacity-75 tabular-nums">
                                      {formatLiquidity(sel.backLiquidity)}
                                    </div>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={primaryMarket.suspended}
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
                                    className={`w-[74px] py-1.5 rounded-lg border text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 ${
                                      laySelected
                                        ? 'bg-rose-600 border-rose-400 text-white'
                                        : 'bg-rose-950/50 hover:bg-rose-900/60 border-rose-800/50 text-rose-200'
                                    }`}
                                  >
                                    <div className="font-mono text-xs font-semibold tabular-nums">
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
                      </>
                    )}

                    {extraMarkets.length > 0 && (
                      <div className="pt-2">
                        <button
                          type="button"
                          onClick={() => toggleExpand(match.id)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 hover:text-emerald-300 transition-colors"
                        >
                          {isExpanded ? (
                            <>
                              Hide Additional Markets <ChevronUp className="w-3.5 h-3.5" />
                            </>
                          ) : (
                            <>
                              View {extraMarkets.length} Additional{' '}
                              {extraMarkets.length === 1 ? 'Market' : 'Markets'}{' '}
                              <ChevronDown className="w-3.5 h-3.5" />
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Expanded Secondary Markets */}
                {isExpanded && extraMarkets.length > 0 && (
                  <div className="border-t border-slate-800/80 bg-slate-950/40 px-5 py-4 space-y-4">
                    {extraMarkets.map((mkt) => (
                      <div key={mkt.id} className="space-y-2">
                        <div className="text-xs font-medium text-slate-300">
                          {mkt.label}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {mkt.selections.map((sel) => {
                            const backSelected =
                              slip?.matchId === match.id &&
                              slip?.selectionId === sel.id &&
                              slip?.side === 'back';
                            const laySelected =
                              slip?.matchId === match.id &&
                              slip?.selectionId === sel.id &&
                              slip?.side === 'lay';
                            return (
                              <div
                                key={sel.id}
                                className="flex items-center justify-between gap-2 py-2 border-b border-slate-800/60"
                              >
                                <span className="text-xs text-slate-200 truncate">
                                  {sel.name}
                                </span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setSlip({
                                        matchId: match.id,
                                        matchTitle: `${match.homeTeam.shortName} vs ${match.awayTeam.shortName}`,
                                        marketType: mkt.type,
                                        marketLabel: mkt.label,
                                        selectionId: sel.id,
                                        selectionName: sel.name,
                                        side: 'back',
                                        odds: sel.backOdds,
                                      })
                                    }
                                    className={`w-16 py-1 rounded border text-center font-mono text-xs font-semibold tabular-nums transition-colors ${
                                      backSelected
                                        ? 'bg-emerald-600 border-emerald-400 text-white'
                                        : 'bg-emerald-950/60 hover:bg-emerald-900/70 border-emerald-800/50 text-emerald-200'
                                    }`}
                                  >
                                    {sel.backOdds.toFixed(2)}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setSlip({
                                        matchId: match.id,
                                        matchTitle: `${match.homeTeam.shortName} vs ${match.awayTeam.shortName}`,
                                        marketType: mkt.type,
                                        marketLabel: mkt.label,
                                        selectionId: sel.id,
                                        selectionName: sel.name,
                                        side: 'lay',
                                        odds: sel.layOdds,
                                      })
                                    }
                                    className={`w-16 py-1 rounded border text-center font-mono text-xs font-semibold tabular-nums transition-colors ${
                                      laySelected
                                        ? 'bg-rose-600 border-rose-400 text-white'
                                        : 'bg-rose-950/50 hover:bg-rose-900/60 border-rose-800/50 text-rose-200'
                                    }`}
                                  >
                                    {sel.layOdds.toFixed(2)}
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
