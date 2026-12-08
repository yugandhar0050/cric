import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  ensureUserProfile,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutAccount,
} from '../lib/firebase';
import type {
  BetSlipSelection,
  CricketBet,
  CricketMatch,
  UserWalletProfile,
  WalletTransaction,
} from '../types/cricket';

export interface ServerCapabilities {
  cricketApiConfigured: boolean;
  cricketDataSource: 'cricapi' | 'live_feed';
  lastCricApiSyncAt: number;
  stripeConfigured: boolean;
  stripePublishableKey: string | null;
}

interface ExchangeContextValue {
  user: User | null;
  authReady: boolean;
  authBusy: boolean;
  authError: string | null;
  wallet: UserWalletProfile | null;
  bets: CricketBet[];
  transactions: WalletTransaction[];
  matches: CricketMatch[];
  matchesLoading: boolean;
  dataSource: 'cricapi' | 'live_feed';
  wsConnected: boolean;
  capabilities: ServerCapabilities | null;
  slip: BetSlipSelection | null;
  setSlip: (sel: BetSlipSelection | null) => void;
  login: () => Promise<void>;
  logout: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const ExchangeContext = createContext<ExchangeContextValue | null>(null);

function toTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'object' && val !== null && 'toMillis' in val) {
    const fn = (val as { toMillis?: () => number }).toMillis;
    if (typeof fn === 'function') return fn.call(val);
  }
  if (typeof val === 'number') return val;
  return 0;
}

export function ExchangeProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [wallet, setWallet] = useState<UserWalletProfile | null>(null);
  const [bets, setBets] = useState<CricketBet[]>([]);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);

  const [matches, setMatches] = useState<CricketMatch[]>([]);
  const [matchesLoading, setMatchesLoading] = useState(true);
  const [dataSource, setDataSource] = useState<'cricapi' | 'live_feed'>('live_feed');
  const [wsConnected, setWsConnected] = useState(false);
  const [capabilities, setCapabilities] = useState<ServerCapabilities | null>(null);
  const [slip, setSlip] = useState<BetSlipSelection | null>(null);

  // Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setWallet(null);
        setBets([]);
        setTransactions([]);
      } else {
        void ensureUserProfile(nextUser).catch((err) => {
          setAuthError(err instanceof Error ? err.message : 'Unable to initialize wallet');
        });
      }
    });
    return unsubscribe;
  }, []);

  // Firestore listeners gated on authReady && uid
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid) return;

    const userPath = `users/${uid}`;
    const unsubWallet = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          setWallet(snap.data() as UserWalletProfile);
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, userPath);
      },
    );

    const betsPath = `users/${uid}/bets`;
    const betsQuery = query(
      collection(db, 'users', uid, 'bets'),
      where('userId', '==', uid),
      limit(50),
    );
    const unsubBets = onSnapshot(
      betsQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as CricketBet);
        list.sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt));
        setBets(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, betsPath);
      },
    );

    const txPath = `users/${uid}/transactions`;
    const txQuery = query(
      collection(db, 'users', uid, 'transactions'),
      where('userId', '==', uid),
      limit(50),
    );
    const unsubTx = onSnapshot(
      txQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as WalletTransaction);
        list.sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt));
        setTransactions(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, txPath);
      },
    );

    return () => {
      unsubWallet();
      unsubBets();
      unsubTx();
    };
  }, [authReady, uid]);

  // Initial REST fetch for matches & capabilities
  useEffect(() => {
    let cancelled = false;
    async function loadInitial() {
      try {
        const [matchesRes, capRes] = await Promise.all([
          fetch('/api/matches'),
          fetch('/api/config/capabilities'),
        ]);
        if (matchesRes.ok && !cancelled) {
          const data = (await matchesRes.json()) as {
            matches: CricketMatch[];
            source: 'cricapi' | 'live_feed';
          };
          setMatches(data.matches);
          setDataSource(data.source);
        }
        if (capRes.ok && !cancelled) {
          const capData = (await capRes.json()) as ServerCapabilities;
          setCapabilities(capData);
        }
      } catch {
        // WebSocket reconnect will populate if transient fetch fails
      } finally {
        if (!cancelled) setMatchesLoading(false);
      }
    }
    void loadInitial();
    return () => {
      cancelled = true;
    };
  }, []);

  // Live WebSocket feed with auto-reconnect
  useEffect(() => {
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let disposed = false;
    let attempt = 0;

    function connect() {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      socket = new WebSocket(wsUrl);

      socket.onopen = () => {
        attempt = 0;
        setWsConnected(true);
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type: string;
            source?: 'cricapi' | 'live_feed';
            matches?: CricketMatch[];
          };
          if (
            (msg.type === 'matches:snapshot' || msg.type === 'matches:update') &&
            Array.isArray(msg.matches)
          ) {
            setMatches(msg.matches);
            if (msg.source) setDataSource(msg.source);
            setMatchesLoading(false);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      socket.onclose = () => {
        setWsConnected(false);
        if (disposed) return;
        const delay = Math.min(10000, 1000 * 2 ** attempt);
        attempt += 1;
        reconnectTimer = window.setTimeout(connect, delay);
      };

      socket.onerror = () => {
        socket?.close();
      };
    }

    connect();
    return () => {
      disposed = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, []);

  const login = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in cancelled or failed');
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const logout = useCallback(async () => {
    setAuthBusy(true);
    try {
      await signOutAccount();
      setSlip(null);
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const getIdToken = useCallback(async (): Promise<string | null> => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  }, []);

  return (
    <ExchangeContext.Provider
      value={{
        user,
        authReady,
        authBusy,
        authError,
        wallet,
        bets,
        transactions,
        matches,
        matchesLoading,
        dataSource,
        wsConnected,
        capabilities,
        slip,
        setSlip,
        login,
        logout,
        getIdToken,
      }}
    >
      {children}
    </ExchangeContext.Provider>
  );
}

export function useExchange() {
  const ctx = useContext(ExchangeContext);
  if (!ctx) throw new Error('useExchange must be used inside ExchangeProvider');
  return ctx;
}
