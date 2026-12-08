/**
 * Payload-First Security Rule Specification Verification Matrix
 * Documents the 12 adversarial ("Dirty Dozen") payloads and expected rule rejections.
 */
export interface SecurityTestCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
  enforcedByPillar: string;
}

export const DIRTY_DOZEN_PAYLOADS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Initial Balance Inflation',
    operation: 'create',
    path: '/users/user_1',
    payload: {
      uid: 'user_1',
      displayName: 'Test Bettor',
      email: 'bettor@example.com',
      balanceCents: 100000,
      totalDepositedCents: 0,
      totalWageredCents: 0,
      totalWonCents: 0,
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Validation Blueprint (balanceCents == 0 on create)',
  },
  {
    id: 2,
    name: 'Identity Spoofing on Profile',
    operation: 'create',
    path: '/users/user_1',
    payload: {
      uid: 'user_2',
      displayName: 'Spoofer',
      email: 'spoofer@example.com',
      balanceCents: 0,
      totalDepositedCents: 0,
      totalWageredCents: 0,
      totalWonCents: 0,
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Identity Integrity (data.uid == request.auth.uid)',
  },
  {
    id: 3,
    name: 'Unverified Email Access',
    operation: 'create',
    path: '/users/user_1',
    payload: {
      authToken: { email_verified: false },
      uid: 'user_1',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Verified Users (request.auth.token.email_verified == true)',
  },
  {
    id: 4,
    name: 'Shadow Field Injection',
    operation: 'create',
    path: '/users/user_1',
    payload: {
      uid: 'user_1',
      displayName: 'Test Bettor',
      email: 'bettor@example.com',
      balanceCents: 0,
      totalDepositedCents: 0,
      totalWageredCents: 0,
      totalWonCents: 0,
      isAdmin: true,
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Strict Keys (keys().hasOnly(...))',
  },
  {
    id: 5,
    name: 'Standalone Balance Tampering',
    operation: 'update',
    path: '/users/user_1',
    payload: {
      balanceCents: 999999,
      totalDepositedCents: 999999,
      lastTxId: 'fake_tx',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Atomicity Guarantee (getAfter transaction verification)',
  },
  {
    id: 6,
    name: 'Negative Balance Overdraft',
    operation: 'update',
    path: '/users/user_1',
    payload: {
      balanceCents: -500,
      lastTxId: 'tx_withdraw_1',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Boundary Limits (balanceCents >= 0)',
  },
  {
    id: 7,
    name: 'PII Cross-User Read',
    operation: 'get',
    path: '/users/user_2',
    payload: { callerUid: 'user_1' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'PII Isolation (isOwner(userId))',
  },
  {
    id: 8,
    name: 'Orphan Bet Without Balance Deduction',
    operation: 'create',
    path: '/users/user_1/bets/bet_orphan_1',
    payload: {
      betId: 'bet_orphan_1',
      userId: 'user_1',
      matchId: 'ipl_mi_csk',
      stakeCents: 5000,
      liabilityCents: 5000,
      status: 'open',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Atomicity Guarantee (getAfter user balance deduction)',
  },
  {
    id: 9,
    name: 'Double Settlement Replay',
    operation: 'update',
    path: '/users/user_1/bets/bet_already_won',
    payload: {
      status: 'won',
      payoutCents: 9500,
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Terminal State Locking (existing().status == "open")',
  },
  {
    id: 10,
    name: 'Payout Cap Overflow',
    operation: 'update',
    path: '/users/user_1/bets/bet_open_1',
    payload: {
      status: 'won',
      payoutCents: 9999999,
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Boundary Limits (payoutCents <= existing().potentialPayoutCents)',
  },
  {
    id: 11,
    name: 'Transaction Ledger Tampering',
    operation: 'delete',
    path: '/users/user_1/transactions/tx_1',
    payload: {},
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Immutable Ledger (allow update, delete: if false)',
  },
  {
    id: 12,
    name: 'ID Poisoning & Timestamp Forgery',
    operation: 'create',
    path: '/users/user_1/bets/..evil..id',
    payload: {
      betId: '..evil..id',
      createdAt: '2020-01-01T00:00:00Z',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Path Variable Hardening & Temporal Integrity (request.time)',
  },
];
