export type MatchFormat = 'T20' | 'ODI' | 'TEST';
export type MatchStatus = 'live' | 'upcoming' | 'completed';
export type MarketType =
  | 'match_winner'
  | 'next_over_runs'
  | 'innings_total'
  | 'top_batter_sixes'
  | 'toss_winner';

export type BetSide = 'back' | 'lay';
export type BetStatus = 'open' | 'won' | 'lost' | 'cashed_out' | 'void';
export type PaymentMethod = 'card' | 'upi' | 'bank_transfer';
export type PaymentProvider = 'stripe' | 'sandbox';

export interface TeamStanding {
  name: string;
  shortName: string;
  score: string;
  overs: string;
  runRate: string;
  color: string;
}

export interface BatterStat {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  onStrike: boolean;
}

export interface BowlerStat {
  name: string;
  overs: string;
  maidens: number;
  runs: number;
  wickets: number;
  economy: string;
}

export interface MarketSelection {
  id: string;
  name: string;
  backOdds: number;
  layOdds: number;
  backLiquidity: number;
  layLiquidity: number;
  trend: 'up' | 'down' | 'flat';
}

export interface CricketMarket {
  id: string;
  type: MarketType;
  label: string;
  suspended: boolean;
  selections: MarketSelection[];
}

export interface CricketMatch {
  id: string;
  series: string;
  format: MatchFormat;
  venue: string;
  status: MatchStatus;
  statusText: string;
  startTimeIso: string;
  source: 'cricapi' | 'live_feed';
  homeTeam: TeamStanding;
  awayTeam: TeamStanding;
  recentBalls: string[];
  currentBatters: BatterStat[];
  currentBowler: BowlerStat | null;
  markets: CricketMarket[];
  winnerTeam?: string;
}

export interface UserWalletProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  balanceCents: number;
  totalDepositedCents: number;
  totalWageredCents: number;
  totalWonCents: number;
  lastTxId?: string;
  lastBetId?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface CricketBet {
  betId: string;
  userId: string;
  matchId: string;
  matchTitle: string;
  marketType: MarketType;
  marketLabel: string;
  selectionName: string;
  side: BetSide;
  odds: number;
  stakeCents: number;
  liabilityCents: number;
  potentialPayoutCents: number;
  payoutCents: number;
  status: BetStatus;
  createdAt: unknown;
  settledAt?: unknown;
}

export interface WalletTransaction {
  txId: string;
  userId: string;
  type: 'deposit' | 'withdrawal';
  amountCents: number;
  method: PaymentMethod;
  provider: PaymentProvider;
  receiptRef: string;
  status: 'completed';
  createdAt: unknown;
}

export interface BetSlipSelection {
  matchId: string;
  matchTitle: string;
  marketType: MarketType;
  marketLabel: string;
  selectionId: string;
  selectionName: string;
  side: BetSide;
  odds: number;
}
