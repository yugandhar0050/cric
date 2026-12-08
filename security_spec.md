# Security Specification & Payload-First TDD

## 1. Data Invariants

1. **Identity & PII Isolation**: A user document `/users/{userId}` (containing `email` and `balanceCents`) can only be created, read, or updated by `request.auth.uid == userId` with `request.auth.token.email_verified == true`.
2. **Zero-Balance Onboarding**: Initial user profile creation strictly requires `balanceCents == 0`, `totalDepositedCents == 0`, `totalWageredCents == 0`, `totalWonCents == 0`, and no `lastTxId` or `lastBetId`.
3. **Atomic Wallet Accounting (`getAfter`)**: Every mutation to `balanceCents` on `/users/{userId}` MUST occur atomically in the same batch as either a matching `/users/{userId}/transactions/{txId}` document (deposit or withdrawal) or a matching `/users/{userId}/bets/{betId}` document (bet placement or win/cashout settlement). Standalone balance inflation is impossible.
4. **Terminal State Locking**: Once a bet transitions from `'open'` to `'won'`, `'lost'`, `'cashed_out'`, or `'void'`, no subsequent updates are allowed. Payouts cannot exceed `potentialPayoutCents`.
5. **Immutable Audit Ledger**: Records in `/users/{userId}/transactions/{txId}` cannot be updated or deleted once created.
6. **Temporal & Path Integrity**: All `createdAt`, `updatedAt`, and `settledAt` timestamps must match `request.time`. All document IDs (`userId`, `betId`, `txId`) must match `^[a-zA-Z0-9_\-]+$` with max length 128.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)

1. **Initial Balance Inflation**: `CREATE /users/u1` with `balanceCents: 100000` (violates `balanceCents == 0`).
2. **Identity Spoofing on Profile**: `CREATE /users/u1` as `uid: "u2"` or `data.uid: "u2"` (violates `isOwner` and `data.uid == request.auth.uid`).
3. **Unverified Email Access**: `CREATE /users/u1` with `email_verified: false` (violates `isVerifiedUser()`).
4. **Shadow Field Injection on User**: `CREATE /users/u1` with extra ghost field `isAdmin: true` (violates `hasOnly`).
5. **Standalone Balance Tampering**: `UPDATE /users/u1` setting `balanceCents: 999999` without an atomic `transactions` or `bets` write (violates `getAfter` atomic invariant).
6. **Negative Balance Overdraft**: `UPDATE /users/u1` with `balanceCents: -500` during bet placement or withdrawal (violates `balanceCents >= 0`).
7. **PII Cross-User Read**: `GET /users/u2` while authenticated as `u1` (violates `isOwner`).
8. **Orphan Bet Without Balance Deduction**: `CREATE /users/u1/bets/b1` without updating `users/u1.balanceCents` by `-liabilityCents` in the same batch (violates `getAfter`).
9. **Double Settlement Replay**: `UPDATE /users/u1/bets/b1` where `existing().status == 'won'` trying to settle `'won'` again (violates Terminal State Locking).
10. **Payout Cap Overflow**: `UPDATE /users/u1/bets/b1` setting `payoutCents: 9999999` exceeding `potentialPayoutCents` (violates `payoutCents <= existing().potentialPayoutCents`).
11. **Transaction Tampering / Deletion**: `UPDATE` or `DELETE /users/u1/transactions/tx1` (violates immutable ledger `allow update, delete: if false`).
12. **Client Timestamp Forgery & ID Poisoning**: `CREATE /users/u1/bets/../../evil` or setting `createdAt` to a past client timestamp instead of `request.time` (violates `isValidId` and `request.time`).
