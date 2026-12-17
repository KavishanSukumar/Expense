import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SplitGroupModel,
  SplitPayerEntry,
  SplitExpenseModel,
  SplitSettlementModel,
  SplitMode,
  DebtTransfer,
  GroupLedgerResult,
} from '../src/types/splitwise';
import { SplitwiseCalculationEngine } from '../src/services/SplitwiseCalculationEngine';

class SplitwiseTestHarness {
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
  }): SplitExpenseModel {
    const totalMinor = SplitwiseCalculationEngine.toMinorUnits(params.totalMajor);
    const splitMode: SplitMode = params.splitMode || 'EQUAL';

    const payerEntries = params.payers
      ? params.payers.map(
          (p) => new SplitPayerEntry(p.personId, SplitwiseCalculationEngine.toMinorUnits(p.amountMajor))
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
    SplitwiseCalculationEngine.validateExpense(exp);
    return exp;
  }

  public static assertLedgerInvariants(
    ledger: GroupLedgerResult,
    memberCount: number,
    contextLabel: string
  ): void {
    // 1. Conservation of money: sum of all member net balances MUST be strictly 0
    const netSum = ledger.memberSummaries.reduce((sum, m) => sum + m.netBalanceMinor, 0);
    assert.equal(netSum, 0, `[${contextLabel}] Conservation failed: sum(netBalances)=${netSum}`);

    // 2. Sum of totalPaid MUST equal sum of totalShare (both equal totalSpentMinor)
    const totalPaid = ledger.memberSummaries.reduce((sum, m) => sum + m.totalPaidMinor, 0);
    const totalShare = ledger.memberSummaries.reduce((sum, m) => sum + m.totalShareMinor, 0);
    assert.equal(totalPaid, ledger.totalSpentMinor, `[${contextLabel}] totalPaid != totalSpent`);
    assert.equal(totalShare, ledger.totalSpentMinor, `[${contextLabel}] totalShare != totalSpent`);

    // 3. Simplified transfers MUST resolve every member's balance to exact 0
    SplitwiseTestHarness.assertTransfersResolveBalances(
      ledger.memberSummaries,
      ledger.simplifiedDebts,
      `${contextLabel}/simplified`
    );

    // 4. Pairwise transfers MUST ALSO resolve every member's balance to exact 0
    SplitwiseTestHarness.assertTransfersResolveBalances(
      ledger.memberSummaries,
      ledger.pairwiseDebts,
      `${contextLabel}/pairwise`
    );

    // 5. Minimum cash flow bound: simplified debts never exceed memberCount - 1
    if (memberCount > 0) {
      assert.ok(
        ledger.simplifiedDebts.length <= Math.max(0, memberCount - 1),
        `[${contextLabel}] simplifiedDebts count ${ledger.simplifiedDebts.length} exceeded N-1`
      );
    }

    // 6. Every transfer is strictly positive and never self-directed
    for (const d of [...ledger.simplifiedDebts, ...ledger.pairwiseDebts]) {
      assert.ok(d.amountMinor > 0, `[${contextLabel}] non-positive debt transfer ${d.amountMinor}`);
      assert.notEqual(d.fromPersonId, d.toPersonId, `[${contextLabel}] self-debt detected`);
    }
  }

  public static assertTransfersResolveBalances(
    summaries: Array<{ personId: string; netBalanceMinor: number }>,
    transfers: DebtTransfer[],
    label: string
  ): void {
    const residual = new Map<string, number>();
    summaries.forEach((s) => residual.set(s.personId, s.netBalanceMinor));

    for (const t of transfers) {
      // When fromPerson pays toPerson amountMinor:
      // fromPerson's debt shrinks (+amountMinor); toPerson's credit shrinks (-amountMinor)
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

  public static createSeededRng(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
      state = (1664525 * state + 1013904223) >>> 0;
      return state / 0x100000000;
    };
  }
}

describe('SplitwiseCalculationEngine — Currency Minor Units & Precision', () => {
  it('eliminates IEEE-754 floating point traps cleanly', () => {
    const a = SplitwiseCalculationEngine.toMinorUnits(0.1);
    const b = SplitwiseCalculationEngine.toMinorUnits(0.2);
    assert.equal(a + b, 30);
    assert.equal(SplitwiseCalculationEngine.fromMinorUnits(a + b), 0.3);

    assert.equal(SplitwiseCalculationEngine.toMinorUnits(19.99), 1999);
    assert.equal(SplitwiseCalculationEngine.toMinorUnits(100.01), 10001);
    assert.equal(SplitwiseCalculationEngine.toMinorUnits(9999999.99), 999999999);
    assert.equal(SplitwiseCalculationEngine.parseAmountStringToMinor('1,250.50'), 125050);
    assert.equal(SplitwiseCalculationEngine.parseAmountStringToMinor('42'), 4200);
    assert.equal(SplitwiseCalculationEngine.parseAmountStringToMinor('0.01'), 1);
  });

  it('rejects negative, NaN, Infinity, oversized, and malformed amounts', () => {
    assert.throws(() => SplitwiseCalculationEngine.toMinorUnits(-1));
    assert.throws(() => SplitwiseCalculationEngine.toMinorUnits(NaN));
    assert.throws(() => SplitwiseCalculationEngine.toMinorUnits(Infinity));
    assert.throws(() => SplitwiseCalculationEngine.toMinorUnits(10000000.01));

    assert.throws(() => SplitwiseCalculationEngine.parseAmountStringToMinor(''));
    assert.throws(() => SplitwiseCalculationEngine.parseAmountStringToMinor('-50'));
    assert.throws(() => SplitwiseCalculationEngine.parseAmountStringToMinor('12.345'));
    assert.throws(() => SplitwiseCalculationEngine.parseAmountStringToMinor('abc'));
  });
});

describe('SplitwiseCalculationEngine — All 4 Split Modes & Multi-Payer Validation', () => {
  it('EQUAL split conserves every single paisa/cent on prime & indivisible totals', () => {
    const cases: Array<{ totalMinor: number; people: string[] }> = [
      { totalMinor: 10000, people: ['alice', 'bob', 'carol'] }, // ₹100 / 3 = 33.34 + 33.33 + 33.33
      { totalMinor: 10000, people: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'] }, // ₹100 / 7
      { totalMinor: 100, people: ['a', 'b', 'c'] }, // ₹1.00 / 3
      { totalMinor: 1, people: ['a', 'b', 'c', 'd'] }, // ₹0.01 / 4
      { totalMinor: 100001, people: ['a', 'b', 'c', 'd', 'e', 'f'] }, // ₹1000.01 / 6
    ];

    for (const tc of cases) {
      const shares = SplitwiseCalculationEngine.computeParticipantShares(
        tc.totalMinor,
        'EQUAL',
        tc.people.map((personId) => ({ personId, shareInput: 1 }))
      );
      const sum = shares.reduce((s, x) => s + x.owedMinor, 0);
      assert.equal(sum, tc.totalMinor, `Sum mismatch for ${tc.totalMinor}/${tc.people.length}`);

      const minShare = Math.min(...shares.map((s) => s.owedMinor));
      const maxShare = Math.max(...shares.map((s) => s.owedMinor));
      assert.ok(maxShare - minShare <= 1, `Spread > 1 minor unit: ${minShare}..${maxShare}`);
    }
  });

  it('EXACT split accepts exact sum and rejects under/over/negative/duplicate entries', () => {
    const valid = SplitwiseCalculationEngine.computeParticipantShares(10000, 'EXACT', [
      { personId: 'me', shareInput: 4525 },
      { personId: 'bob', shareInput: 3475 },
      { personId: 'carol', shareInput: 2000 },
    ]);
    assert.equal(valid.reduce((s, p) => s + p.owedMinor, 0), 10000);
    assert.equal(valid[0].owedMinor, 4525);

    // Under-allocated by 1 paisa
    assert.throws(() =>
      SplitwiseCalculationEngine.computeParticipantShares(10000, 'EXACT', [
        { personId: 'me', shareInput: 4999 },
        { personId: 'bob', shareInput: 5000 },
      ])
    );

    // Over-allocated by 1 paisa
    assert.throws(() =>
      SplitwiseCalculationEngine.computeParticipantShares(10000, 'EXACT', [
        { personId: 'me', shareInput: 5001 },
        { personId: 'bob', shareInput: 5000 },
      ])
    );

    // Negative share
    assert.throws(() =>
      SplitwiseCalculationEngine.computeParticipantShares(10000, 'EXACT', [
        { personId: 'me', shareInput: 12000 },
        { personId: 'bob', shareInput: -2000 },
      ])
    );

    // Duplicate participant
    assert.throws(() =>
      SplitwiseCalculationEngine.computeParticipantShares(10000, 'EXACT', [
        { personId: 'me', shareInput: 5000 },
        { personId: 'me', shareInput: 5000 },
      ])
    );
  });

  it('PERCENTAGE split uses Largest Remainder Method and enforces 100.00% total', () => {
    const shares = SplitwiseCalculationEngine.computeParticipantShares(10000, 'PERCENTAGE', [
      { personId: 'a', shareInput: 33.33 },
      { personId: 'b', shareInput: 33.33 },
      { personId: 'c', shareInput: 33.34 },
    ]);
    assert.equal(shares.reduce((s, p) => s + p.owedMinor, 0), 10000);
    assert.equal(shares.find((s) => s.personId === 'a')?.owedMinor, 3333);
    assert.equal(shares.find((s) => s.personId === 'b')?.owedMinor, 3333);
    assert.equal(shares.find((s) => s.personId === 'c')?.owedMinor, 3334);

    // Odd total ₹77.77 split 50% / 30% / 20%
    const shares2 = SplitwiseCalculationEngine.computeParticipantShares(7777, 'PERCENTAGE', [
      { personId: 'a', shareInput: 50 },
      { personId: 'b', shareInput: 30 },
      { personId: 'c', shareInput: 20 },
    ]);
    assert.equal(shares2.reduce((s, p) => s + p.owedMinor, 0), 7777);

    // Rejects sum != 100%
    assert.throws(() =>
      SplitwiseCalculationEngine.computeParticipantShares(10000, 'PERCENTAGE', [
        { personId: 'a', shareInput: 50 },
        { personId: 'b', shareInput: 49.99 },
      ])
    );
  });

  it('SHARES split distributes weights proportionally with zero penny loss', () => {
    // 2:1:1 on ₹100.01 (10001 paise): exact quotas are 5000.5, 2500.25, 2500.25 -> 5001, 2500, 2500
    const shares = SplitwiseCalculationEngine.computeParticipantShares(10001, 'SHARES', [
      { personId: 'couple', shareInput: 2 },
      { personId: 'single1', shareInput: 1 },
      { personId: 'single2', shareInput: 1 },
    ]);
    assert.equal(shares.reduce((s, p) => s + p.owedMinor, 0), 10001);
    assert.equal(shares.find((s) => s.personId === 'couple')?.owedMinor, 5001);
    assert.equal(shares.find((s) => s.personId === 'single1')?.owedMinor, 2500);
    assert.equal(shares.find((s) => s.personId === 'single2')?.owedMinor, 2500);

    // Rejects 0 or negative weight
    assert.throws(() =>
      SplitwiseCalculationEngine.computeParticipantShares(10000, 'SHARES', [
        { personId: 'a', shareInput: 2 },
        { personId: 'b', shareInput: 0 },
      ])
    );
  });

  it('validates multi-payer totals and rejects mismatch or duplicates', () => {
    const valid = SplitwiseCalculationEngine.validatePayers(15000, [
      new SplitPayerEntry('me', 9000),
      new SplitPayerEntry('rahul', 6000),
    ]);
    assert.equal(valid.length, 2);

    assert.throws(() =>
      SplitwiseCalculationEngine.validatePayers(15000, [
        new SplitPayerEntry('me', 9000),
        new SplitPayerEntry('rahul', 5999),
      ])
    );

    assert.throws(() =>
      SplitwiseCalculationEngine.validatePayers(10000, [
        new SplitPayerEntry('me', 5000),
        new SplitPayerEntry('me', 5000),
      ])
    );
  });
});

describe('SplitwiseCalculationEngine — Debt Simplification, Cycles & Selective Members', () => {
  it('simplifies chain debt A -> B -> C directly to A -> C', () => {
    const group = new SplitGroupModel('g1', 'Chain Test', 'DAILY', '🛒', ['a', 'b', 'c'], undefined, true);
    // B pays ₹300 for A only -> A owes B ₹300
    const e1 = SplitwiseTestHarness.makeExpense({
      id: 'e1',
      groupId: 'g1',
      title: 'Groceries for A',
      totalMajor: 300,
      payerId: 'b',
      participants: [{ personId: 'a' }],
    });
    // C pays ₹300 for B only -> B owes C ₹300
    const e2 = SplitwiseTestHarness.makeExpense({
      id: 'e2',
      groupId: 'g1',
      title: 'Groceries for B',
      totalMajor: 300,
      payerId: 'c',
      participants: [{ personId: 'b' }],
    });

    const ledger = SplitwiseCalculationEngine.computeGroupLedger(group, [e1, e2], []);
    SplitwiseTestHarness.assertLedgerInvariants(ledger, 3, 'chain');

    // Simplified: only 1 transfer A -> C for ₹300
    assert.equal(ledger.simplifiedDebts.length, 1);
    assert.deepEqual(ledger.simplifiedDebts[0], {
      fromPersonId: 'a',
      toPersonId: 'c',
      amountMinor: 30000,
    });

    // Pairwise preserves both direct edges
    assert.equal(ledger.pairwiseDebts.length, 2);
  });

  it('cancels circular debt cycles A -> B -> C -> A to zero transfers', () => {
    const group = new SplitGroupModel('g2', 'Cycle Test', 'TRIP', '✈️', ['a', 'b', 'c'], undefined, true);
    const e1 = SplitwiseTestHarness.makeExpense({
      id: 'e1',
      groupId: 'g2',
      title: 'B buys for A',
      totalMajor: 500,
      payerId: 'b',
      participants: [{ personId: 'a' }],
    });
    const e2 = SplitwiseTestHarness.makeExpense({
      id: 'e2',
      groupId: 'g2',
      title: 'C buys for B',
      totalMajor: 500,
      payerId: 'c',
      participants: [{ personId: 'b' }],
    });
    const e3 = SplitwiseTestHarness.makeExpense({
      id: 'e3',
      groupId: 'g2',
      title: 'A buys for C',
      totalMajor: 500,
      payerId: 'a',
      participants: [{ personId: 'c' }],
    });

    const ledger = SplitwiseCalculationEngine.computeGroupLedger(group, [e1, e2, e3], []);
    SplitwiseTestHarness.assertLedgerInvariants(ledger, 3, 'cycle');
    assert.equal(ledger.simplifiedDebts.length, 0);
    assert.equal(ledger.outstandingMinor, 0);
    assert.equal(ledger.isAllSettled, true);
  });

  it('handles payer NOT included in the split (buying groceries strictly for roommates)', () => {
    const group = new SplitGroupModel('g3', 'Flatmates', 'DAILY', '🛒', ['me', 'sam', 'ria', 'dev']);
    // 'me' buys ₹600 of groceries ONLY for sam & ria (neither 'me' nor 'dev' involved)
    const exp = SplitwiseTestHarness.makeExpense({
      id: 'e1',
      groupId: 'g3',
      title: 'Special Snacks for Sam & Ria',
      totalMajor: 600,
      payerId: 'me',
      participants: [{ personId: 'sam' }, { personId: 'ria' }],
    });

    const ledger = SplitwiseCalculationEngine.computeGroupLedger(group, [exp], []);
    SplitwiseTestHarness.assertLedgerInvariants(ledger, 4, 'non-consuming-payer');

    const meSum = ledger.memberSummaries.find((m) => m.personId === 'me')!;
    const devSum = ledger.memberSummaries.find((m) => m.personId === 'dev')!;
    const samSum = ledger.memberSummaries.find((m) => m.personId === 'sam')!;
    const riaSum = ledger.memberSummaries.find((m) => m.personId === 'ria')!;

    assert.equal(meSum.netBalanceMinor, 60000);
    assert.equal(devSum.netBalanceMinor, 0);
    assert.equal(samSum.netBalanceMinor, -30000);
    assert.equal(riaSum.netBalanceMinor, -30000);
  });
});

describe('SplitwiseCalculationEngine — Real-World Hand-Verified Trip & Daily Grocery Scenarios', () => {
  it('verifies a complete 6-person Goa Trip with mixed split modes, multi-payer, exclusions, and partial/full settlements', () => {
    const members = ['me', 'rahul', 'priya', 'amit', 'neha', 'vikram'];
    const trip = new SplitGroupModel('goa-trip', 'Goa Trip 2026', 'TRIP', '🏖️', members, undefined, true);

    const expenses: SplitExpenseModel[] = [
      // 1. Hotel booked by 'me' (₹12,000) + 'rahul' (₹6,000) = ₹18,000 split equally among all 6 (₹3,000 each)
      SplitwiseTestHarness.makeExpense({
        id: 't1',
        groupId: trip.id,
        title: 'Beach Resort Stay',
        totalMajor: 18000,
        splitMode: 'EQUAL',
        payers: [
          { personId: 'me', amountMajor: 12000 },
          { personId: 'rahul', amountMajor: 6000 },
        ],
        participants: members.map((personId) => ({ personId })),
      }),
      // 2. Scuba diving paid by priya ₹4,500 ONLY for priya, amit, neha (₹1,500 each)
      SplitwiseTestHarness.makeExpense({
        id: 't2',
        groupId: trip.id,
        title: 'Scuba Diving',
        totalMajor: 4500,
        splitMode: 'EQUAL',
        payerId: 'priya',
        participants: [{ personId: 'priya' }, { personId: 'amit' }, { personId: 'neha' }],
      }),
      // 3. Car rental & fuel paid by amit ₹5,000 split by shares: me(2), rahul(1), priya(1), amit(1) -> 2000, 1000, 1000, 1000
      SplitwiseTestHarness.makeExpense({
        id: 't3',
        groupId: trip.id,
        title: 'SUV Rental & Petrol',
        totalMajor: 5000,
        splitMode: 'SHARES',
        payerId: 'amit',
        participants: [
          { personId: 'me', shareInput: 2 },
          { personId: 'rahul', shareInput: 1 },
          { personId: 'priya', shareInput: 1 },
          { personId: 'amit', shareInput: 1 },
        ],
      }),
      // 4. Seafood dinner paid by vikram ₹3,600 exact amounts
      SplitwiseTestHarness.makeExpense({
        id: 't4',
        groupId: trip.id,
        title: 'Seafood Dinner',
        totalMajor: 3600,
        splitMode: 'EXACT',
        payerId: 'vikram',
        participants: [
          { personId: 'me', shareInput: 700 },
          { personId: 'rahul', shareInput: 600 },
          { personId: 'priya', shareInput: 500 },
          { personId: 'amit', shareInput: 600 },
          { personId: 'neha', shareInput: 500 },
          { personId: 'vikram', shareInput: 700 },
        ],
      }),
      // 5. Groceries & Drinks paid by neha ₹2,000 percentage split: 40% me, 30% rahul, 30% vikram
      SplitwiseTestHarness.makeExpense({
        id: 't5',
        groupId: trip.id,
        title: 'Villa Groceries & Drinks',
        totalMajor: 2000,
        splitMode: 'PERCENTAGE',
        payerId: 'neha',
        participants: [
          { personId: 'me', shareInput: 40 },
          { personId: 'rahul', shareInput: 30 },
          { personId: 'vikram', shareInput: 30 },
        ],
      }),
    ];

    // Hand-calculated expected net balances before settlements (in ₹):
    // me:     paid 12000 - share(3000 + 2000 + 700 + 800 = 6500) = +5500
    // rahul:  paid  6000 - share(3000 + 1000 + 600 + 600 = 5200) =  +800
    // priya:  paid  4500 - share(3000 + 1500 + 1000 + 500 = 6000) = -1500
    // amit:   paid  5000 - share(3000 + 1500 + 1000 + 600 = 6100) = -1100
    // neha:   paid  2000 - share(3000 + 1500 + 500 = 5000)       = -3000
    // vikram: paid  3600 - share(3000 + 700 + 600 = 4300)        =  -700
    // Check sum: +5500 + 800 - 1500 - 1100 - 3000 - 700 = 0!
    const ledgerBefore = SplitwiseCalculationEngine.computeGroupLedger(trip, expenses, []);
    SplitwiseTestHarness.assertLedgerInvariants(ledgerBefore, 6, 'goa-before-settle');

    assert.equal(ledgerBefore.totalSpentMinor, 3310000);
    assert.equal(ledgerBefore.memberSummaries.find((m) => m.personId === 'me')?.netBalanceMinor, 550000);
    assert.equal(ledgerBefore.memberSummaries.find((m) => m.personId === 'rahul')?.netBalanceMinor, 80000);
    assert.equal(ledgerBefore.memberSummaries.find((m) => m.personId === 'priya')?.netBalanceMinor, -150000);
    assert.equal(ledgerBefore.memberSummaries.find((m) => m.personId === 'amit')?.netBalanceMinor, -110000);
    assert.equal(ledgerBefore.memberSummaries.find((m) => m.personId === 'neha')?.netBalanceMinor, -300000);
    assert.equal(ledgerBefore.memberSummaries.find((m) => m.personId === 'vikram')?.netBalanceMinor, -70000);

    // Partial settlement: Neha pays 'me' ₹1,000 first
    const s1 = new SplitSettlementModel('s1', trip.id, 'neha', 'me', 100000, 'UPI');
    SplitwiseCalculationEngine.validateSettlement(s1, members);
    const ledgerPartial = SplitwiseCalculationEngine.computeGroupLedger(trip, expenses, [s1]);
    SplitwiseTestHarness.assertLedgerInvariants(ledgerPartial, 6, 'goa-partial-settle');
    assert.equal(ledgerPartial.memberSummaries.find((m) => m.personId === 'me')?.netBalanceMinor, 450000);
    assert.equal(ledgerPartial.memberSummaries.find((m) => m.personId === 'neha')?.netBalanceMinor, -200000);

    // Now execute all remaining simplified transfers as real settlements -> everyone reaches exact 0!
    const finalSettlements: SplitSettlementModel[] = [
      s1,
      ...ledgerPartial.simplifiedDebts.map(
        (d, i) => new SplitSettlementModel(`s-auto-${i}`, trip.id, d.fromPersonId, d.toPersonId, d.amountMinor, 'UPI')
      ),
    ];
    const ledgerSettled = SplitwiseCalculationEngine.computeGroupLedger(trip, expenses, finalSettlements);
    SplitwiseTestHarness.assertLedgerInvariants(ledgerSettled, 6, 'goa-fully-settled');
    assert.equal(ledgerSettled.isAllSettled, true);
    assert.equal(ledgerSettled.outstandingMinor, 0);
    assert.equal(ledgerSettled.activeDebts.length, 0);
  });

  it('aggregates cross-group balances in Overview accurately (offsetting debts across Trip and Daily Groceries)', () => {
    const trip = new SplitGroupModel('trip-1', 'Weekend Trip', 'TRIP', '🚗', ['me', 'alex', 'sam']);
    const daily = new SplitGroupModel('daily-1', 'Flat Groceries', 'DAILY', '🛒', ['me', 'alex', 'riya']);

    // In Trip: 'me' pays ₹1,500 split equally among me, alex, sam -> alex owes me ₹500, sam owes me ₹500
    const eTrip = SplitwiseTestHarness.makeExpense({
      id: 'e-trip',
      groupId: trip.id,
      title: 'Fuel',
      totalMajor: 1500,
      payerId: 'me',
      participants: [{ personId: 'me' }, { personId: 'alex' }, { personId: 'sam' }],
    });

    // In Daily Groceries: alex pays ₹900 split equally among me, alex, riya -> me owes alex ₹300, riya owes alex ₹300
    const eDaily = SplitwiseTestHarness.makeExpense({
      id: 'e-daily',
      groupId: daily.id,
      title: 'Weekly Vegetables',
      totalMajor: 900,
      payerId: 'alex',
      participants: [{ personId: 'me' }, { personId: 'alex' }, { personId: 'riya' }],
    });

    const overview = SplitwiseCalculationEngine.computeGlobalOverview([trip, daily], [eTrip, eDaily], [], 'me');

    // Net with Alex across groups: +₹500 (trip) - ₹300 (daily) = +₹200 owed to me
    // Net with Sam across groups: +₹500 owed to me
    // Total Owed to Me = ₹700, Total I Owe = ₹0, Net = +₹700
    assert.equal(overview.totalOwedToMeMinor, 70000);
    assert.equal(overview.totalIOweMinor, 0);
    assert.equal(overview.netBalanceMinor, 70000);

    const alexGlobal = overview.personBalances.find((p) => p.personId === 'alex');
    if (!alexGlobal) {
      throw new Error('Expected alex in global personBalances');
    }
    assert.equal(alexGlobal.netWithMeMinor, 20000);
    assert.equal(alexGlobal.groupDetails.length, 2);
  });

  it('handles expense edit, expense delete, settlement undo, and overpayment reversal cleanly', () => {
    const group = new SplitGroupModel('daily-groceries', 'Flat 4B Groceries', 'DAILY', '🛒', [
      'me',
      'kiran',
      'maya',
      'rohan',
    ]);

    const exp1 = SplitwiseTestHarness.makeExpense({
      id: 'g1',
      groupId: group.id,
      title: 'Milk & Bread',
      totalMajor: 240,
      payerId: 'me',
      participants: [{ personId: 'me' }, { personId: 'kiran' }, { personId: 'maya' }], // rohan excluded
    });
    const exp2 = SplitwiseTestHarness.makeExpense({
      id: 'g2',
      groupId: group.id,
      title: 'Vegetables & Rice',
      totalMajor: 600,
      payerId: 'kiran',
      participants: [{ personId: 'me' }, { personId: 'kiran' }, { personId: 'maya' }, { personId: 'rohan' }],
    });

    // Before edit:
    // me: paid 240 - share(80 + 150 = 230) = +10
    // kiran: paid 600 - share(80 + 150 = 230) = +370
    // maya: paid 0 - share(80 + 150 = 230) = -230
    // rohan: paid 0 - share(150) = -150
    const l1 = SplitwiseCalculationEngine.computeGroupLedger(group, [exp1, exp2], []);
    SplitwiseTestHarness.assertLedgerInvariants(l1, 4, 'daily-initial');
    assert.equal(l1.memberSummaries.find((m) => m.personId === 'me')?.netBalanceMinor, 1000);
    assert.equal(l1.memberSummaries.find((m) => m.personId === 'kiran')?.netBalanceMinor, 37000);
    assert.equal(l1.memberSummaries.find((m) => m.personId === 'maya')?.netBalanceMinor, -23000);
    assert.equal(l1.memberSummaries.find((m) => m.personId === 'rohan')?.netBalanceMinor, -15000);

    // Edit exp1: change amount from ₹240 to ₹300 (now ₹100 each for me, kiran, maya)
    const exp1Edited = SplitwiseTestHarness.makeExpense({
      id: 'g1',
      groupId: group.id,
      title: 'Milk, Bread & Eggs',
      totalMajor: 300,
      payerId: 'me',
      participants: [{ personId: 'me' }, { personId: 'kiran' }, { personId: 'maya' }],
    });
    const l2 = SplitwiseCalculationEngine.computeGroupLedger(group, [exp1Edited, exp2], []);
    SplitwiseTestHarness.assertLedgerInvariants(l2, 4, 'daily-after-edit');
    // me: 300 - (100+150) = +50; kiran: 600 - (100+150) = +350; maya: -250; rohan: -150
    assert.equal(l2.memberSummaries.find((m) => m.personId === 'me')?.netBalanceMinor, 5000);
    assert.equal(l2.memberSummaries.find((m) => m.personId === 'kiran')?.netBalanceMinor, 35000);
    assert.equal(l2.memberSummaries.find((m) => m.personId === 'maya')?.netBalanceMinor, -25000);

    // Overpayment settlement: Rohan owed ₹150, pays Kiran ₹200 -> Rohan is now owed +₹50!
    const overpay = new SplitSettlementModel('s-over', group.id, 'rohan', 'kiran', 20000, 'UPI');
    const l3 = SplitwiseCalculationEngine.computeGroupLedger(group, [exp1Edited, exp2], [overpay]);
    SplitwiseTestHarness.assertLedgerInvariants(l3, 4, 'daily-overpay');
    assert.equal(l3.memberSummaries.find((m) => m.personId === 'rohan')?.netBalanceMinor, 5000);
    assert.equal(l3.memberSummaries.find((m) => m.personId === 'kiran')?.netBalanceMinor, 15000);

    // Undo settlement restores exact l2 balances
    const l4 = SplitwiseCalculationEngine.computeGroupLedger(group, [exp1Edited, exp2], []);
    assert.equal(l4.memberSummaries.find((m) => m.personId === 'rohan')?.netBalanceMinor, -15000);
    assert.equal(l4.memberSummaries.find((m) => m.personId === 'kiran')?.netBalanceMinor, 35000);

    // Delete exp2 -> only exp1Edited remains
    const l5 = SplitwiseCalculationEngine.computeGroupLedger(group, [exp1Edited], []);
    SplitwiseTestHarness.assertLedgerInvariants(l5, 4, 'daily-after-delete');
    assert.equal(l5.memberSummaries.find((m) => m.personId === 'me')?.netBalanceMinor, 20000);
    assert.equal(l5.memberSummaries.find((m) => m.personId === 'rohan')?.netBalanceMinor, 0);
  });

  it('rejects invalid settlements (self-settlement, zero, negative, outsider)', () => {
    const members = ['me', 'alice'];
    assert.throws(() =>
      SplitwiseCalculationEngine.validateSettlement(
        new SplitSettlementModel('s1', 'g1', 'me', 'me', 1000),
        members
      )
    );
    assert.throws(() =>
      SplitwiseCalculationEngine.validateSettlement(
        new SplitSettlementModel('s2', 'g1', 'me', 'alice', 0),
        members
      )
    );
    assert.throws(() =>
      SplitwiseCalculationEngine.validateSettlement(
        new SplitSettlementModel('s3', 'g1', 'me', 'alice', -500),
        members
      )
    );
    assert.throws(() =>
      SplitwiseCalculationEngine.validateSettlement(
        new SplitSettlementModel('s4', 'g1', 'me', 'stranger', 500),
        members
      )
    );
  });
});

describe('SplitwiseCalculationEngine — 500 Randomized Property-Based Financial Fuzz Tests', () => {
  it('preserves exact conservation of money, share accuracy, and settlement completeness across 500 random multi-member scenarios', () => {
    const rng = SplitwiseTestHarness.createSeededRng(20261217);
    const modes: SplitMode[] = ['EQUAL', 'EXACT', 'PERCENTAGE', 'SHARES'];

    for (let trial = 0; trial < 500; trial++) {
      const memberCount = 2 + Math.floor(rng() * 9); // 2 to 10 members
      const memberIds = Array.from({ length: memberCount }, (_, idx) =>
        idx === 0 ? 'me' : `m${idx}`
      );
      const simplify = trial % 2 === 0;
      const group = new SplitGroupModel(
        `fuzz-${trial}`,
        `Group ${trial}`,
        trial % 2 === 0 ? 'TRIP' : 'DAILY',
        '🧪',
        memberIds,
        undefined,
        simplify
      );

      const expenseCount = 1 + Math.floor(rng() * 25); // 1 to 25 expenses
      const expenses: SplitExpenseModel[] = [];

      for (let eIdx = 0; eIdx < expenseCount; eIdx++) {
        // Random amount between ₹0.01 (1 minor) and ₹25,000.00 (2,500,000 minor)
        const totalMinor = 1 + Math.floor(rng() * 2500000);
        const mode = modes[Math.floor(rng() * modes.length)];

        // Pick 1..3 payers
        const payerCount = Math.min(memberCount, 1 + Math.floor(rng() * 3));
        const shuffledForPayers = [...memberIds].sort(() => rng() - 0.5).slice(0, payerCount);
        const payers: SplitPayerEntry[] = [];
        let remainingPayerMinor = totalMinor;
        for (let p = 0; p < shuffledForPayers.length; p++) {
          if (p === shuffledForPayers.length - 1) {
            payers.push(new SplitPayerEntry(shuffledForPayers[p], remainingPayerMinor));
          } else {
            const part = Math.floor(rng() * (remainingPayerMinor + 1));
            payers.push(new SplitPayerEntry(shuffledForPayers[p], part));
            remainingPayerMinor -= part;
          }
        }
        const validatedPayers = SplitwiseCalculationEngine.validatePayers(totalMinor, payers);

        // Pick random subset of 1..memberCount involved participants
        const participantCount = 1 + Math.floor(rng() * memberCount);
        const involved = [...memberIds].sort(() => rng() - 0.5).slice(0, participantCount);

        let shareInputs: Array<{ personId: string; shareInput: number }> = [];
        if (mode === 'EQUAL') {
          shareInputs = involved.map((personId) => ({ personId, shareInput: 1 }));
        } else if (mode === 'EXACT') {
          let rem = totalMinor;
          shareInputs = involved.map((personId, idx) => {
            if (idx === involved.length - 1) {
              return { personId, shareInput: rem };
            }
            const slice = Math.floor(rng() * (rem + 1));
            rem -= slice;
            return { personId, shareInput: slice };
          });
        } else if (mode === 'PERCENTAGE') {
          let remBp = 10000;
          shareInputs = involved.map((personId, idx) => {
            if (idx === involved.length - 1) {
              return { personId, shareInput: remBp / 100 };
            }
            const sliceBp = Math.floor(rng() * (remBp + 1));
            remBp -= sliceBp;
            return { personId, shareInput: sliceBp / 100 };
          });
        } else {
          // SHARES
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
          'OTHER',
          totalMinor,
          mode,
          validatedPayers,
          participants,
          '2026-12-17'
        );

        SplitwiseCalculationEngine.validateExpense(exp, memberIds);
        expenses.push(exp);
      }

      // Add 0..4 random settlements between members
      const settlementCount = Math.floor(rng() * 5);
      const settlements: SplitSettlementModel[] = [];
      for (let sIdx = 0; sIdx < settlementCount; sIdx++) {
        const fromIdx = Math.floor(rng() * memberCount);
        let toIdx = Math.floor(rng() * memberCount);
        if (toIdx === fromIdx) {
          toIdx = (toIdx + 1) % memberCount;
        }
        const amt = 1 + Math.floor(rng() * 50000);
        const settlement = new SplitSettlementModel(
          `s-${trial}-${sIdx}`,
          group.id,
          memberIds[fromIdx],
          memberIds[toIdx],
          amt,
          'UPI'
        );
        SplitwiseCalculationEngine.validateSettlement(settlement, memberIds);
        settlements.push(settlement);
      }

      const ledger = SplitwiseCalculationEngine.computeGroupLedger(group, expenses, settlements);
      SplitwiseTestHarness.assertLedgerInvariants(ledger, memberCount, `fuzz-trial-${trial}`);

      // Execute all simplified debts as settlements and verify final ledger is 100% settled
      const completeSettlements = [
        ...settlements,
        ...ledger.simplifiedDebts.map(
          (d, idx) =>
            new SplitSettlementModel(
              `close-${trial}-${idx}`,
              group.id,
              d.fromPersonId,
              d.toPersonId,
              d.amountMinor,
              'BANK'
            )
        ),
      ];
      const closedLedger = SplitwiseCalculationEngine.computeGroupLedger(
        group,
        expenses,
        completeSettlements
      );
      assert.equal(closedLedger.isAllSettled, true, `Trial ${trial} failed to settle cleanly`);
      assert.equal(closedLedger.outstandingMinor, 0, `Trial ${trial} left residual outstanding`);
    }
  });
});
