import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SplitGroupModel,
  SplitPayerEntry,
  SplitExpenseModel,
  SplitSettlementModel,
  SplitPoolTransactionModel,
  SplitMode,
  DebtTransfer,
  GroupLedgerResult,
} from '../src/types/splitwise';
import { SplitwiseCalculationEngine } from '../src/services/SplitwiseCalculationEngine';

class PoolTestHarness {
  public static makeExpense(params: {
    id: string;
    groupId: string;
    title: string;
    totalMajor: number;
    splitMode?: SplitMode;
    payerId?: string;
    payers?: Array<{ personId: string; amountMajor: number }>;
    participants: Array<{ personId: string; shareInput?: number }>;
    date?: string;
    availablePoolMinor?: number;
    allowedMemberIds?: string[];
  }): SplitExpenseModel {
    const totalMinor = SplitwiseCalculationEngine.toMinorUnits(params.totalMajor);
    const splitMode: SplitMode = params.splitMode || 'EQUAL';

    const payerEntries = params.payers
      ? params.payers.map(
          (p) =>
            new SplitPayerEntry(
              p.personId,
              SplitwiseCalculationEngine.toMinorUnits(p.amountMajor)
            )
        )
      : [new SplitPayerEntry(params.payerId || 'me', totalMinor)];

    const validatedPayers = SplitwiseCalculationEngine.validatePayers(totalMinor, payerEntries);

    const shareInputs = params.participants.map((p) => {
      if (splitMode === 'EXACT') {
        return {
          personId: p.personId,
          shareInput: SplitwiseCalculationEngine.toMinorUnits(p.shareInput || 0),
        };
      }
      return {
        personId: p.personId,
        shareInput: p.shareInput !== undefined ? p.shareInput : 1,
      };
    });

    const participants = SplitwiseCalculationEngine.computeParticipantShares(
      totalMinor,
      splitMode,
      shareInputs
    );

    const exp = new SplitExpenseModel(
      params.id,
      params.groupId,
      params.title,
      'GROCERIES',
      totalMinor,
      splitMode,
      validatedPayers,
      participants,
      params.date || '2026-12-17'
    );
    SplitwiseCalculationEngine.validateExpense(
      exp,
      params.allowedMemberIds,
      params.availablePoolMinor
    );
    return exp;
  }

  public static assertTransfersResolveBalances(
    summaries: Array<{ personId: string; netBalanceMinor: number }>,
    transfers: DebtTransfer[],
    label: string
  ): void {
    const residual = new Map<string, number>();
    summaries.forEach((s) => residual.set(s.personId, s.netBalanceMinor));

    for (const t of transfers) {
      assert.ok(t.amountMinor > 0, `[${label}] non-positive debt transfer ${t.amountMinor}`);
      assert.notEqual(t.fromPersonId, t.toPersonId, `[${label}] self-debt detected`);
      assert.ok(
        !SplitwiseCalculationEngine.isPoolPayer(t.fromPersonId) &&
          !SplitwiseCalculationEngine.isPoolPayer(t.toPersonId),
        `[${label}] reserved POOL_PAYER_ID leaked into debt transfers`
      );
      residual.set(t.fromPersonId, (residual.get(t.fromPersonId) || 0) + t.amountMinor);
      residual.set(t.toPersonId, (residual.get(t.toPersonId) || 0) - t.amountMinor);
    }

    residual.forEach((bal, personId) => {
      assert.equal(
        bal,
        0,
        `[${label}] Member ${personId} did not settle to 0 (residual=${bal} minor units)`
      );
    });
  }

  public static assertPoolLedgerInvariants(
    ledger: GroupLedgerResult,
    memberCount: number,
    contextLabel: string
  ): void {
    const pool = ledger.poolSummary;

    // 1. Pool balance is non-negative and matches exact formula
    assert.ok(
      pool.remainingMinor >= 0,
      `[${contextLabel}] negative pool remaining: ${pool.remainingMinor}`
    );
    assert.equal(
      pool.remainingMinor,
      pool.totalCollectedMinor - pool.totalSpentFromPoolMinor - pool.totalRefundedMinor,
      `[${contextLabel}] pool remaining mismatch`
    );

    // 2. Conservation of money: sum(netBalances) === 0
    const netSum = ledger.memberSummaries.reduce((sum, m) => sum + m.netBalanceMinor, 0);
    assert.equal(netSum, 0, `[${contextLabel}] Conservation failed: sum(netBalances)=${netSum}`);

    // 3. Personal paid + Pool spent === Total spent === Sum of shares
    const personalPaidSum = ledger.memberSummaries.reduce((sum, m) => sum + m.totalPaidMinor, 0);
    const totalShareSum = ledger.memberSummaries.reduce((sum, m) => sum + m.totalShareMinor, 0);
    assert.equal(
      personalPaidSum + pool.totalSpentFromPoolMinor,
      ledger.totalSpentMinor,
      `[${contextLabel}] personalPaid + poolSpent != totalSpent`
    );
    assert.equal(totalShareSum, ledger.totalSpentMinor, `[${contextLabel}] totalShare != totalSpent`);

    // 4. Member pool contributions, refunds, and held cash match pool summary
    const contribSum = ledger.memberSummaries.reduce(
      (sum, m) => sum + m.totalPoolContributedMinor,
      0
    );
    const refundSum = ledger.memberSummaries.reduce((sum, m) => sum + m.totalPoolRefundedMinor, 0);
    const heldSum = ledger.memberSummaries.reduce((sum, m) => sum + m.poolCashHeldMinor, 0);
    assert.equal(contribSum, pool.totalCollectedMinor, `[${contextLabel}] contribSum mismatch`);
    assert.equal(refundSum, pool.totalRefundedMinor, `[${contextLabel}] refundSum mismatch`);
    assert.equal(heldSum, pool.remainingMinor, `[${contextLabel}] poolCashHeldSum mismatch`);

    // 5. Reserved POOL_PAYER_ID never appears in memberSummaries
    assert.ok(
      !ledger.memberSummaries.some((m) => SplitwiseCalculationEngine.isPoolPayer(m.personId)),
      `[${contextLabel}] POOL_PAYER_ID leaked into memberSummaries`
    );

    // 6. Both simplified and pairwise debts resolve every member's balance to exact 0
    PoolTestHarness.assertTransfersResolveBalances(
      ledger.memberSummaries,
      ledger.simplifiedDebts,
      `${contextLabel}/simplified`
    );
    PoolTestHarness.assertTransfersResolveBalances(
      ledger.memberSummaries,
      ledger.pairwiseDebts,
      `${contextLabel}/pairwise`
    );

    // 7. Simplified transfers bounded by N - 1
    if (memberCount > 0) {
      assert.ok(
        ledger.simplifiedDebts.length <= Math.max(0, memberCount - 1),
        `[${contextLabel}] simplifiedDebts count ${ledger.simplifiedDebts.length} > N-1`
      );
    }
  }

  public static createSeededRng(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
      state = (1664525 * state + 1013904223) >>> 0;
      return state / 0x100000000;
    };
  }
}

describe('Splitwise Group Pool — Validation & OWASP A04 Security Guards', () => {
  const members = ['me', 'rahul', 'priya', 'amit'];

  it('rejects invalid pool transactions (zero, negative, oversized, bad date, outsider, reserved POOL ID)', () => {
    assert.throws(() =>
      SplitwiseCalculationEngine.validatePoolTransaction(
        new SplitPoolTransactionModel('p1', 'g1', 'me', 'CONTRIBUTION', 0, 'UPI', '2026-12-17'),
        members
      )
    );
    assert.throws(() =>
      SplitwiseCalculationEngine.validatePoolTransaction(
        new SplitPoolTransactionModel('p2', 'g1', 'me', 'CONTRIBUTION', -100, 'UPI', '2026-12-17'),
        members
      )
    );
    assert.throws(() =>
      SplitwiseCalculationEngine.validatePoolTransaction(
        new SplitPoolTransactionModel(
          'p3',
          'g1',
          'stranger',
          'CONTRIBUTION',
          50000,
          'UPI',
          '2026-12-17'
        ),
        members
      )
    );
    assert.throws(() =>
      SplitwiseCalculationEngine.validatePoolTransaction(
        new SplitPoolTransactionModel(
          'p4',
          'g1',
          SplitwiseCalculationEngine.POOL_PAYER_ID,
          'CONTRIBUTION',
          50000,
          'UPI',
          '2026-12-17'
        ),
        members
      )
    );
    assert.throws(() =>
      SplitwiseCalculationEngine.validatePoolTransaction(
        new SplitPoolTransactionModel('p5', 'g1', 'me', 'CONTRIBUTION', 50000, 'UPI', '2026-02-30'),
        members
      )
    );
  });

  it('strictly prevents pool overdrafts on pure pool spend, hybrid spend, and pool refunds', () => {
    const availablePoolMinor = 400000; // ₹4,000

    // Pure pool spend exceeding ₹4,000 must throw
    assert.throws(() =>
      PoolTestHarness.makeExpense({
        id: 'e-over',
        groupId: 'g1',
        title: 'Overdraft Hotel',
        totalMajor: 4000.01,
        payerId: SplitwiseCalculationEngine.POOL_PAYER_ID,
        participants: members.map((personId) => ({ personId })),
        allowedMemberIds: members,
        availablePoolMinor,
      })
    );

    // Hybrid spend where pool part exceeds ₹4,000 must throw
    assert.throws(() =>
      PoolTestHarness.makeExpense({
        id: 'e-hybrid-over',
        groupId: 'g1',
        title: 'Hybrid Overdraft',
        totalMajor: 5500,
        payers: [
          { personId: SplitwiseCalculationEngine.POOL_PAYER_ID, amountMajor: 4500 },
          { personId: 'rahul', amountMajor: 1000 },
        ],
        participants: members.map((personId) => ({ personId })),
        allowedMemberIds: members,
        availablePoolMinor,
      })
    );

    // Exact pool capacity ₹4,000 + ₹1,500 personal succeeds!
    const validHybrid = PoolTestHarness.makeExpense({
      id: 'e-hybrid-ok',
      groupId: 'g1',
      title: 'Hybrid Exact Capacity',
      totalMajor: 5500,
      payers: [
        { personId: SplitwiseCalculationEngine.POOL_PAYER_ID, amountMajor: 4000 },
        { personId: 'rahul', amountMajor: 1500 },
      ],
      participants: members.map((personId) => ({ personId })),
      allowedMemberIds: members,
      availablePoolMinor,
    });
    assert.equal(SplitwiseCalculationEngine.getExpensePoolAmountMinor(validHybrid), 400000);

    // Refund exceeding ₹4,000 must throw
    assert.throws(() =>
      SplitwiseCalculationEngine.validatePoolTransaction(
        new SplitPoolTransactionModel('ref-over', 'g1', 'rahul', 'REFUND', 400001, 'UPI', '2026-12-17'),
        members,
        availablePoolMinor
      )
    );
  });

  it('forbids reserved __POOL__ ID as an expense participant or settlement endpoint', () => {
    assert.throws(() =>
      PoolTestHarness.makeExpense({
        id: 'e-bad-part',
        groupId: 'g1',
        title: 'Bad Participant',
        totalMajor: 1000,
        payerId: 'me',
        participants: [
          { personId: 'me' },
          { personId: SplitwiseCalculationEngine.POOL_PAYER_ID },
        ],
        allowedMemberIds: members,
      })
    );

    assert.throws(() =>
      SplitwiseCalculationEngine.validateSettlement(
        new SplitSettlementModel('s1', 'g1', 'me', SplitwiseCalculationEngine.POOL_PAYER_ID, 1000),
        members
      )
    );

    assert.throws(() =>
      SplitwiseCalculationEngine.validateSettlement(
        new SplitSettlementModel('s2', 'g1', SplitwiseCalculationEngine.POOL_PAYER_ID, 'me', 1000),
        members
      )
    );
  });
});

describe('Splitwise Group Pool — Hand-Verified Real-World Scenarios', () => {
  it('Scenario 1: Equal pool collection + full spend from pool equally settles everyone to exact ₹0', () => {
    const members = ['me', 'rahul', 'priya', 'amit'];
    const group = new SplitGroupModel('trip-1', 'Weekend Trek', 'TRIP', '🏔️', members);

    // Everyone adds ₹5,000 -> ₹20,000 pool held by 'me'
    const poolTxs = members.map(
      (id, idx) =>
        new SplitPoolTransactionModel(`c-${idx}`, group.id, id, 'CONTRIBUTION', 500000, 'UPI', '2026-12-10')
    );

    // Spend all ₹20,000 from pool across 2 equal expenses
    const exp1 = PoolTestHarness.makeExpense({
      id: 'e1',
      groupId: group.id,
      title: 'Camp Stay',
      totalMajor: 12000,
      payerId: SplitwiseCalculationEngine.POOL_PAYER_ID,
      participants: members.map((personId) => ({ personId })),
    });
    const exp2 = PoolTestHarness.makeExpense({
      id: 'e2',
      groupId: group.id,
      title: 'Transport & Meals',
      totalMajor: 8000,
      payerId: SplitwiseCalculationEngine.POOL_PAYER_ID,
      participants: members.map((personId) => ({ personId })),
    });

    const ledger = SplitwiseCalculationEngine.computeGroupLedger(group, [exp1, exp2], [], poolTxs);
    PoolTestHarness.assertPoolLedgerInvariants(ledger, 4, 'scenario-1');

    assert.equal(ledger.totalSpentMinor, 2000000);
    assert.equal(ledger.poolSummary.totalCollectedMinor, 2000000);
    assert.equal(ledger.poolSummary.totalSpentFromPoolMinor, 2000000);
    assert.equal(ledger.poolSummary.remainingMinor, 0);
    assert.equal(ledger.isAllSettled, true);
    assert.equal(ledger.activeDebts.length, 0);
    ledger.memberSummaries.forEach((m) => assert.equal(m.netBalanceMinor, 0));
  });

  it('Scenario 2: Partial pool spend leaves ₹4,000 surplus, custodian owes ₹3,000, and auto-distribute clears everyone to ₹0', () => {
    const members = ['me', 'rahul', 'priya', 'amit'];
    const group = new SplitGroupModel('trip-2', 'Goa Pool Trip', 'TRIP', '🏖️', members);

    const poolTxs = members.map(
      (id, idx) =>
        new SplitPoolTransactionModel(`c-${idx}`, group.id, id, 'CONTRIBUTION', 500000, 'UPI', '2026-12-10')
    );

    // Spend ₹16,000 from pool equally (₹4,000 each) -> ₹4,000 left in pool held by 'me'
    const exp = PoolTestHarness.makeExpense({
      id: 'e1',
      groupId: group.id,
      title: 'Villa & Food',
      totalMajor: 16000,
      payerId: SplitwiseCalculationEngine.POOL_PAYER_ID,
      participants: members.map((personId) => ({ personId })),
    });

    const ledger = SplitwiseCalculationEngine.computeGroupLedger(group, [exp], [], poolTxs);
    PoolTestHarness.assertPoolLedgerInvariants(ledger, 4, 'scenario-2-before-dist');

    assert.equal(ledger.poolSummary.remainingMinor, 400000);
    assert.equal(ledger.memberSummaries.find((m) => m.personId === 'me')?.poolCashHeldMinor, 400000);
    assert.equal(ledger.memberSummaries.find((m) => m.personId === 'me')?.netBalanceMinor, -300000);
    assert.equal(ledger.memberSummaries.find((m) => m.personId === 'rahul')?.netBalanceMinor, 100000);
    assert.equal(ledger.memberSummaries.find((m) => m.personId === 'priya')?.netBalanceMinor, 100000);
    assert.equal(ledger.memberSummaries.find((m) => m.personId === 'amit')?.netBalanceMinor, 100000);

    // Auto-distribute leftover ₹4,000 pool
    const plan = SplitwiseCalculationEngine.computePoolDistributionPlan(group, [exp], [], poolTxs);
    assert.equal(plan.length, 4);
    assert.equal(plan.reduce((s, p) => s + p.amountMinor, 0), 400000);
    plan.forEach((p) => assert.equal(p.amountMinor, 100000));

    const refundTxs = plan.map(
      (p, i) =>
        new SplitPoolTransactionModel(
          `ref-${i}`,
          group.id,
          p.personId,
          'REFUND',
          p.amountMinor,
          'UPI',
          '2026-12-14'
        )
    );
    const closedLedger = SplitwiseCalculationEngine.computeGroupLedger(
      group,
      [exp],
      [],
      [...poolTxs, ...refundTxs]
    );
    PoolTestHarness.assertPoolLedgerInvariants(closedLedger, 4, 'scenario-2-after-dist');

    assert.equal(closedLedger.poolSummary.remainingMinor, 0);
    assert.equal(closedLedger.poolSummary.totalRefundedMinor, 400000);
    assert.equal(closedLedger.isAllSettled, true);
    assert.equal(closedLedger.activeDebts.length, 0);
  });

  it('Scenario 3: Unequal pool contributions + selective exclusions across EQUAL, EXACT, PERCENTAGE, SHARES', () => {
    const members = ['me', 'rahul', 'priya', 'amit'];
    const group = new SplitGroupModel('trip-3', 'Mixed Pool Group', 'DAILY', '🛒', members);

    // Unequal contributions: me ₹8,000, rahul ₹6,000, priya ₹4,000, amit ₹0 -> Pool = ₹18,000
    const poolTxs = [
      new SplitPoolTransactionModel('c1', group.id, 'me', 'CONTRIBUTION', 800000, 'UPI', '2026-12-01'),
      new SplitPoolTransactionModel('c2', group.id, 'rahul', 'CONTRIBUTION', 600000, 'UPI', '2026-12-01'),
      new SplitPoolTransactionModel('c3', group.id, 'priya', 'CONTRIBUTION', 400000, 'UPI', '2026-12-01'),
    ];

    const expenses = [
      // 1. EQUAL ₹8,000 from pool among all 4 (₹2,000 each)
      PoolTestHarness.makeExpense({
        id: 'e1',
        groupId: group.id,
        title: 'Monthly Groceries',
        totalMajor: 8000,
        splitMode: 'EQUAL',
        payerId: SplitwiseCalculationEngine.POOL_PAYER_ID,
        participants: members.map((personId) => ({ personId })),
      }),
      // 2. EXACT ₹3,000 from pool ONLY for rahul(1800) & amit(1200)
      PoolTestHarness.makeExpense({
        id: 'e2',
        groupId: group.id,
        title: 'Special Items',
        totalMajor: 3000,
        splitMode: 'EXACT',
        payerId: SplitwiseCalculationEngine.POOL_PAYER_ID,
        participants: [
          { personId: 'rahul', shareInput: 1800 },
          { personId: 'amit', shareInput: 1200 },
        ],
      }),
      // 3. PERCENTAGE ₹4,000 from pool: me 50%(2000), priya 25%(1000), amit 25%(1000)
      PoolTestHarness.makeExpense({
        id: 'e3',
        groupId: group.id,
        title: 'Electricity & WiFi',
        totalMajor: 4000,
        splitMode: 'PERCENTAGE',
        payerId: SplitwiseCalculationEngine.POOL_PAYER_ID,
        participants: [
          { personId: 'me', shareInput: 50 },
          { personId: 'priya', shareInput: 25 },
          { personId: 'amit', shareInput: 25 },
        ],
      }),
      // 4. SHARES ₹1,500 from pool: me(2 -> 1000), rahul(1 -> 500)
      PoolTestHarness.makeExpense({
        id: 'e4',
        groupId: group.id,
        title: 'Water Cans',
        totalMajor: 1500,
        splitMode: 'SHARES',
        payerId: SplitwiseCalculationEngine.POOL_PAYER_ID,
        participants: [
          { personId: 'me', shareInput: 2 },
          { personId: 'rahul', shareInput: 1 },
        ],
      }),
    ];

    // Hand-calculated verification:
    // Pool collected = 18,000; Pool spent = 8,000 + 3,000 + 4,000 + 1,500 = 16,500; Pool remaining = 1,500 (held by 'me')
    // Shares:
    //   me:    2000 + 2000 + 1000 = 5000 -> contrib 8000 - share 5000 - held 1500 = +1500
    //   rahul: 2000 + 1800 + 500  = 4300 -> contrib 6000 - share 4300 = +1700
    //   priya: 2000 + 1000        = 3000 -> contrib 4000 - share 3000 = +1000
    //   amit:  2000 + 1200 + 1000 = 4200 -> contrib 0    - share 4200 = -4200
    // Sum: +1500 + 1700 + 1000 - 4200 = 0!
    const ledger = SplitwiseCalculationEngine.computeGroupLedger(group, expenses, [], poolTxs);
    PoolTestHarness.assertPoolLedgerInvariants(ledger, 4, 'scenario-3');

    assert.equal(ledger.poolSummary.remainingMinor, 150000);
    assert.equal(ledger.memberSummaries.find((m) => m.personId === 'me')?.netBalanceMinor, 150000);
    assert.equal(ledger.memberSummaries.find((m) => m.personId === 'rahul')?.netBalanceMinor, 170000);
    assert.equal(ledger.memberSummaries.find((m) => m.personId === 'priya')?.netBalanceMinor, 100000);
    assert.equal(ledger.memberSummaries.find((m) => m.personId === 'amit')?.netBalanceMinor, -420000);
  });

  it('Scenario 4: Hybrid (Pool + Custodian Personal & Pool + Member Personal) + separate personal expense matches Simplified AND Pairwise', () => {
    const members = ['me', 'rahul', 'priya', 'amit'];
    const group = new SplitGroupModel('trip-4', 'Hybrid Pay Trip', 'TRIP', '🚗', members, undefined, false);

    // Pool: ₹2,500 each = ₹10,000 (custodian 'me')
    const poolTxs = members.map(
      (id, i) =>
        new SplitPoolTransactionModel(`c-${i}`, group.id, id, 'CONTRIBUTION', 250000, 'CASH', '2026-12-01')
    );

    const expenses = [
      // Hybrid 1: Pool ₹6,000 + Custodian('me') personal ₹2,000 = ₹8,000 split equally (₹2,000 each)
      PoolTestHarness.makeExpense({
        id: 'e1',
        groupId: group.id,
        title: 'Resort Check-in',
        totalMajor: 8000,
        payers: [
          { personId: SplitwiseCalculationEngine.POOL_PAYER_ID, amountMajor: 6000 },
          { personId: 'me', amountMajor: 2000 },
        ],
        participants: members.map((personId) => ({ personId })),
      }),
      // Hybrid 2: Remaining Pool ₹4,000 + Rahul personal ₹2,000 = ₹6,000 split equally (₹1,500 each)
      PoolTestHarness.makeExpense({
        id: 'e2',
        groupId: group.id,
        title: 'Dinner & Drinks',
        totalMajor: 6000,
        payers: [
          { personId: SplitwiseCalculationEngine.POOL_PAYER_ID, amountMajor: 4000 },
          { personId: 'rahul', amountMajor: 2000 },
        ],
        participants: members.map((personId) => ({ personId })),
      }),
      // Personal expense: Priya pays ₹2,000 ONLY for priya & amit (₹1,000 each)
      PoolTestHarness.makeExpense({
        id: 'e3',
        groupId: group.id,
        title: 'Souvenirs',
        totalMajor: 2000,
        payerId: 'priya',
        participants: [{ personId: 'priya' }, { personId: 'amit' }],
      }),
    ];

    // Hand check:
    // Pool collected = 10,000; Pool spent = 6,000 + 4,000 = 10,000; Pool remaining = 0
    // me:    contrib 2500 + paid 2000 - share(2000+1500=3500) = +1000
    // rahul: contrib 2500 + paid 2000 - share(2000+1500=3500) = +1000
    // priya: contrib 2500 + paid 2000 - share(2000+1500+1000=4500) = 0
    // amit:  contrib 2500 + paid 0    - share(2000+1500+1000=4500) = -2000
    const ledger = SplitwiseCalculationEngine.computeGroupLedger(group, expenses, [], poolTxs);
    PoolTestHarness.assertPoolLedgerInvariants(ledger, 4, 'scenario-4');

    assert.equal(ledger.poolSummary.remainingMinor, 0);
    assert.equal(ledger.memberSummaries.find((m) => m.personId === 'me')?.netBalanceMinor, 100000);
    assert.equal(ledger.memberSummaries.find((m) => m.personId === 'rahul')?.netBalanceMinor, 100000);
    assert.equal(ledger.memberSummaries.find((m) => m.personId === 'priya')?.netBalanceMinor, 0);
    assert.equal(ledger.memberSummaries.find((m) => m.personId === 'amit')?.netBalanceMinor, -200000);
  });

  it('Scenario 5: Mid-trip top-up, early member exit refund, and custodian handoff preserve exact balances', () => {
    const members = ['me', 'rahul', 'priya'];
    const group = new SplitGroupModel('trip-5', 'Custodian Handoff', 'TRIP', '✈️', members);

    // Initial ₹5,000 each -> ₹15,000 held by 'me'
    const poolTxs: SplitPoolTransactionModel[] = [
      new SplitPoolTransactionModel('c1', group.id, 'me', 'CONTRIBUTION', 500000, 'UPI', '2026-12-01'),
      new SplitPoolTransactionModel('c2', group.id, 'rahul', 'CONTRIBUTION', 500000, 'UPI', '2026-12-01'),
      new SplitPoolTransactionModel('c3', group.id, 'priya', 'CONTRIBUTION', 500000, 'UPI', '2026-12-01'),
    ];

    // Spend ₹6,000 equally (₹2,000 each) -> ₹9,000 left in pool
    const exp1 = PoolTestHarness.makeExpense({
      id: 'e1',
      groupId: group.id,
      title: 'Day 1',
      totalMajor: 6000,
      payerId: SplitwiseCalculationEngine.POOL_PAYER_ID,
      participants: members.map((personId) => ({ personId })),
    });

    // Priya leaves early: gets her remaining ₹3,000 refunded from pool -> ₹6,000 left
    poolTxs.push(
      new SplitPoolTransactionModel('ref-priya', group.id, 'priya', 'REFUND', 300000, 'UPI', '2026-12-02')
    );

    // Mid-trip top-up: Rahul adds ₹2,000 -> ₹8,000 left in pool
    poolTxs.push(
      new SplitPoolTransactionModel('top-rahul', group.id, 'rahul', 'CONTRIBUTION', 200000, 'UPI', '2026-12-03')
    );

    const beforeHandoff = SplitwiseCalculationEngine.computeGroupLedger(group, [exp1], [], poolTxs);
    PoolTestHarness.assertPoolLedgerInvariants(beforeHandoff, 3, 'scenario-5-before-handoff');
    assert.equal(beforeHandoff.poolSummary.remainingMinor, 800000);
    // Priya: 5000 - 3000 - 2000 = 0 (settled completely!)
    assert.equal(beforeHandoff.memberSummaries.find((m) => m.personId === 'priya')?.netBalanceMinor, 0);
    // Rahul: 5000 + 2000 - 2000 = +5000
    assert.equal(beforeHandoff.memberSummaries.find((m) => m.personId === 'rahul')?.netBalanceMinor, 500000);
    // Me (custodian holding 8000): 5000 - 2000 - 8000 = -5000
    assert.equal(beforeHandoff.memberSummaries.find((m) => m.personId === 'me')?.netBalanceMinor, -500000);

    // Hand off the ₹8,000 physical pool cash from 'me' to 'rahul'!
    group.poolCustodianId = 'rahul';
    const afterHandoff = SplitwiseCalculationEngine.computeGroupLedger(group, [exp1], [], poolTxs);
    PoolTestHarness.assertPoolLedgerInvariants(afterHandoff, 3, 'scenario-5-after-handoff');
    assert.equal(afterHandoff.poolSummary.custodianId, 'rahul');
    assert.equal(afterHandoff.memberSummaries.find((m) => m.personId === 'priya')?.netBalanceMinor, 0);
    // Now 'me' is owed +3000 (put 5000, share 2000, holds 0), and 'rahul' owes -3000 (put 7000, share 2000, holds 8000)!
    assert.equal(afterHandoff.memberSummaries.find((m) => m.personId === 'me')?.netBalanceMinor, 300000);
    assert.equal(afterHandoff.memberSummaries.find((m) => m.personId === 'rahul')?.netBalanceMinor, -300000);
  });

  it('Scenario 6: Global Overview tracks totalPoolCashHeldByMeMinor & expense impact flags pool payments cleanly', () => {
    const trip = new SplitGroupModel('g-pool', 'Pool Trip', 'TRIP', '✈️', ['me', 'alex']);
    const daily = new SplitGroupModel('g-daily', 'Daily Flat', 'DAILY', '🛒', ['me', 'alex']);

    const poolTxs = [
      new SplitPoolTransactionModel('c1', trip.id, 'me', 'CONTRIBUTION', 300000, 'UPI', '2026-12-10'),
      new SplitPoolTransactionModel('c2', trip.id, 'alex', 'CONTRIBUTION', 300000, 'UPI', '2026-12-10'),
    ];
    const expPool = PoolTestHarness.makeExpense({
      id: 'ep1',
      groupId: trip.id,
      title: 'Pool Ferry',
      totalMajor: 2000,
      payerId: SplitwiseCalculationEngine.POOL_PAYER_ID,
      participants: [{ personId: 'me' }, { personId: 'alex' }],
    });
    const expDaily = PoolTestHarness.makeExpense({
      id: 'ed1',
      groupId: daily.id,
      title: 'Groceries',
      totalMajor: 1000,
      payerId: 'me',
      participants: [{ personId: 'me' }, { personId: 'alex' }],
    });

    const impact = SplitwiseCalculationEngine.computeExpenseImpactForUser(expPool, 'me');
    assert.equal(impact.isFullyPoolPaid, true);
    assert.equal(impact.poolPaidMinor, 200000);
    assert.equal(impact.owedMinor, 100000);

    // In Pool Trip: remaining = ₹4,000 held by 'me'; me owes alex ₹2,000
    // In Daily Flat: alex owes me ₹500
    // Net with Alex across both groups: -₹2,000 + ₹500 = -₹1,500 (I owe Alex ₹1,500, while holding ₹4,000 pool cash)
    const overview = SplitwiseCalculationEngine.computeGlobalOverview(
      [trip, daily],
      [expPool, expDaily],
      [],
      'me',
      poolTxs
    );
    assert.equal(overview.totalPoolCashHeldByMeMinor, 400000);
    assert.equal(overview.totalIOweMinor, 150000);
    assert.equal(overview.totalOwedToMeMinor, 0);
    assert.equal(overview.netBalanceMinor, -150000);
  });
});

describe('Splitwise Group Pool — 500 Randomized Property-Based Financial Fuzz Tests', () => {
  it('enforces all 12 financial, pool capacity, distribution, and settlement invariants across 500 randomized trials', () => {
    const rng = PoolTestHarness.createSeededRng(20261218);
    const modes: SplitMode[] = ['EQUAL', 'EXACT', 'PERCENTAGE', 'SHARES'];

    for (let trial = 0; trial < 500; trial++) {
      const memberCount = 2 + Math.floor(rng() * 9); // 2..10 members
      const memberIds = Array.from({ length: memberCount }, (_, idx) =>
        idx === 0 ? 'me' : `m${idx}`
      );
      const custodianId = memberIds[Math.floor(rng() * memberCount)];
      const group = new SplitGroupModel(
        `pool-fuzz-${trial}`,
        `Pool Fuzz ${trial}`,
        trial % 2 === 0 ? 'TRIP' : 'DAILY',
        '🧪',
        memberIds,
        undefined,
        trial % 2 === 0,
        undefined,
        undefined,
        false,
        undefined,
        undefined,
        custodianId
      );

      const poolTxs: SplitPoolTransactionModel[] = [];
      let livePoolRemaining = 0;

      // 1..12 random pool contributions
      const contribCount = 1 + Math.floor(rng() * 12);
      for (let c = 0; c < contribCount; c++) {
        const contributor = memberIds[Math.floor(rng() * memberCount)];
        const amt = 100 + Math.floor(rng() * 300000); // ₹1.00 .. ₹3,000.00
        const tx = new SplitPoolTransactionModel(
          `c-${trial}-${c}`,
          group.id,
          contributor,
          'CONTRIBUTION',
          amt,
          'UPI',
          '2026-12-10'
        );
        SplitwiseCalculationEngine.validatePoolTransaction(tx, memberIds);
        poolTxs.push(tx);
        livePoolRemaining += amt;
      }

      // 1..20 random expenses: pure Pool, Hybrid (Pool + 1..2 personal), or Personal
      const expenseCount = 1 + Math.floor(rng() * 20);
      const expenses: SplitExpenseModel[] = [];

      for (let eIdx = 0; eIdx < expenseCount; eIdx++) {
        const mode = modes[Math.floor(rng() * modes.length)];
        const totalMinor = 1 + Math.floor(rng() * 400000);
        const roll = rng();

        let payers: SplitPayerEntry[] = [];
        if (roll < 0.45 && livePoolRemaining > 0) {
          // Pure pool if totalMinor <= livePoolRemaining, otherwise hybrid with full/partial pool
          if (totalMinor <= livePoolRemaining) {
            payers = [new SplitPayerEntry(SplitwiseCalculationEngine.POOL_PAYER_ID, totalMinor)];
            livePoolRemaining -= totalMinor;
          } else {
            const poolPart = 1 + Math.floor(rng() * livePoolRemaining);
            const personalPayer = memberIds[Math.floor(rng() * memberCount)];
            payers = [
              new SplitPayerEntry(SplitwiseCalculationEngine.POOL_PAYER_ID, poolPart),
              new SplitPayerEntry(personalPayer, totalMinor - poolPart),
            ];
            livePoolRemaining -= poolPart;
          }
        } else if (roll < 0.7 && livePoolRemaining > 1 && totalMinor > 1) {
          // Explicit Hybrid: Pool + 1..2 personal payers
          const maxPoolUse = Math.min(livePoolRemaining, totalMinor - 1);
          const poolPart = 1 + Math.floor(rng() * maxPoolUse);
          const remaining = totalMinor - poolPart;
          const p1 = memberIds[Math.floor(rng() * memberCount)];
          payers = [
            new SplitPayerEntry(SplitwiseCalculationEngine.POOL_PAYER_ID, poolPart),
            new SplitPayerEntry(p1, remaining),
          ];
          livePoolRemaining -= poolPart;
        } else {
          // Pure personal (1..2 payers)
          const pCount = Math.min(memberCount, 1 + Math.floor(rng() * 2));
          const chosen = [...memberIds].sort(() => rng() - 0.5).slice(0, pCount);
          let rem = totalMinor;
          for (let p = 0; p < chosen.length; p++) {
            const part = p === chosen.length - 1 ? rem : Math.floor(rng() * (rem + 1));
            rem -= part;
            payers.push(new SplitPayerEntry(chosen[p], part));
          }
        }

        const validatedPayers = SplitwiseCalculationEngine.validatePayers(totalMinor, payers);

        // Random subset of 1..memberCount participants
        const pCount = 1 + Math.floor(rng() * memberCount);
        const involved = [...memberIds].sort(() => rng() - 0.5).slice(0, pCount);

        let shareInputs: Array<{ personId: string; shareInput: number }> = [];
        if (mode === 'EQUAL') {
          shareInputs = involved.map((personId) => ({ personId, shareInput: 1 }));
        } else if (mode === 'EXACT') {
          let rem = totalMinor;
          shareInputs = involved.map((personId, idx) => {
            if (idx === involved.length - 1) return { personId, shareInput: rem };
            const slice = Math.floor(rng() * (rem + 1));
            rem -= slice;
            return { personId, shareInput: slice };
          });
        } else if (mode === 'PERCENTAGE') {
          let remBp = 10000;
          shareInputs = involved.map((personId, idx) => {
            if (idx === involved.length - 1) return { personId, shareInput: remBp / 100 };
            const sliceBp = Math.floor(rng() * (remBp + 1));
            remBp -= sliceBp;
            return { personId, shareInput: sliceBp / 100 };
          });
        } else {
          shareInputs = involved.map((personId) => ({
            personId,
            shareInput: 1 + Math.floor(rng() * 5),
          }));
        }

        const participants = SplitwiseCalculationEngine.computeParticipantShares(
          totalMinor,
          mode,
          shareInputs
        );
        const exp = new SplitExpenseModel(
          `e-${trial}-${eIdx}`,
          group.id,
          `Item ${eIdx}`,
          'FOOD',
          totalMinor,
          mode,
          validatedPayers,
          participants,
          '2026-12-12'
        );
        const poolUsedByExp = SplitwiseCalculationEngine.getExpensePoolAmountMinor(exp);
        SplitwiseCalculationEngine.validateExpense(exp, memberIds, livePoolRemaining + poolUsedByExp);
        expenses.push(exp);
      }

      // 0..3 random partial pool refunds within livePoolRemaining
      const refundCount = Math.floor(rng() * 4);
      for (let r = 0; r < refundCount && livePoolRemaining > 0; r++) {
        const recipient = memberIds[Math.floor(rng() * memberCount)];
        const refundAmt = 1 + Math.floor(rng() * Math.max(1, Math.floor(livePoolRemaining / 2)));
        const refTx = new SplitPoolTransactionModel(
          `r-${trial}-${r}`,
          group.id,
          recipient,
          'REFUND',
          refundAmt,
          'CASH',
          '2026-12-15'
        );
        SplitwiseCalculationEngine.validatePoolTransaction(refTx, memberIds, livePoolRemaining);
        poolTxs.push(refTx);
        livePoolRemaining -= refundAmt;
      }

      // 0..3 random direct settlements
      const settlements: SplitSettlementModel[] = [];
      const settleCount = Math.floor(rng() * 4);
      for (let s = 0; s < settleCount; s++) {
        const fromIdx = Math.floor(rng() * memberCount);
        let toIdx = Math.floor(rng() * memberCount);
        if (toIdx === fromIdx) toIdx = (toIdx + 1) % memberCount;
        const amt = 1 + Math.floor(rng() * 40000);
        const st = new SplitSettlementModel(
          `s-${trial}-${s}`,
          group.id,
          memberIds[fromIdx],
          memberIds[toIdx],
          amt,
          'UPI'
        );
        SplitwiseCalculationEngine.validateSettlement(st, memberIds);
        settlements.push(st);
      }

      // Assert invariants mid-trip
      const ledger = SplitwiseCalculationEngine.computeGroupLedger(
        group,
        expenses,
        settlements,
        poolTxs
      );
      assert.equal(ledger.poolSummary.remainingMinor, livePoolRemaining);
      PoolTestHarness.assertPoolLedgerInvariants(ledger, memberCount, `pool-fuzz-${trial}`);

      // Execute auto-distribution of any remaining pool cash -> PoolRemaining MUST become 0
      const distPlan = SplitwiseCalculationEngine.computePoolDistributionPlan(
        group,
        expenses,
        settlements,
        poolTxs
      );
      const distSum = distPlan.reduce((s, p) => s + p.amountMinor, 0);
      assert.equal(distSum, livePoolRemaining, `[pool-fuzz-${trial}] distribution sum mismatch`);

      const distTxs = distPlan.map(
        (d, idx) =>
          new SplitPoolTransactionModel(
            `dist-${trial}-${idx}`,
            group.id,
            d.personId,
            'REFUND',
            d.amountMinor,
            'UPI',
            '2026-12-17'
          )
      );
      const afterDistLedger = SplitwiseCalculationEngine.computeGroupLedger(
        group,
        expenses,
        settlements,
        [...poolTxs, ...distTxs]
      );
      assert.equal(afterDistLedger.poolSummary.remainingMinor, 0);
      PoolTestHarness.assertPoolLedgerInvariants(
        afterDistLedger,
        memberCount,
        `pool-fuzz-${trial}-after-dist`
      );

      // Execute remaining simplified debts as settlements -> 100% settled!
      const finalSettlements = [
        ...settlements,
        ...afterDistLedger.simplifiedDebts.map(
          (d, idx) =>
            new SplitSettlementModel(
              `fin-${trial}-${idx}`,
              group.id,
              d.fromPersonId,
              d.toPersonId,
              d.amountMinor,
              'UPI'
            )
        ),
      ];
      const finalLedger = SplitwiseCalculationEngine.computeGroupLedger(
        group,
        expenses,
        finalSettlements,
        [...poolTxs, ...distTxs]
      );
      assert.equal(finalLedger.isAllSettled, true);
      assert.equal(finalLedger.outstandingMinor, 0);
      assert.equal(finalLedger.poolSummary.remainingMinor, 0);
      PoolTestHarness.assertPoolLedgerInvariants(
        finalLedger,
        memberCount,
        `pool-fuzz-${trial}-final`
      );
    }
  });
});
