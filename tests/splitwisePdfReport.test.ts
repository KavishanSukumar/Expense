import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SplitGroupModel,
  SplitPersonModel,
  SplitPayerEntry,
  SplitExpenseModel,
  SplitSettlementModel,
  SplitPoolTransactionModel,
} from '../src/types/splitwise';
import { SplitwiseCalculationEngine } from '../src/services/SplitwiseCalculationEngine';
import { SplitwisePdfReportBuilder } from '../src/services/SplitwisePdfReportBuilder';

class PdfTestHelper {
  public static buildSampleData() {
    const people = [
      new SplitPersonModel('me', 'Kavish', '🧔🏽', undefined, true),
      new SplitPersonModel('rahul', 'Rahul', '👨🏽', 'rahul@upi', false),
      new SplitPersonModel('priya', 'Priya', '👩🏻', undefined, false),
    ];
    const group = new SplitGroupModel(
      'g-goa',
      'Goa Beach Trip',
      'TRIP',
      '🏖️',
      ['me', 'rahul', 'priya'],
      'Annual friends getaway',
      true,
      '2026-12-10',
      '2026-12-14'
    );
    const shares = SplitwiseCalculationEngine.computeParticipantShares(90000, 'EQUAL', [
      { personId: 'me', shareInput: 1 },
      { personId: 'rahul', shareInput: 1 },
      { personId: 'priya', shareInput: 1 },
    ]);
    const expense = new SplitExpenseModel(
      'exp-1',
      group.id,
      'Villa Booking',
      'STAY',
      90000,
      'EQUAL',
      [new SplitPayerEntry('me', 90000)],
      shares,
      '2026-12-10',
      '2 nights stay'
    );
    const settlement = new SplitSettlementModel(
      'set-1',
      group.id,
      'rahul',
      'me',
      15000,
      'UPI',
      'First half payment',
      '2026-12-12T10:00:00.000Z'
    );
    return { people, group, expenses: [expense], settlements: [settlement] };
  }
}

describe('SplitwisePdfReportBuilder — Completeness & OWASP Security', () => {
  it('generates a complete group PDF HTML report with Total Expense on top, Expense table + End Total, then Who Owes Whom', () => {
    const { people, group, expenses, settlements } = PdfTestHelper.buildSampleData();
    const dinnerShares = SplitwiseCalculationEngine.computeParticipantShares(60000, 'EQUAL', [
      { personId: 'me', shareInput: 1 },
      { personId: 'rahul', shareInput: 1 },
      { personId: 'priya', shareInput: 1 },
    ]);
    const secondExpense = new SplitExpenseModel(
      'exp-2',
      group.id,
      'Beach Shack Dinner',
      'FOOD',
      60000,
      'EQUAL',
      [new SplitPayerEntry('rahul', 60000)],
      dinnerShares,
      '2026-12-11',
      'Seafood dinner'
    );
    const html = SplitwisePdfReportBuilder.buildGroupReportHtml({
      group,
      people,
      expenses: [...expenses, secondExpense],
      settlements,
      currencySymbol: '₹',
      generatedAtIso: '2026-12-17T12:00:00.000Z',
    });

    assert.ok(html.includes('Goa Beach Trip'));
    assert.ok(html.includes('Villa Booking'));
    assert.ok(html.includes('Beach Shack Dinner'));
    assert.ok(html.includes('Kavish (You)'));
    assert.ok(html.includes('Rahul'));
    assert.ok(html.includes('Priya'));
    assert.ok(html.includes('1,500.00')); // Combined total expense: 900 + 600
    assert.ok(html.includes('900.00'));
    assert.ok(html.includes('600.00'));
    assert.ok(html.includes('First half payment'));
    assert.ok(!html.includes('<script'));

    // Verify exact top-to-bottom section order:
    // 1. Total Expense KPI on top -> 2. Expense Breakdown table -> 3. End Total row -> 4. Who Owes Whom table
    const topTotalIdx = html.indexOf('<div class="kpi-label">Total Expense</div>');
    const expenseHeadingIdx = html.indexOf('<h2>1. Expense Breakdown</h2>');
    const expenseRowIdx = html.indexOf('Beach Shack Dinner');
    const endTotalIdx = html.indexOf('Total Expense (2 expenses)');
    const whoOwesHeadingIdx = html.indexOf('<h2>2. Who Owes Whom (Settlement Plan)</h2>');
    const totalOutstandingIdx = html.indexOf('Total Outstanding');
    const memberSummaryIdx = html.indexOf('<h2>3. Member Financial Summary</h2>');

    assert.ok(topTotalIdx > 0, 'Total Expense KPI should appear at top');
    assert.ok(expenseHeadingIdx > topTotalIdx, 'Expense Breakdown should follow top Total Expense');
    assert.ok(expenseRowIdx > expenseHeadingIdx, 'Individual expenses should appear in Expense Breakdown');
    assert.ok(endTotalIdx > expenseRowIdx, 'End Total row should follow individual expense rows');
    assert.ok(whoOwesHeadingIdx > endTotalIdx, 'Who Owes Whom table should immediately follow Expense End Total');
    assert.ok(totalOutstandingIdx > whoOwesHeadingIdx, 'Total Outstanding should appear at bottom of Who Owes Whom');
    assert.ok(memberSummaryIdx > totalOutstandingIdx, 'Member summary should appear after Who Owes Whom');
  });

  it('shows the All Settled banner when every balance is settled', () => {
    const { people, group, expenses } = PdfTestHelper.buildSampleData();
    const fullSettlements = [
      new SplitSettlementModel('s1', group.id, 'rahul', 'me', 30000, 'UPI'),
      new SplitSettlementModel('s2', group.id, 'priya', 'me', 30000, 'CASH'),
    ];
    const html = SplitwisePdfReportBuilder.buildGroupReportHtml({
      group,
      people,
      expenses,
      settlements: fullSettlements,
      currencySymbol: '₹',
    });

    assert.ok(html.includes('All balances in this group are completely settled!'));
  });

  it('generates an overall consolidated overview PDF HTML report with Total Expense on top, All Expenses + End Total, then Who Owes Whom', () => {
    const { people, group, expenses, settlements } = PdfTestHelper.buildSampleData();
    const html = SplitwisePdfReportBuilder.buildOverallOverviewReportHtml({
      groups: [group],
      people,
      expenses,
      settlements,
      currencySymbol: '₹',
    });

    assert.ok(html.includes('Overall Splitwise Report'));
    assert.ok(html.includes('Goa Beach Trip'));
    assert.ok(html.includes('Villa Booking'));
    assert.ok(html.includes('900.00')); // Total Expense
    assert.ok(html.includes('450.00')); // Remaining owed to me: 150 (Rahul) + 300 (Priya) = 450

    const topTotalIdx = html.indexOf('<div class="kpi-label">Total Expense</div>');
    const allExpensesIdx = html.indexOf('<h2>1. All Expenses</h2>');
    const endTotalIdx = html.indexOf('Total Expense (1 expense)');
    const whoOwesIdx = html.indexOf('<h2>2. Who Owes Whom (Across All Groups)</h2>');
    const totalOutstandingIdx = html.indexOf('Total Outstanding');

    assert.ok(topTotalIdx > 0);
    assert.ok(allExpensesIdx > topTotalIdx);
    assert.ok(endTotalIdx > allExpensesIdx);
    assert.ok(whoOwesIdx > endTotalIdx);
    assert.ok(totalOutstandingIdx > whoOwesIdx);
  });

  it('OWASP A03: strictly escapes HTML/XSS payloads in group names, member names, titles, and notes', () => {
    const xssPayload = '<script>alert("xss")</script><img src=x onerror=alert(1)>';
    const people = [
      new SplitPersonModel('me', 'You', '🧔🏽', undefined, true),
      new SplitPersonModel('evil', xssPayload, '😈', undefined, false),
    ];
    const group = new SplitGroupModel('g-xss', xssPayload, 'DAILY', '🛒', ['me', 'evil'], xssPayload);
    const shares = SplitwiseCalculationEngine.computeParticipantShares(2000, 'EQUAL', [
      { personId: 'me', shareInput: 1 },
      { personId: 'evil', shareInput: 1 },
    ]);
    const exp = new SplitExpenseModel(
      'exp-xss',
      group.id,
      xssPayload,
      'OTHER',
      2000,
      'EQUAL',
      [new SplitPayerEntry('me', 2000)],
      shares,
      '2026-12-17',
      xssPayload
    );

    const html = SplitwisePdfReportBuilder.buildGroupReportHtml({
      group,
      people,
      expenses: [exp],
      settlements: [],
      currencySymbol: '₹',
    });

    assert.ok(!html.includes('<script>'), 'Raw <script> tag must never appear in PDF HTML');
    assert.ok(!html.includes('<img '), 'Raw <img> tag must never appear in PDF HTML');
    assert.ok(html.includes('&lt;script&gt;'), 'Escaped entities should preserve safe display text');
  });

  it('OWASP A08: sanitizes PDF filenames against path traversal and special characters', () => {
    const safeName = SplitwisePdfReportBuilder.sanitizePdfFilename('../../etc/passwd?goa*trip!');
    assert.ok(!safeName.includes('..'));
    assert.ok(!safeName.includes('/'));
    assert.ok(!safeName.includes('\\'));
    assert.ok(safeName.startsWith('Splitwise_'));
    assert.ok(safeName.endsWith('.pdf'));
  });

  it('includes Group Pool ledger, Group Pool payer label, and escapes XSS in pool notes', () => {
    const { people, group } = PdfTestHelper.buildSampleData();
    const poolTxs = [
      new SplitPoolTransactionModel('pt1', group.id, 'me', 'CONTRIBUTION', 50000, 'UPI', '2026-12-10', 'Initial pool'),
      new SplitPoolTransactionModel('pt2', group.id, 'rahul', 'CONTRIBUTION', 50000, 'CASH', '2026-12-10', '<script>alert(9)</script>'),
    ];
    const shares = SplitwiseCalculationEngine.computeParticipantShares(60000, 'EQUAL', [
      { personId: 'me', shareInput: 1 },
      { personId: 'rahul', shareInput: 1 },
      { personId: 'priya', shareInput: 1 },
    ]);
    const poolExp = new SplitExpenseModel(
      'exp-pool',
      group.id,
      'Pool Ferry Tickets',
      'TICKETS',
      60000,
      'EQUAL',
      [new SplitPayerEntry(SplitwiseCalculationEngine.POOL_PAYER_ID, 60000)],
      shares,
      '2026-12-11'
    );

    const html = SplitwisePdfReportBuilder.buildGroupReportHtml({
      group,
      people,
      expenses: [poolExp],
      settlements: [],
      poolTransactions: poolTxs,
      currencySymbol: '₹',
    });

    assert.ok(html.includes('Group Pool (Collected Fund) Ledger'));
    assert.ok(html.includes('Group Pool'));
    assert.ok(html.includes('1,000.00')); // Total collected
    assert.ok(html.includes('600.00')); // Spent from pool
    assert.ok(html.includes('400.00')); // Remaining in pool
    assert.ok(!html.includes('<script>alert(9)</script>'));
    assert.ok(html.includes('&lt;script&gt;alert(9)&lt;&#x2F;script&gt;'));
  });
});
