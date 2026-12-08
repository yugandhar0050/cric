import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { DecodedIdToken, getAuth } from 'firebase-admin/auth';
import Stripe from 'stripe';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  BetSide,
  CricketMarket,
  CricketMatch,
  MarketType,
  PaymentMethod,
  PaymentProvider,
} from './src/types/cricket.ts';

const PORT = 3000;
const ROOT_DIR = process.cwd();

// Load Firebase projectId safely from provisioned config
const firebaseConfigPath = path.resolve(ROOT_DIR, 'firebase-applet-config.json');
let firebaseProjectId = process.env.FIREBASE_PROJECT_ID || '';
if (fs.existsSync(firebaseConfigPath)) {
  try {
    const parsed = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8')) as {
      projectId?: string;
    };
    if (parsed.projectId && parsed.projectId !== 'remixed-project-id') {
      firebaseProjectId = parsed.projectId;
    }
  } catch {
    // Fallback to env var if config parse fails
  }
}

const adminApp = getApps().length
  ? getApp()
  : initializeApp(firebaseProjectId ? { projectId: firebaseProjectId } : undefined);
const adminAuth = getAuth(adminApp);

const STRIPE_SECRET_KEY = (process.env.STRIPE_SECRET_KEY || '').trim();
const STRIPE_WEBHOOK_SECRET = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
const CRICKET_API_KEY = (process.env.CRICKET_API_KEY || '').trim();
const PAYMENT_SIGNING_SECRET =
  process.env.PAYMENT_SIGNING_SECRET || crypto.randomBytes(32).toString('hex');

const stripeClient = STRIPE_SECRET_KEY
  ? new Stripe(STRIPE_SECRET_KEY)
  : null;

interface AuthenticatedRequest extends Request {
  user?: DecodedIdToken;
}

async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Invalid authorization token' });
    return;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email_verified) {
      res.status(403).json({ error: 'Verified email required for wallet operations' });
      return;
    }
    req.user = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'Token verification failed' });
  }
}

// --- Server-Authoritative Sandbox Payment Intents ---
interface SandboxIntent {
  intentId: string;
  uid: string;
  amountCents: number;
  method: PaymentMethod;
  status: 'pending' | 'succeeded';
  createdAt: number;
}
const sandboxIntents = new Map<string, SandboxIntent>();

function signReceipt(prefix: string, uid: string, amountCents: number): string {
  const nonce = crypto.randomBytes(8).toString('hex');
  const sig = crypto
    .createHmac('sha256', PAYMENT_SIGNING_SECRET)
    .update(`${prefix}:${uid}:${amountCents}:${nonce}`)
    .digest('hex')
    .slice(0, 16);
  return `${prefix}_${nonce}_${sig}`;
}

function luhnCheck(cardDigits: string): boolean {
  if (!/^\d{13,19}$/.test(cardDigits)) return false;
  let sum = 0;
  let alt = false;
  for (let i = cardDigits.length - 1; i >= 0; i--) {
    let n = Number.parseInt(cardDigits[i], 10);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

// --- Third-Party Cricket API (CricAPI v1) + Live Authoritative Exchange State ---
function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || 'match_0';
}

function clampOdds(val: number): number {
  return Number(Math.min(25.0, Math.max(1.04, val)).toFixed(2));
}

function makeSelectionOdds(prob: number, liquidityBase: number, prevOdds?: number) {
  const clampedProb = Math.min(0.92, Math.max(0.06, prob));
  const rawBack = clampOdds(1 / clampedProb);
  const spread = rawBack < 2 ? 0.03 : rawBack < 4 ? 0.08 : 0.25;
  const layOdds = clampOdds(rawBack + spread);
  const trend: 'up' | 'down' | 'flat' =
    prevOdds === undefined
      ? 'flat'
      : rawBack > prevOdds + 0.009
        ? 'up'
        : rawBack < prevOdds - 0.009
          ? 'down'
          : 'flat';
  return {
    backOdds: rawBack,
    layOdds,
    backLiquidity: Math.round(liquidityBase * (0.85 + Math.random() * 0.35)),
    layLiquidity: Math.round(liquidityBase * (0.75 + Math.random() * 0.35)),
    trend,
  };
}

function createInitialMatches(): CricketMatch[] {
  return [
    {
      id: 'ipl_2026_mi_csk',
      series: 'Indian Premier League 2026',
      format: 'T20',
      venue: 'Wankhede Stadium, Mumbai',
      status: 'live',
      statusText: 'MI need 38 runs from 22 balls',
      startTimeIso: new Date(Date.now() - 105 * 60 * 1000).toISOString(),
      source: 'live_feed',
      homeTeam: {
        name: 'Mumbai Indians',
        shortName: 'MI',
        score: '158/4',
        overs: '16.2',
        runRate: '9.67',
        color: '#2563EB',
      },
      awayTeam: {
        name: 'Chennai Super Kings',
        shortName: 'CSK',
        score: '195/6',
        overs: '20.0',
        runRate: '9.75',
        color: '#EAB308',
      },
      recentBalls: ['1', '4', '0', '6', '1', '2'],
      currentBatters: [
        { name: 'S. Yadav', runs: 64, balls: 33, fours: 6, sixes: 4, onStrike: true },
        { name: 'H. Pandya', runs: 28, balls: 15, fours: 2, sixes: 2, onStrike: false },
      ],
      currentBowler: {
        name: 'M. Pathirana',
        overs: '3.2',
        maidens: 0,
        runs: 29,
        wickets: 2,
        economy: '8.70',
      },
      markets: [
        {
          id: 'mkt_mi_csk_winner',
          type: 'match_winner',
          label: 'Match Winner',
          suspended: false,
          selections: [
            { id: 'sel_mi', name: 'Mumbai Indians', ...makeSelectionOdds(0.54, 48200) },
            { id: 'sel_csk', name: 'Chennai Super Kings', ...makeSelectionOdds(0.46, 44900) },
          ],
        },
        {
          id: 'mkt_mi_csk_over',
          type: 'next_over_runs',
          label: '17th Over Runs (Line 9.5)',
          suspended: false,
          selections: [
            { id: 'sel_over_95', name: 'Over 9.5 Runs', ...makeSelectionOdds(0.51, 14200) },
            { id: 'sel_under_95', name: 'Under 9.5 Runs', ...makeSelectionOdds(0.49, 13800) },
          ],
        },
        {
          id: 'mkt_mi_csk_sixes',
          type: 'top_batter_sixes',
          label: 'Match Total Sixes (Line 18.5)',
          suspended: false,
          selections: [
            { id: 'sel_sixes_over', name: 'Over 18.5 Sixes', ...makeSelectionOdds(0.58, 9600) },
            { id: 'sel_sixes_under', name: 'Under 18.5 Sixes', ...makeSelectionOdds(0.42, 8400) },
          ],
        },
      ],
    },
    {
      id: 'icc_ct_ind_aus',
      series: 'ICC Champions Trophy',
      format: 'ODI',
      venue: 'Dubai International Cricket Stadium',
      status: 'live',
      statusText: 'Australia 214/4 · 37.4 overs (Opted to bat)',
      startTimeIso: new Date(Date.now() - 165 * 60 * 1000).toISOString(),
      source: 'live_feed',
      homeTeam: {
        name: 'India',
        shortName: 'IND',
        score: 'Yet to bat',
        overs: '0.0',
        runRate: '0.00',
        color: '#0284C7',
      },
      awayTeam: {
        name: 'Australia',
        shortName: 'AUS',
        score: '214/4',
        overs: '37.4',
        runRate: '5.68',
        color: '#CA8A04',
      },
      recentBalls: ['0', '1', '1', '4', '0', '1'],
      currentBatters: [
        { name: 'S. Smith', runs: 78, balls: 84, fours: 7, sixes: 1, onStrike: true },
        { name: 'G. Maxwell', runs: 31, balls: 19, fours: 3, sixes: 2, onStrike: false },
      ],
      currentBowler: {
        name: 'J. Bumrah',
        overs: '7.4',
        maidens: 1,
        runs: 34,
        wickets: 2,
        economy: '4.43',
      },
      markets: [
        {
          id: 'mkt_ind_aus_winner',
          type: 'match_winner',
          label: 'Match Winner',
          suspended: false,
          selections: [
            { id: 'sel_ind', name: 'India', ...makeSelectionOdds(0.57, 72500) },
            { id: 'sel_aus', name: 'Australia', ...makeSelectionOdds(0.43, 61000) },
          ],
        },
        {
          id: 'mkt_ind_aus_total',
          type: 'innings_total',
          label: 'Australia 1st Innings Total (Line 298.5)',
          suspended: false,
          selections: [
            { id: 'sel_aus_over', name: 'Over 298.5 Runs', ...makeSelectionOdds(0.48, 22400) },
            { id: 'sel_aus_under', name: 'Under 298.5 Runs', ...makeSelectionOdds(0.52, 23900) },
          ],
        },
      ],
    },
    {
      id: 'ashes_2026_eng_aus_t3',
      series: 'The Ashes · 3rd Test',
      format: 'TEST',
      venue: "Lord's Cricket Ground, London",
      status: 'live',
      statusText: 'Day 3 · England lead by 86 runs',
      startTimeIso: new Date(Date.now() - 220 * 60 * 1000).toISOString(),
      source: 'live_feed',
      homeTeam: {
        name: 'England',
        shortName: 'ENG',
        score: '342 & 118/2',
        overs: '31.5',
        runRate: '3.71',
        color: '#1D4ED8',
      },
      awayTeam: {
        name: 'Australia',
        shortName: 'AUS',
        score: '374',
        overs: '104.2',
        runRate: '3.58',
        color: '#D97706',
      },
      recentBalls: ['0', '0', '4', '0', '1', '0'],
      currentBatters: [
        { name: 'J. Root', runs: 54, balls: 72, fours: 6, sixes: 0, onStrike: true },
        { name: 'H. Brook', runs: 22, balls: 26, fours: 3, sixes: 0, onStrike: false },
      ],
      currentBowler: {
        name: 'P. Cummins',
        overs: '9.5',
        maidens: 2,
        runs: 38,
        wickets: 1,
        economy: '3.86',
      },
      markets: [
        {
          id: 'mkt_ashes_winner',
          type: 'match_winner',
          label: 'Test Match Result',
          suspended: false,
          selections: [
            { id: 'sel_eng', name: 'England', ...makeSelectionOdds(0.44, 51200) },
            { id: 'sel_draw', name: 'Draw', ...makeSelectionOdds(0.24, 29400) },
            { id: 'sel_aus_test', name: 'Australia', ...makeSelectionOdds(0.32, 41800) },
          ],
        },
      ],
    },
    {
      id: 'ipl_2026_rcb_kkr',
      series: 'Indian Premier League 2026',
      format: 'T20',
      venue: 'M. Chinnaswamy Stadium, Bengaluru',
      status: 'upcoming',
      statusText: 'Starts in 2h 10m',
      startTimeIso: new Date(Date.now() + 130 * 60 * 1000).toISOString(),
      source: 'live_feed',
      homeTeam: {
        name: 'Royal Challengers Bengaluru',
        shortName: 'RCB',
        score: 'Pre-match',
        overs: '0.0',
        runRate: '0.00',
        color: '#DC2626',
      },
      awayTeam: {
        name: 'Kolkata Knight Riders',
        shortName: 'KKR',
        score: 'Pre-match',
        overs: '0.0',
        runRate: '0.00',
        color: '#7C3AED',
      },
      recentBalls: [],
      currentBatters: [],
      currentBowler: null,
      markets: [
        {
          id: 'mkt_rcb_kkr_winner',
          type: 'match_winner',
          label: 'Match Winner',
          suspended: false,
          selections: [
            { id: 'sel_rcb', name: 'Royal Challengers Bengaluru', ...makeSelectionOdds(0.49, 31500) },
            { id: 'sel_kkr', name: 'Kolkata Knight Riders', ...makeSelectionOdds(0.51, 33100) },
          ],
        },
        {
          id: 'mkt_rcb_kkr_toss',
          type: 'toss_winner',
          label: 'Toss Winner',
          suspended: false,
          selections: [
            { id: 'sel_rcb_toss', name: 'RCB Wins Toss', ...makeSelectionOdds(0.5, 11200) },
            { id: 'sel_kkr_toss', name: 'KKR Wins Toss', ...makeSelectionOdds(0.5, 11200) },
          ],
        },
      ],
    },
    {
      id: 'bbl_2026_six_sco',
      series: 'Big Bash League',
      format: 'T20',
      venue: 'Sydney Cricket Ground',
      status: 'upcoming',
      statusText: 'Starts in 5h 40m',
      startTimeIso: new Date(Date.now() + 340 * 60 * 1000).toISOString(),
      source: 'live_feed',
      homeTeam: {
        name: 'Sydney Sixers',
        shortName: 'SIX',
        score: 'Pre-match',
        overs: '0.0',
        runRate: '0.00',
        color: '#EC4899',
      },
      awayTeam: {
        name: 'Perth Scorchers',
        shortName: 'SCO',
        score: 'Pre-match',
        overs: '0.0',
        runRate: '0.00',
        color: '#F97316',
      },
      recentBalls: [],
      currentBatters: [],
      currentBowler: null,
      markets: [
        {
          id: 'mkt_six_sco_winner',
          type: 'match_winner',
          label: 'Match Winner',
          suspended: false,
          selections: [
            { id: 'sel_six', name: 'Sydney Sixers', ...makeSelectionOdds(0.52, 18900) },
            { id: 'sel_sco', name: 'Perth Scorchers', ...makeSelectionOdds(0.48, 17400) },
          ],
        },
      ],
    },
  ];
}

let activeMatches: CricketMatch[] = createInitialMatches();
let activeDataSource: 'cricapi' | 'live_feed' = 'live_feed';
let lastCricApiSyncAt = 0;

interface CricApiScore {
  r: number;
  w: number;
  o: number;
  inning: string;
}

interface CricApiMatchRaw {
  id: string;
  name: string;
  matchType?: string;
  status: string;
  venue?: string;
  dateTimeGMT?: string;
  teams?: string[];
  score?: CricApiScore[];
  matchStarted?: boolean;
  matchEnded?: boolean;
}

async function syncFromCricApi(): Promise<void> {
  if (!CRICKET_API_KEY) return;
  try {
    const url = `https://api.cricapi.com/v1/currentMatches?apikey=${encodeURIComponent(CRICKET_API_KEY)}&offset=0`;
    const response = await fetch(url, { signal: AbortSignal.timeout(7000) });
    if (!response.ok) return;
    const json = (await response.json()) as { status?: string; data?: CricApiMatchRaw[] };
    if (json.status !== 'success' || !Array.isArray(json.data) || json.data.length === 0) {
      return;
    }

    const mapped: CricketMatch[] = json.data.slice(0, 10).map((m) => {
      const t1 = m.teams?.[0] || 'Home XI';
      const t2 = m.teams?.[1] || 'Away XI';
      const fmt: 'T20' | 'ODI' | 'TEST' =
        m.matchType?.toUpperCase() === 'TEST'
          ? 'TEST'
          : m.matchType?.toUpperCase() === 'ODI'
            ? 'ODI'
            : 'T20';

      const s1 = m.score?.find((s) => s.inning.toLowerCase().includes(t1.toLowerCase()));
      const s2 = m.score?.find((s) => s.inning.toLowerCase().includes(t2.toLowerCase()));

      const formatShort = (name: string) =>
        name
          .split(' ')
          .map((w) => w[0])
          .join('')
          .toUpperCase()
          .slice(0, 4) || 'TM';

      const matchStatus = m.matchEnded ? 'completed' : m.matchStarted ? 'live' : 'upcoming';
      const r1 = s1?.r ?? 0;
      const w1 = s1?.w ?? 0;
      const r2 = s2?.r ?? 0;
      const w2 = s2?.w ?? 0;
      const edge = (r1 - w1 * 12) - (r2 - w2 * 12);
      const p1 = Math.min(0.86, Math.max(0.14, 0.5 + edge / 250));

      const markets: CricketMarket[] = [
        {
          id: `mkt_${sanitizeId(m.id)}_winner`,
          type: 'match_winner',
          label: 'Match Winner',
          suspended: matchStatus === 'completed',
          selections: [
            { id: `sel_${sanitizeId(t1)}`, name: t1, ...makeSelectionOdds(p1, 32000) },
            { id: `sel_${sanitizeId(t2)}`, name: t2, ...makeSelectionOdds(1 - p1, 30000) },
          ],
        },
      ];

      return {
        id: sanitizeId(m.id),
        series: m.name.split(',')[0] || 'International Cricket',
        format: fmt,
        venue: m.venue || 'International Venue',
        status: matchStatus,
        statusText: m.status,
        startTimeIso: m.dateTimeGMT || new Date().toISOString(),
        source: 'cricapi',
        homeTeam: {
          name: t1,
          shortName: formatShort(t1),
          score: s1 ? `${s1.r}/${s1.w}` : matchStatus === 'upcoming' ? 'Pre-match' : 'Yet to bat',
          overs: s1 ? String(s1.o) : '0.0',
          runRate: s1 && s1.o > 0 ? (s1.r / s1.o).toFixed(2) : '0.00',
          color: '#2563EB',
        },
        awayTeam: {
          name: t2,
          shortName: formatShort(t2),
          score: s2 ? `${s2.r}/${s2.w}` : matchStatus === 'upcoming' ? 'Pre-match' : 'Yet to bat',
          overs: s2 ? String(s2.o) : '0.0',
          runRate: s2 && s2.o > 0 ? (s2.r / s2.o).toFixed(2) : '0.00',
          color: '#D97706',
        },
        recentBalls: [],
        currentBatters: [],
        currentBowler: null,
        markets,
      };
    });

    if (mapped.length > 0) {
      activeMatches = mapped;
      activeDataSource = 'cricapi';
      lastCricApiSyncAt = Date.now();
    }
  } catch {
    // Keep existing feed on transient external API failure
  }
}

// Advance live exchange odds and simulated ball-by-ball score when in live_feed mode
const BALL_OUTCOMES = ['0', '1', '1', '2', '4', '1', '0', '6', '1', 'W'] as const;

function stepLiveFeed(): void {
  if (activeDataSource === 'cricapi') {
    // Subtle market liquidity & odds pulse even when backing CricAPI scores
    activeMatches = activeMatches.map((match) => {
      if (match.status !== 'live') return match;
      return {
        ...match,
        markets: match.markets.map((mkt) => ({
          ...mkt,
          selections: mkt.selections.map((sel) => {
            const drift = (Math.random() - 0.5) * 0.04;
            const nextBack = clampOdds(sel.backOdds + drift);
            const spread = nextBack < 2 ? 0.03 : 0.08;
            const trend: 'up' | 'down' | 'flat' =
              drift > 0.008 ? 'up' : drift < -0.008 ? 'down' : 'flat';
            return {
              ...sel,
              backOdds: nextBack,
              layOdds: clampOdds(nextBack + spread),
              trend,
            };
          }),
        })),
      };
    });
    return;
  }

  activeMatches = activeMatches.map((match) => {
    if (match.status !== 'live') return match;
    if (Math.random() > 0.65) return match; // Only tick some matches per cycle

    const ball = BALL_OUTCOMES[Math.floor(Math.random() * BALL_OUTCOMES.length)];
    const runsDelta = ball === 'W' ? 0 : Number.parseInt(ball, 10);
    const wicketDelta = ball === 'W' ? 1 : 0;

    let updatedHome = { ...match.homeTeam };
    let updatedAway = { ...match.awayTeam };
    let updatedStatusText = match.statusText;
    let updatedBatters = [...match.currentBatters];
    let updatedBowler = match.currentBowler ? { ...match.currentBowler } : null;

    if (match.id === 'ipl_2026_mi_csk') {
      const [rStr, wStr] = updatedHome.score.split('/');
      let runs = Number.parseInt(rStr, 10) + runsDelta;
      let wickets = Math.min(9, Number.parseInt(wStr, 10) + wicketDelta);
      const [ovWhole, ovBall] = updatedHome.overs.split('.').map(Number);
      let nextBalls = ovWhole * 6 + ovBall + 1;
      if (nextBalls >= 120 || runs >= 196) {
        // Reset innings chase cleanly to keep live showcase continuous
        runs = 142;
        wickets = 3;
        nextBalls = 90;
      }
      const nextOvers = `${Math.floor(nextBalls / 6)}.${nextBalls % 6}`;
      const ballsRem = 120 - nextBalls;
      const runsNeeded = Math.max(1, 196 - runs);
      updatedHome = {
        ...updatedHome,
        score: `${runs}/${wickets}`,
        overs: nextOvers,
        runRate: ((runs / Math.max(1, nextBalls)) * 6).toFixed(2),
      };
      updatedStatusText = `MI need ${runsNeeded} runs from ${ballsRem} balls`;

      if (updatedBatters.length > 0 && ball !== 'W') {
        updatedBatters = updatedBatters.map((b) =>
          b.onStrike
            ? {
                ...b,
                runs: b.runs + runsDelta,
                balls: b.balls + 1,
                fours: b.fours + (runsDelta === 4 ? 1 : 0),
                sixes: b.sixes + (runsDelta === 6 ? 1 : 0),
              }
            : b,
        );
      }
      if (updatedBowler) {
        const [bOv, bBall] = updatedBowler.overs.split('.').map(Number);
        const totalB = bOv * 6 + bBall + 1;
        updatedBowler = {
          ...updatedBowler,
          overs: `${Math.floor(totalB / 6)}.${totalB % 6}`,
          runs: updatedBowler.runs + runsDelta,
          wickets: updatedBowler.wickets + wicketDelta,
          economy: (((updatedBowler.runs + runsDelta) / Math.max(1, totalB)) * 6).toFixed(2),
        };
      }
    } else if (match.id === 'icc_ct_ind_aus') {
      const [rStr, wStr] = updatedAway.score.split('/');
      let runs = Number.parseInt(rStr, 10) + runsDelta;
      let wickets = Math.min(9, Number.parseInt(wStr, 10) + wicketDelta);
      const [ovWhole, ovBall] = updatedAway.overs.split('.').map(Number);
      let nextBalls = ovWhole * 6 + ovBall + 1;
      if (nextBalls >= 300) {
        runs = 198;
        wickets = 4;
        nextBalls = 216;
      }
      const nextOvers = `${Math.floor(nextBalls / 6)}.${nextBalls % 6}`;
      updatedAway = {
        ...updatedAway,
        score: `${runs}/${wickets}`,
        overs: nextOvers,
        runRate: ((runs / Math.max(1, nextBalls)) * 6).toFixed(2),
      };
      updatedStatusText = `Australia ${runs}/${wickets} · ${nextOvers} overs (Opted to bat)`;
    }

    const recentBalls = [...match.recentBalls.slice(-5), ball];

    // Shift odds based on ball outcome
    const homeShift =
      ball === '6' ? 0.035 : ball === '4' ? 0.02 : ball === 'W' ? -0.045 : (Math.random() - 0.5) * 0.015;

    const updatedMarkets = match.markets.map((mkt) => {
      if (mkt.type === 'match_winner' && mkt.selections.length === 2) {
        const prevP0 = 1 / mkt.selections[0].backOdds;
        const nextP0 = Math.min(0.88, Math.max(0.12, prevP0 + homeShift));
        const nextP1 = 1 - nextP0;
        return {
          ...mkt,
          selections: [
            {
              ...mkt.selections[0],
              ...makeSelectionOdds(nextP0, 45000, mkt.selections[0].backOdds),
            },
            {
              ...mkt.selections[1],
              ...makeSelectionOdds(nextP1, 42000, mkt.selections[1].backOdds),
            },
          ],
        };
      }
      return {
        ...mkt,
        selections: mkt.selections.map((sel) => {
          const drift = (Math.random() - 0.5) * 0.04;
          const nextBack = clampOdds(sel.backOdds + drift);
          const spread = nextBack < 2 ? 0.03 : 0.08;
          const trend: 'up' | 'down' | 'flat' =
            drift > 0.008 ? 'up' : drift < -0.008 ? 'down' : 'flat';
          return {
            ...sel,
            backOdds: nextBack,
            layOdds: clampOdds(nextBack + spread),
            trend,
          };
        }),
      };
    });

    return {
      ...match,
      homeTeam: updatedHome,
      awayTeam: updatedAway,
      statusText: updatedStatusText,
      recentBalls,
      currentBatters: updatedBatters,
      currentBowler: updatedBowler,
      markets: updatedMarkets,
    };
  });
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);

  // Stripe webhook requires raw body BEFORE express.json()
  app.post(
    '/api/payments/webhook',
    express.raw({ type: 'application/json' }),
    (req: Request, res: Response) => {
      if (!stripeClient || !STRIPE_WEBHOOK_SECRET) {
        res.status(200).json({ received: true, mode: 'sandbox' });
        return;
      }
      const sig = req.headers['stripe-signature'];
      if (typeof sig !== 'string') {
        res.status(400).json({ error: 'Missing stripe-signature header' });
        return;
      }
      try {
        stripeClient.webhooks.constructEvent(req.body as Buffer, sig, STRIPE_WEBHOOK_SECRET);
        res.status(200).json({ received: true });
      } catch {
        res.status(400).json({ error: 'Invalid Stripe webhook signature' });
      }
    },
  );

  app.use(express.json({ limit: '100kb' }));

  // Public capability flags (never exposes secret values)
  app.get('/api/config/capabilities', (_req: Request, res: Response) => {
    res.json({
      cricketApiConfigured: Boolean(CRICKET_API_KEY),
      cricketDataSource: activeDataSource,
      lastCricApiSyncAt,
      stripeConfigured: Boolean(stripeClient),
      stripePublishableKey: process.env.VITE_STRIPE_PUBLISHABLE_KEY || null,
    });
  });

  // Public Match Feeds
  app.get('/api/matches', (_req: Request, res: Response) => {
    res.json({
      source: activeDataSource,
      updatedAt: new Date().toISOString(),
      matches: activeMatches,
    });
  });

  app.get('/api/matches/:matchId', (req: Request, res: Response) => {
    const matchId = sanitizeId(String(req.params.matchId || ''));
    const found = activeMatches.find((m) => m.id === matchId);
    if (!found) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    res.json({ match: found });
  });

  // Authenticated Payment Processing
  app.post(
    '/api/payments/create-intent',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.user!.uid;
      const body = req.body as { amountCents?: unknown; method?: unknown };
      const amountCents = typeof body.amountCents === 'number' ? Math.round(body.amountCents) : 0;
      const method = body.method;

      if (!Number.isInteger(amountCents) || amountCents < 100 || amountCents > 5000000) {
        res.status(400).json({ error: 'Amount must be between $1.00 and $50,000.00' });
        return;
      }
      if (method !== 'card' && method !== 'upi' && method !== 'bank_transfer') {
        res.status(400).json({ error: 'Unsupported payment method' });
        return;
      }

      if (stripeClient && method === 'card') {
        try {
          const pi = await stripeClient.paymentIntents.create({
            amount: amountCents,
            currency: 'usd',
            automatic_payment_methods: { enabled: true },
            metadata: { uid, method },
          });
          res.json({
            intentId: pi.id,
            clientSecret: pi.client_secret,
            provider: 'stripe' as PaymentProvider,
            amountCents,
            method,
          });
          return;
        } catch (err) {
          res.status(502).json({
            error: err instanceof Error ? err.message : 'Stripe payment initialization failed',
          });
          return;
        }
      }

      const intentId = `pi_sbx_${crypto.randomBytes(12).toString('hex')}`;
      sandboxIntents.set(intentId, {
        intentId,
        uid,
        amountCents,
        method,
        status: 'pending',
        createdAt: Date.now(),
      });

      res.json({
        intentId,
        clientSecret: null,
        provider: 'sandbox' as PaymentProvider,
        amountCents,
        method,
      });
    },
  );

  app.post(
    '/api/payments/confirm',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.user!.uid;
      const body = req.body as {
        intentId?: unknown;
        cardNumber?: unknown;
        upiId?: unknown;
        bankRef?: unknown;
      };
      const intentId = typeof body.intentId === 'string' ? body.intentId.trim() : '';
      if (!intentId || intentId.length > 128) {
        res.status(400).json({ error: 'Invalid payment intent identifier' });
        return;
      }

      if (stripeClient && intentId.startsWith('pi_') && !intentId.startsWith('pi_sbx_')) {
        try {
          const pi = await stripeClient.paymentIntents.retrieve(intentId);
          if (pi.metadata?.uid !== uid) {
            res.status(403).json({ error: 'Payment intent ownership mismatch' });
            return;
          }
          if (pi.status !== 'succeeded') {
            res.status(400).json({ error: `Payment status is ${pi.status}, not succeeded` });
            return;
          }
          const receiptRef = signReceipt('rcpt_str', uid, pi.amount);
          res.json({
            verified: true,
            amountCents: pi.amount,
            method: (pi.metadata?.method as PaymentMethod) || 'card',
            provider: 'stripe' as PaymentProvider,
            receiptRef,
          });
          return;
        } catch {
          res.status(502).json({ error: 'Unable to verify payment intent with Stripe' });
          return;
        }
      }

      const record = sandboxIntents.get(intentId);
      if (!record || record.uid !== uid) {
        res.status(404).json({ error: 'Payment intent not found' });
        return;
      }
      if (record.status !== 'pending') {
        res.status(409).json({ error: 'Payment intent already processed' });
        return;
      }
      if (Date.now() - record.createdAt > 15 * 60 * 1000) {
        sandboxIntents.delete(intentId);
        res.status(410).json({ error: 'Payment intent expired' });
        return;
      }

      // Validate payment instrument format without storing sensitive details
      if (record.method === 'card') {
        const rawDigits = typeof body.cardNumber === 'string' ? body.cardNumber.replace(/\D/g, '') : '';
        if (!luhnCheck(rawDigits)) {
          res.status(400).json({ error: 'Invalid card number format' });
          return;
        }
      } else if (record.method === 'upi') {
        const upiId = typeof body.upiId === 'string' ? body.upiId.trim() : '';
        if (!/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,32}$/.test(upiId)) {
          res.status(400).json({ error: 'Invalid UPI ID format (expected name@bank)' });
          return;
        }
      } else if (record.method === 'bank_transfer') {
        const bankRef = typeof body.bankRef === 'string' ? body.bankRef.trim() : '';
        if (bankRef.length < 4 || bankRef.length > 48) {
          res.status(400).json({ error: 'Invalid bank transfer reference' });
          return;
        }
      }

      record.status = 'succeeded';
      const receiptRef = signReceipt('rcpt_sbx', uid, record.amountCents);
      res.json({
        verified: true,
        amountCents: record.amountCents,
        method: record.method,
        provider: 'sandbox' as PaymentProvider,
        receiptRef,
      });
    },
  );

  app.post(
    '/api/payments/withdraw',
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.user!.uid;
      const body = req.body as {
        amountCents?: unknown;
        method?: unknown;
        destination?: unknown;
      };
      const amountCents = typeof body.amountCents === 'number' ? Math.round(body.amountCents) : 0;
      const method = body.method;
      const destination = typeof body.destination === 'string' ? body.destination.trim() : '';

      if (!Number.isInteger(amountCents) || amountCents < 100 || amountCents > 5000000) {
        res.status(400).json({ error: 'Withdrawal must be between $1.00 and $50,000.00' });
        return;
      }
      if (method !== 'card' && method !== 'upi' && method !== 'bank_transfer') {
        res.status(400).json({ error: 'Unsupported withdrawal method' });
        return;
      }
      if (destination.length < 3 || destination.length > 80) {
        res.status(400).json({ error: 'Valid payout destination required' });
        return;
      }

      const receiptRef = signReceipt('wd', uid, amountCents);
      res.json({
        verified: true,
        amountCents,
        method,
        provider: stripeClient ? ('stripe' as PaymentProvider) : ('sandbox' as PaymentProvider),
        receiptRef,
      });
    },
  );

  // Server-Side Bet Cashout & Settlement Quote Oracle
  app.post(
    '/api/bets/evaluate',
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const body = req.body as {
        matchId?: unknown;
        marketType?: unknown;
        selectionName?: unknown;
        side?: unknown;
        odds?: unknown;
        stakeCents?: unknown;
        liabilityCents?: unknown;
        potentialPayoutCents?: unknown;
        action?: unknown;
      };

      const matchId = typeof body.matchId === 'string' ? sanitizeId(body.matchId) : '';
      const marketType = body.marketType as MarketType;
      const selectionName = typeof body.selectionName === 'string' ? body.selectionName : '';
      const side = body.side as BetSide;
      const placedOdds = typeof body.odds === 'number' ? body.odds : 0;
      const stakeCents = typeof body.stakeCents === 'number' ? Math.round(body.stakeCents) : 0;
      const liabilityCents =
        typeof body.liabilityCents === 'number' ? Math.round(body.liabilityCents) : 0;
      const potentialPayoutCents =
        typeof body.potentialPayoutCents === 'number'
          ? Math.round(body.potentialPayoutCents)
          : 0;
      const action = body.action === 'settle' ? 'settle' : 'cashout';

      if (!matchId || placedOdds < 1.01 || stakeCents < 100 || potentialPayoutCents < 101) {
        res.status(400).json({ error: 'Invalid bet parameters' });
        return;
      }

      const match = activeMatches.find((m) => m.id === matchId);
      const market = match?.markets.find((mk) => mk.type === marketType);
      const sel = market?.selections.find((s) => s.name === selectionName);

      if (action === 'cashout') {
        const liveOdds = sel
          ? side === 'back'
            ? sel.layOdds
            : sel.backOdds
          : placedOdds;
        const rawCashout =
          side === 'back'
            ? Math.round((stakeCents * placedOdds) / Math.max(1.02, liveOdds))
            : Math.round(
                liabilityCents +
                  stakeCents -
                  (stakeCents * placedOdds) / Math.max(1.02, liveOdds),
              );
        const boundedCashout = Math.max(
          Math.round(liabilityCents * 0.25),
          Math.min(potentialPayoutCents, rawCashout),
        );
        res.json({
          outcome: 'cashed_out',
          payoutCents: boundedCashout,
          liveOdds,
          reason: `Mark-to-market cash-out at ${liveOdds.toFixed(2)}`,
        });
        return;
      }

      // Settle action based on live probability implied by market odds
      const impliedProb = sel ? 1 / sel.backOdds : 1 / placedOdds;
      const winProb = side === 'back' ? impliedProb : 1 - impliedProb;
      const won = Math.random() < winProb;
      res.json({
        outcome: won ? 'won' : 'lost',
        payoutCents: won ? potentialPayoutCents : 0,
        reason: won
          ? `Settled winner on ${selectionName}`
          : `Settled loss on ${selectionName}`,
      });
    },
  );

  // Vite dev middleware or production static serving
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);

  // Real-time WebSocket server on /ws
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (request, socket, head) => {
    const reqUrl = request.url || '';
    if (reqUrl.startsWith('/ws')) {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else if (isProd) {
      socket.destroy();
    }
  });

  wss.on('connection', (ws: WebSocket) => {
    ws.send(
      JSON.stringify({
        type: 'matches:snapshot',
        source: activeDataSource,
        matches: activeMatches,
      }),
    );
  });

  function broadcastMatches(): void {
    const payload = JSON.stringify({
      type: 'matches:update',
      source: activeDataSource,
      matches: activeMatches,
    });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  }

  // Initial CricAPI sync if configured, then periodic live updates
  await syncFromCricApi();
  setInterval(() => {
    void syncFromCricApi().then(() => broadcastMatches());
  }, 25000);

  setInterval(() => {
    stepLiveFeed();
    broadcastMatches();
  }, 4500);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`CreaseLine Exchange server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
