import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  BetSide,
  BetStatus,
  MarketType,
  PaymentMethod,
  PaymentProvider,
  UserWalletProfile,
} from '../types/cricket';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutAccount(): Promise<void> {
  await signOut(auth);
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export async function ensureUserProfile(user: User): Promise<void> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(userRef);
      if (snap.exists()) return;

      const displayName = (user.displayName || user.email?.split('@')[0] || 'Bettor')
        .trim()
        .slice(0, 80);
      const email = (user.email || 'user@example.com').trim().slice(0, 120);
      const photoURL = user.photoURL ? user.photoURL.slice(0, 500) : undefined;

      const payload: Record<string, unknown> = {
        uid: user.uid,
        displayName,
        email,
        balanceCents: 0,
        totalDepositedCents: 0,
        totalWageredCents: 0,
        totalWonCents: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (photoURL) {
        payload.photoURL = photoURL;
      }
      tx.set(userRef, payload);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function recordDepositTransaction(params: {
  uid: string;
  amountCents: number;
  method: PaymentMethod;
  provider: PaymentProvider;
  receiptRef: string;
}): Promise<string> {
  const { uid, amountCents, method, provider, receiptRef } = params;
  const txId = makeDocId('tx_dep');
  const userRef = doc(db, 'users', uid);
  const txRef = doc(db, 'users', uid, 'transactions', txId);

  try {
    await runTransaction(db, async (tx) => {
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists()) {
        throw new Error('User wallet profile not initialized');
      }
      const userData = userSnap.data() as UserWalletProfile;
      const nextBalance = userData.balanceCents + amountCents;
      const nextDeposited = userData.totalDepositedCents + amountCents;

      tx.update(userRef, {
        balanceCents: nextBalance,
        totalDepositedCents: nextDeposited,
        lastTxId: txId,
        updatedAt: serverTimestamp(),
      });

      tx.set(txRef, {
        txId,
        userId: uid,
        type: 'deposit',
        amountCents,
        method,
        provider,
        receiptRef: receiptRef.slice(0, 128),
        status: 'completed',
        createdAt: serverTimestamp(),
      });
    });
    return txId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/transactions/${txId}`);
  }
}

export async function recordWithdrawalTransaction(params: {
  uid: string;
  amountCents: number;
  method: PaymentMethod;
  provider: PaymentProvider;
  receiptRef: string;
}): Promise<string> {
  const { uid, amountCents, method, provider, receiptRef } = params;
  const txId = makeDocId('tx_wd');
  const userRef = doc(db, 'users', uid);
  const txRef = doc(db, 'users', uid, 'transactions', txId);

  try {
    await runTransaction(db, async (tx) => {
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists()) {
        throw new Error('User wallet profile not initialized');
      }
      const userData = userSnap.data() as UserWalletProfile;
      if (userData.balanceCents < amountCents) {
        throw new Error('Insufficient wallet balance');
      }

      tx.update(userRef, {
        balanceCents: userData.balanceCents - amountCents,
        lastTxId: txId,
        updatedAt: serverTimestamp(),
      });

      tx.set(txRef, {
        txId,
        userId: uid,
        type: 'withdrawal',
        amountCents,
        method,
        provider,
        receiptRef: receiptRef.slice(0, 128),
        status: 'completed',
        createdAt: serverTimestamp(),
      });
    });
    return txId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/transactions/${txId}`);
  }
}

export async function placeAtomicBet(params: {
  uid: string;
  matchId: string;
  matchTitle: string;
  marketType: MarketType;
  marketLabel: string;
  selectionName: string;
  side: BetSide;
  odds: number;
  stakeCents: number;
}): Promise<string> {
  const {
    uid,
    matchId,
    matchTitle,
    marketType,
    marketLabel,
    selectionName,
    side,
    odds,
    stakeCents,
  } = params;
  const betId = makeDocId('bet');
  const userRef = doc(db, 'users', uid);
  const betRef = doc(db, 'users', uid, 'bets', betId);

  const safeStake = Math.round(stakeCents);
  const safeOdds = Number(odds.toFixed(2));
  const liabilityCents =
    side === 'back' ? safeStake : Math.max(100, Math.round(safeStake * (safeOdds - 1)));
  const potentialPayoutCents =
    side === 'back'
      ? Math.round(safeStake * safeOdds)
      : liabilityCents + safeStake;

  try {
    await runTransaction(db, async (tx) => {
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists()) {
        throw new Error('User wallet profile not initialized');
      }
      const userData = userSnap.data() as UserWalletProfile;
      if (userData.balanceCents < liabilityCents) {
        throw new Error('Insufficient wallet balance for bet liability');
      }

      tx.update(userRef, {
        balanceCents: userData.balanceCents - liabilityCents,
        totalWageredCents: userData.totalWageredCents + liabilityCents,
        lastBetId: betId,
        updatedAt: serverTimestamp(),
      });

      tx.set(betRef, {
        betId,
        userId: uid,
        matchId: matchId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128),
        matchTitle: matchTitle.slice(0, 160),
        marketType,
        marketLabel: marketLabel.slice(0, 100),
        selectionName: selectionName.slice(0, 100),
        side,
        odds: safeOdds,
        stakeCents: safeStake,
        liabilityCents,
        potentialPayoutCents,
        payoutCents: 0,
        status: 'open',
        createdAt: serverTimestamp(),
      });
    });
    return betId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/bets/${betId}`);
  }
}

export async function settleAtomicBet(params: {
  uid: string;
  betId: string;
  outcome: Exclude<BetStatus, 'open'>;
  payoutCents: number;
}): Promise<void> {
  const { uid, betId, outcome, payoutCents } = params;
  const userRef = doc(db, 'users', uid);
  const betRef = doc(db, 'users', uid, 'bets', betId);

  try {
    await runTransaction(db, async (tx) => {
      const [userSnap, betSnap] = await Promise.all([tx.get(userRef), tx.get(betRef)]);
      if (!userSnap.exists() || !betSnap.exists()) {
        throw new Error('Bet or user record not found');
      }
      const userData = userSnap.data() as UserWalletProfile;
      const currentStatus = betSnap.data().status as BetStatus;
      if (currentStatus !== 'open') {
        throw new Error('Bet is already settled');
      }

      const safePayout = outcome === 'lost' ? 0 : Math.max(1, Math.round(payoutCents));
      if (safePayout > 0) {
        tx.update(userRef, {
          balanceCents: userData.balanceCents + safePayout,
          totalWonCents: userData.totalWonCents + safePayout,
          lastBetId: betId,
          updatedAt: serverTimestamp(),
        });
      }

      tx.update(betRef, {
        status: outcome,
        payoutCents: safePayout,
        settledAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/bets/${betId}`);
  }
}
