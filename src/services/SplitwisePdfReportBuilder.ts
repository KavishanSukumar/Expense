import {
  SplitGroupModel,
  SplitPersonModel,
  SplitExpenseModel,
  SplitSettlementModel,
  SplitPoolTransactionModel,
  SplitCategoryRegistry,
} from '../types/splitwise';
import { SplitwiseCalculationEngine } from './SplitwiseCalculationEngine';

export class SplitwisePdfReportBuilder {
  /**
   * OWASP A03 (XSS / HTML Injection prevention):
   * Strictly escapes all user-controlled text before interpolating into HTML rendered by WebView/PDF engine.
   */
  public static escapeHtml(raw: string | undefined | null): string {
    if (raw === undefined || raw === null) return '';
    return String(raw)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/\//g, '&#x2F;');
  }

  /**
   * OWASP A08 / Path Traversal prevention:
   * Produces a clean, filesystem-safe PDF filename.
   */
  public static sanitizePdfFilename(rawTitle: string): string {
    const safeBase = String(rawTitle || 'Splitwise_Report')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48);
    const today = new Date().toISOString().split('T')[0];
    return `Splitwise_${safeBase || 'Report'}_${today}.pdf`;
  }

  private static getPersonName(peopleMap: Map<string, SplitPersonModel>, personId: string): string {
    if (SplitwiseCalculationEngine.isPoolPayer(personId)) {
      return 'Group Pool';
    }
    const person = peopleMap.get(personId);
    if (!person) return 'Unknown Member';
    return person.isCurrentUser ? `${person.name} (You)` : person.name;
  }

  private static getCommonStyles(): string {
    return `
      * { box-sizing: border-box; }
      body {
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
        color: #0F1A2C;
        background: #FFFFFF;
        margin: 0;
        padding: 24px;
        font-size: 12px;
        line-height: 1.45;
      }
      .header {
        background: linear-gradient(135deg, #141E30, #243B55);
        color: #FFFFFF;
        padding: 20px 24px;
        border-radius: 14px;
        margin-bottom: 20px;
      }
      .header-top {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
      }
      .brand-tag {
        font-size: 10px;
        letter-spacing: 1.2px;
        text-transform: uppercase;
        color: #93C5FD;
        font-weight: 700;
        margin-bottom: 4px;
      }
      h1 {
        margin: 0;
        font-size: 22px;
        font-weight: 800;
      }
      .meta-row {
        margin-top: 8px;
        font-size: 11px;
        color: #CBD5E1;
      }
      .badge {
        display: inline-block;
        padding: 3px 10px;
        border-radius: 999px;
        font-size: 10px;
        font-weight: 700;
        background: rgba(255, 255, 255, 0.16);
        color: #FFFFFF;
      }
      .kpi-grid {
        display: flex;
        gap: 12px;
        margin-bottom: 20px;
      }
      .kpi-card {
        flex: 1;
        border: 1px solid #E8EDF5;
        background: #F7F9FC;
        border-radius: 12px;
        padding: 12px 14px;
      }
      .kpi-card-primary {
        border: 1.5px solid #243B55;
        background: #EEF4FF;
      }
      .kpi-card-primary .kpi-label {
        color: #1E3A8A;
      }
      .kpi-label {
        font-size: 10px;
        font-weight: 700;
        color: #7A869A;
        text-transform: uppercase;
        letter-spacing: 0.5px;
      }
      .kpi-value {
        font-size: 18px;
        font-weight: 800;
        margin-top: 4px;
        color: #0F1A2C;
      }
      .positive { color: #16A34A; }
      .negative { color: #DC2626; }
      .muted { color: #7A869A; }
      h2 {
        font-size: 14px;
        font-weight: 800;
        color: #0F1A2C;
        margin: 22px 0 10px 0;
        padding-bottom: 6px;
        border-bottom: 2px solid #E8EDF5;
      }
      table {
        width: 100%;
        border-collapse: collapse;
        margin-bottom: 14px;
      }
      th {
        background: #F0F3F8;
        color: #475569;
        font-size: 10px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.4px;
        text-align: left;
        padding: 8px 10px;
        border-bottom: 1px solid #DCE3EE;
      }
      td {
        padding: 8px 10px;
        border-bottom: 1px solid #EEF2F7;
        vertical-align: top;
      }
      tfoot td, .total-row td {
        background: #F0F3F8;
        font-weight: 800;
        color: #0F1A2C;
        border-top: 2px solid #94A3B8;
        border-bottom: 2px solid #0F1A2C;
      }
      .num {
        text-align: right;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .pill-green {
        display: inline-block;
        padding: 2px 8px;
        border-radius: 999px;
        background: #DCFCE7;
        color: #15803D;
        font-weight: 700;
        font-size: 10px;
      }
      .pill-red {
        display: inline-block;
        padding: 2px 8px;
        border-radius: 999px;
        background: #FEE2E2;
        color: #B91C1C;
        font-weight: 700;
        font-size: 10px;
      }
      .pill-gray {
        display: inline-block;
        padding: 2px 8px;
        border-radius: 999px;
        background: #F1F5F9;
        color: #475569;
        font-weight: 700;
        font-size: 10px;
      }
      .settled-banner {
        background: #ECFDF5;
        border: 1px solid #A7F3D0;
        color: #065F46;
        border-radius: 10px;
        padding: 12px 14px;
        font-weight: 700;
        margin-bottom: 14px;
      }
      .subtext {
        font-size: 10px;
        color: #64748B;
        margin-top: 2px;
      }
      .footer {
        margin-top: 26px;
        padding-top: 10px;
        border-top: 1px solid #E8EDF5;
        font-size: 10px;
        color: #94A3B8;
        display: flex;
        justify-content: space-between;
      }
    `;
  }

  /**
   * Builds a complete, self-contained HTML report for a single Trip or Daily group.
   */
  public static buildGroupReportHtml(params: {
    group: SplitGroupModel;
    people: SplitPersonModel[];
    expenses: SplitExpenseModel[];
    settlements: SplitSettlementModel[];
    poolTransactions?: SplitPoolTransactionModel[];
    currencySymbol: string;
    generatedAtIso?: string;
  }): string {
    const { group, people, expenses, settlements, currencySymbol } = params;
    const poolTransactions = params.poolTransactions || [];
    const esc = SplitwisePdfReportBuilder.escapeHtml;
    const fmt = (minor: number, signed: boolean = false) =>
      esc(SplitwiseCalculationEngine.formatMinorAmount(minor, currencySymbol, { signed, forceDecimals: true }));

    const peopleMap = new Map<string, SplitPersonModel>();
    people.forEach((p) => peopleMap.set(p.id, p));

    const groupExpenses = expenses
      .filter((e) => e.groupId === group.id)
      .sort((a, b) => a.date.localeCompare(b.date));
    const groupSettlements = settlements
      .filter((s) => s.groupId === group.id)
      .sort((a, b) => a.settledAt.localeCompare(b.settledAt));
    const groupPoolTxs = poolTransactions
      .filter((t) => t.groupId === group.id)
      .sort((a, b) => a.date.localeCompare(b.date));

    const ledger = SplitwiseCalculationEngine.computeGroupLedger(
      group,
      groupExpenses,
      groupSettlements,
      groupPoolTxs
    );
    const pool = ledger.poolSummary;
    const hasPoolActivity =
      pool.totalCollectedMinor > 0 || pool.totalSpentFromPoolMinor > 0 || groupPoolTxs.length > 0;
    const generatedAt = params.generatedAtIso
      ? new Date(params.generatedAtIso).toLocaleString('en-IN')
      : new Date().toLocaleString('en-IN');

    const dateRangeStr =
      group.startDate || group.endDate
        ? ` • Dates: ${esc(group.startDate || 'Start')} to ${esc(group.endDate || 'Ongoing')}`
        : '';

    const memberNamesList = group.memberIds
      .map((id) => esc(SplitwisePdfReportBuilder.getPersonName(peopleMap, id)))
      .join(', ');

    // 1. Member Financial Summary Rows
    const memberRowsHtml = ledger.memberSummaries
      .map((m) => {
        const name = esc(SplitwisePdfReportBuilder.getPersonName(peopleMap, m.personId));
        const statusHtml =
          m.netBalanceMinor > 0
            ? `<span class="pill-green">Owed ${fmt(m.netBalanceMinor)}</span>`
            : m.netBalanceMinor < 0
            ? `<span class="pill-red">Owes ${fmt(Math.abs(m.netBalanceMinor))}</span>`
            : `<span class="pill-gray">Settled</span>`;

        const settleNet = m.settlementsPaidMinor - m.settlementsReceivedMinor;
        const poolColHtml = hasPoolActivity
          ? `<td class="num">${fmt(m.totalPoolContributedMinor - m.totalPoolRefundedMinor)}</td>`
          : '';
        return `
          <tr>
            <td><strong>${name}</strong>${
              m.poolCashHeldMinor > 0
                ? `<div class="subtext">Holding ${fmt(m.poolCashHeldMinor)} pool cash</div>`
                : ''
            }</td>
            ${poolColHtml}
            <td class="num">${fmt(m.totalPaidMinor)}</td>
            <td class="num">${fmt(m.totalShareMinor)}</td>
            <td class="num">${settleNet === 0 ? '-' : fmt(settleNet, true)}</td>
            <td class="num">${statusHtml}</td>
          </tr>
        `;
      })
      .join('');

    // 2. Who Owes Whom Settlement Plan
    const debtSectionHtml =
      ledger.activeDebts.length === 0
        ? `<div class="settled-banner">All balances in this group are completely settled!</div>`
        : `
          <table>
            <thead>
              <tr>
                <th>From (Owes)</th>
                <th>To (Receives)</th>
                <th class="num">Amount to Pay</th>
              </tr>
            </thead>
            <tbody>
              ${ledger.activeDebts
                .map((d) => {
                  const fromName = esc(SplitwisePdfReportBuilder.getPersonName(peopleMap, d.fromPersonId));
                  const toName = esc(SplitwisePdfReportBuilder.getPersonName(peopleMap, d.toPersonId));
                  return `
                    <tr>
                      <td><strong>${fromName}</strong></td>
                      <td><strong>${toName}</strong></td>
                      <td class="num negative"><strong>${fmt(d.amountMinor)}</strong></td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
            <tfoot>
              <tr class="total-row">
                <td colspan="2">Total Outstanding</td>
                <td class="num negative">${fmt(ledger.outstandingMinor)}</td>
              </tr>
            </tfoot>
          </table>
        `;

    // 3. Category Breakdown
    const categoryRowsHtml =
      ledger.categoryBreakdown.length === 0
        ? `<tr><td colspan="4" class="muted">No expenses recorded yet.</td></tr>`
        : ledger.categoryBreakdown
            .map((cat) => {
              const meta = SplitCategoryRegistry.getMeta(cat.category);
              return `
                <tr>
                  <td>${esc(meta.label)}</td>
                  <td class="num">${cat.expenseCount}</td>
                  <td class="num">${cat.percentage}%</td>
                  <td class="num"><strong>${fmt(cat.totalMinor)}</strong></td>
                </tr>
              `;
            })
            .join('');

    const categoryFooterHtml =
      ledger.categoryBreakdown.length === 0
        ? ''
        : `
            <tfoot>
              <tr class="total-row">
                <td>Total</td>
                <td class="num">${ledger.expenseCount}</td>
                <td class="num">100%</td>
                <td class="num">${fmt(ledger.totalSpentMinor)}</td>
              </tr>
            </tfoot>`;

    // 4. Complete Itemized Expense Ledger
    const expenseRowsHtml =
      groupExpenses.length === 0
        ? `<tr><td colspan="6" class="muted">No expenses recorded in this group.</td></tr>`
        : groupExpenses
            .map((exp) => {
              const catMeta = SplitCategoryRegistry.getMeta(exp.category);
              const payersText = exp.payers
                .map(
                  (p) =>
                    `${esc(SplitwisePdfReportBuilder.getPersonName(peopleMap, p.personId))} (${fmt(p.amountMinor)})`
                )
                .join(', ');
              const splitBreakdownText = exp.participants
                .map(
                  (p) =>
                    `${esc(SplitwisePdfReportBuilder.getPersonName(peopleMap, p.personId))}: ${fmt(p.owedMinor)}`
                )
                .join(' • ');
              const notesHtml = exp.notes ? `<div class="subtext">Note: ${esc(exp.notes)}</div>` : '';
              return `
                <tr>
                  <td style="white-space:nowrap;">${esc(exp.date)}</td>
                  <td>
                    <strong>${esc(exp.title)}</strong>
                    ${notesHtml}
                  </td>
                  <td>${payersText}</td>
                  <td>${esc(catMeta.label)}</td>
                  <td>
                    <div><span class="pill-gray">${esc(exp.splitMode)}</span></div>
                    <div class="subtext">${splitBreakdownText}</div>
                  </td>
                  <td class="num"><strong>${fmt(exp.totalAmountMinor)}</strong></td>
                </tr>
              `;
            })
            .join('');

    const expenseCountLabel = `${ledger.expenseCount} ${ledger.expenseCount === 1 ? 'expense' : 'expenses'}`;

    // 5. Settlements History
    const settlementRowsHtml =
      groupSettlements.length === 0
        ? `<tr><td colspan="5" class="muted">No settlements recorded yet.</td></tr>`
        : groupSettlements
            .map((s) => {
              const dateOnly = esc(s.settledAt.split('T')[0]);
              const fromName = esc(SplitwisePdfReportBuilder.getPersonName(peopleMap, s.fromPersonId));
              const toName = esc(SplitwisePdfReportBuilder.getPersonName(peopleMap, s.toPersonId));
              return `
                <tr>
                  <td style="white-space:nowrap;">${dateOnly}</td>
                  <td>${fromName}</td>
                  <td>${toName}</td>
                  <td>${esc(s.method)}${s.notes ? ` — ${esc(s.notes)}` : ''}</td>
                  <td class="num positive"><strong>${fmt(s.amountMinor)}</strong></td>
                </tr>
              `;
            })
            .join('');

    const settlementFooterHtml =
      groupSettlements.length === 0
        ? ''
        : `
            <tfoot>
              <tr class="total-row">
                <td colspan="4">Total Settled</td>
                <td class="num positive">${fmt(ledger.totalSettledMinor)}</td>
              </tr>
            </tfoot>`;

    const poolSectionHtml = hasPoolActivity
      ? `
  <h2>6. Group Pool (Collected Fund) Ledger</h2>
  <div class="kpi-grid">
    <div class="kpi-card">
      <div class="kpi-label">Pool Collected</div>
      <div class="kpi-value">${fmt(pool.totalCollectedMinor)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Spent from Pool</div>
      <div class="kpi-value">${fmt(pool.totalSpentFromPoolMinor)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Pool Refunded</div>
      <div class="kpi-value">${fmt(pool.totalRefundedMinor)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Pool Remaining</div>
      <div class="kpi-value positive">${fmt(pool.remainingMinor)}</div>
    </div>
  </div>
  <div class="subtext" style="margin-bottom:10px;">Pool Custodian (Cash Holder): <strong>${esc(
    SplitwisePdfReportBuilder.getPersonName(peopleMap, pool.custodianId)
  )}</strong></div>
  <table>
    <thead>
      <tr>
        <th>Date</th>
        <th>Member</th>
        <th>Type</th>
        <th>Method &amp; Notes</th>
        <th class="num">Amount</th>
      </tr>
    </thead>
    <tbody>
      ${
        groupPoolTxs.length === 0
          ? `<tr><td colspan="5" class="muted">No pool contributions or refunds recorded.</td></tr>`
          : groupPoolTxs
              .map((tx) => {
                const memberName = esc(
                  SplitwisePdfReportBuilder.getPersonName(peopleMap, tx.personId)
                );
                const isContrib = tx.type === 'CONTRIBUTION';
                return `
                  <tr>
                    <td style="white-space:nowrap;">${esc(tx.date)}</td>
                    <td><strong>${memberName}</strong></td>
                    <td><span class="${isContrib ? 'pill-green' : 'pill-gray'}">${
                      isContrib ? 'Collection' : 'Refund'
                    }</span></td>
                    <td>${esc(tx.method)}${tx.notes ? ` — ${esc(tx.notes)}` : ''}</td>
                    <td class="num ${isContrib ? 'positive' : ''}"><strong>${
                      isContrib ? '+' : '-'
                    }${fmt(tx.amountMinor)}</strong></td>
                  </tr>
                `;
              })
              .join('')
      }
    </tbody>
  </table>
`
      : '';

    const groupTypeLabel = group.type === 'TRIP' ? 'Trip Group' : 'Daily Shared Expenses';

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Splitwise Report - ${esc(group.name)}</title>
  <style>${SplitwisePdfReportBuilder.getCommonStyles()}</style>
</head>
<body>
  <div class="header">
    <div class="header-top">
      <div>
        <div class="brand-tag">ExpenseTracker • Splitwise Statement</div>
        <h1>${esc(group.name)}</h1>
      </div>
      <span class="badge">${esc(groupTypeLabel)}</span>
    </div>
    ${group.description ? `<div class="meta-row">${esc(group.description)}</div>` : ''}
    <div class="meta-row">
      Members (${group.memberIds.length}): ${memberNamesList}${dateRangeStr}
    </div>
    <div class="meta-row">
      Debt Mode: ${group.simplifyDebts ? 'Simplified Debts (Minimum Transfers)' : 'Direct Pairwise Debts'} • Generated: ${esc(generatedAt)}
    </div>
  </div>

  <div class="kpi-grid">
    <div class="kpi-card kpi-card-primary">
      <div class="kpi-label">Total Expense</div>
      <div class="kpi-value">${fmt(ledger.totalSpentMinor)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Expenses</div>
      <div class="kpi-value">${ledger.expenseCount}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Total Settled</div>
      <div class="kpi-value positive">${fmt(ledger.totalSettledMinor)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Outstanding</div>
      <div class="kpi-value ${ledger.outstandingMinor > 0 ? 'negative' : 'positive'}">${fmt(ledger.outstandingMinor)}</div>
    </div>
  </div>

  <h2>1. Expense Breakdown</h2>
  <table>
    <thead>
      <tr>
        <th>Date</th>
        <th>Description</th>
        <th>Paid By</th>
        <th>Category</th>
        <th>Split Details</th>
        <th class="num">Amount</th>
      </tr>
    </thead>
    <tbody>
      ${expenseRowsHtml}
    </tbody>
    <tfoot>
      <tr class="total-row">
        <td colspan="5">Total Expense (${expenseCountLabel})</td>
        <td class="num">${fmt(ledger.totalSpentMinor)}</td>
      </tr>
    </tfoot>
  </table>

  <h2>2. Who Owes Whom (Settlement Plan)</h2>
  ${debtSectionHtml}

  <h2>3. Member Financial Summary</h2>
  <table>
    <thead>
      <tr>
        <th>Member</th>
        ${hasPoolActivity ? '<th class="num">Pool Net</th>' : ''}
        <th class="num">Total Paid</th>
        <th class="num">Total Share</th>
        <th class="num">Settlements Net</th>
        <th class="num">Final Balance</th>
      </tr>
    </thead>
    <tbody>
      ${memberRowsHtml}
    </tbody>
  </table>

  <h2>4. Category Spending Summary</h2>
  <table>
    <thead>
      <tr>
        <th>Category</th>
        <th class="num">Count</th>
        <th class="num">Share</th>
        <th class="num">Total</th>
      </tr>
    </thead>
    <tbody>
      ${categoryRowsHtml}
    </tbody>
    ${categoryFooterHtml}
  </table>

  <h2>5. Recorded Settlements History</h2>
  <table>
    <thead>
      <tr>
        <th>Date</th>
        <th>Paid By</th>
        <th>Paid To</th>
        <th>Method &amp; Notes</th>
        <th class="num">Amount</th>
      </tr>
    </thead>
    <tbody>
      ${settlementRowsHtml}
    </tbody>
    ${settlementFooterHtml}
  </table>
  ${poolSectionHtml}

  <div class="footer">
    <span>Calculated in exact minor currency units (zero rounding drift)</span>
    <span>Generated by ExpenseTracker Splitwise</span>
  </div>
</body>
</html>`;
  }

  /**
   * Builds a consolidated HTML report across all Splitwise groups for the Overview tab.
   */
  public static buildOverallOverviewReportHtml(params: {
    groups: SplitGroupModel[];
    people: SplitPersonModel[];
    expenses: SplitExpenseModel[];
    settlements: SplitSettlementModel[];
    poolTransactions?: SplitPoolTransactionModel[];
    currencySymbol: string;
    generatedAtIso?: string;
  }): string {
    const { groups, people, expenses, settlements, currencySymbol } = params;
    const poolTransactions = params.poolTransactions || [];
    const esc = SplitwisePdfReportBuilder.escapeHtml;
    const fmt = (minor: number, signed: boolean = false) =>
      esc(SplitwiseCalculationEngine.formatMinorAmount(minor, currencySymbol, { signed, forceDecimals: true }));

    const peopleMap = new Map<string, SplitPersonModel>();
    people.forEach((p) => peopleMap.set(p.id, p));

    const groupsMap = new Map<string, SplitGroupModel>();
    groups.forEach((g) => groupsMap.set(g.id, g));

    const overview = SplitwiseCalculationEngine.computeGlobalOverview(
      groups,
      expenses,
      settlements,
      'me',
      poolTransactions
    );
    const generatedAt = params.generatedAtIso
      ? new Date(params.generatedAtIso).toLocaleString('en-IN')
      : new Date().toLocaleString('en-IN');

    const sortedExpenses = [...expenses].sort((a, b) => a.date.localeCompare(b.date));
    const totalCombinedSpend = sortedExpenses.reduce((sum, e) => sum + e.totalAmountMinor, 0);
    const totalExpenseCountLabel = `${sortedExpenses.length} ${
      sortedExpenses.length === 1 ? 'expense' : 'expenses'
    }`;

    const allExpenseRowsHtml =
      sortedExpenses.length === 0
        ? `<tr><td colspan="6" class="muted">No expenses recorded yet.</td></tr>`
        : sortedExpenses
            .map((exp) => {
              const grp = groupsMap.get(exp.groupId);
              const catMeta = SplitCategoryRegistry.getMeta(exp.category);
              const payersText = exp.payers
                .map(
                  (p) =>
                    `${esc(SplitwisePdfReportBuilder.getPersonName(peopleMap, p.personId))} (${fmt(p.amountMinor)})`
                )
                .join(', ');
              const notesHtml = exp.notes ? `<div class="subtext">Note: ${esc(exp.notes)}</div>` : '';
              return `
                <tr>
                  <td style="white-space:nowrap;">${esc(exp.date)}</td>
                  <td>${esc(grp?.name || 'Unknown Group')}</td>
                  <td>
                    <strong>${esc(exp.title)}</strong>
                    ${notesHtml}
                  </td>
                  <td>${payersText}</td>
                  <td>${esc(catMeta.label)}</td>
                  <td class="num"><strong>${fmt(exp.totalAmountMinor)}</strong></td>
                </tr>
              `;
            })
            .join('');

    const allGroupDebts: Array<{
      groupName: string;
      fromPersonId: string;
      toPersonId: string;
      amountMinor: number;
    }> = [];
    let totalOutstandingAllGroupsMinor = 0;
    for (const g of groups) {
      const ledger = overview.groupLedgers.get(g.id);
      if (!ledger) continue;
      for (const debt of ledger.activeDebts) {
        allGroupDebts.push({
          groupName: g.name,
          fromPersonId: debt.fromPersonId,
          toPersonId: debt.toPersonId,
          amountMinor: debt.amountMinor,
        });
        totalOutstandingAllGroupsMinor += debt.amountMinor;
      }
    }

    const overallDebtSectionHtml =
      allGroupDebts.length === 0
        ? `<div class="settled-banner">All balances across every group are completely settled!</div>`
        : `
          <table>
            <thead>
              <tr>
                <th>Group</th>
                <th>From (Owes)</th>
                <th>To (Receives)</th>
                <th class="num">Amount to Pay</th>
              </tr>
            </thead>
            <tbody>
              ${allGroupDebts
                .map((d) => {
                  const fromName = esc(SplitwisePdfReportBuilder.getPersonName(peopleMap, d.fromPersonId));
                  const toName = esc(SplitwisePdfReportBuilder.getPersonName(peopleMap, d.toPersonId));
                  return `
                    <tr>
                      <td>${esc(d.groupName)}</td>
                      <td><strong>${fromName}</strong></td>
                      <td><strong>${toName}</strong></td>
                      <td class="num negative"><strong>${fmt(d.amountMinor)}</strong></td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
            <tfoot>
              <tr class="total-row">
                <td colspan="3">Total Outstanding</td>
                <td class="num negative">${fmt(totalOutstandingAllGroupsMinor)}</td>
              </tr>
            </tfoot>
          </table>
        `;

    const personRowsHtml =
      overview.personBalances.length === 0
        ? `<tr><td colspan="3" class="muted">All balances across every group are settled!</td></tr>`
        : overview.personBalances
            .map((pb) => {
              const name = esc(SplitwisePdfReportBuilder.getPersonName(peopleMap, pb.personId));
              const groupBreakdown = pb.groupDetails
                .map(
                  (gd) =>
                    `${esc(gd.groupName)}: ${
                      gd.netWithMeMinor > 0
                        ? `owes you ${fmt(gd.netWithMeMinor)}`
                        : `you owe ${fmt(Math.abs(gd.netWithMeMinor))}`
                    }`
                )
                .join(' • ');
              const badge =
                pb.netWithMeMinor > 0
                  ? `<span class="pill-green">Owes You ${fmt(pb.netWithMeMinor)}</span>`
                  : pb.netWithMeMinor < 0
                  ? `<span class="pill-red">You Owe ${fmt(Math.abs(pb.netWithMeMinor))}</span>`
                  : `<span class="pill-gray">Settled</span>`;

              return `
                <tr>
                  <td><strong>${name}</strong></td>
                  <td><div class="subtext">${groupBreakdown}</div></td>
                  <td class="num">${badge}</td>
                </tr>
              `;
            })
            .join('');

    const groupRowsHtml =
      groups.length === 0
        ? `<tr><td colspan="5" class="muted">No groups created yet.</td></tr>`
        : groups
            .map((g) => {
              const ledger = overview.groupLedgers.get(g.id);
              const mySummary = ledger?.memberSummaries.find((m) => m.personId === 'me');
              const myNet = mySummary ? mySummary.netBalanceMinor : 0;
              const myBadge =
                myNet > 0
                  ? `<span class="pill-green">Owed ${fmt(myNet)}</span>`
                  : myNet < 0
                  ? `<span class="pill-red">Owe ${fmt(Math.abs(myNet))}</span>`
                  : `<span class="pill-gray">Settled</span>`;

              return `
                <tr>
                  <td><strong>${esc(g.name)}</strong></td>
                  <td>${g.type === 'TRIP' ? 'Trip' : 'Daily'}</td>
                  <td class="num">${g.memberIds.length}</td>
                  <td class="num">${fmt(ledger ? ledger.totalSpentMinor : 0)}</td>
                  <td class="num">${myBadge}</td>
                </tr>
              `;
            })
            .join('');

    const groupsFooterHtml =
      groups.length === 0
        ? ''
        : `
            <tfoot>
              <tr class="total-row">
                <td colspan="3">Total Spend Across Groups</td>
                <td class="num">${fmt(totalCombinedSpend)}</td>
                <td></td>
              </tr>
            </tfoot>`;

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Splitwise Overall Report</title>
  <style>${SplitwisePdfReportBuilder.getCommonStyles()}</style>
</head>
<body>
  <div class="header">
    <div class="header-top">
      <div>
        <div class="brand-tag">ExpenseTracker • Splitwise Consolidated Summary</div>
        <h1>Overall Splitwise Report</h1>
      </div>
      <span class="badge">${groups.length} Groups</span>
    </div>
    <div class="meta-row">Generated: ${esc(generatedAt)} • Total Tracked Group Spend: ${fmt(totalCombinedSpend)}</div>
  </div>

  <div class="kpi-grid">
    <div class="kpi-card kpi-card-primary">
      <div class="kpi-label">Total Expense</div>
      <div class="kpi-value">${fmt(totalCombinedSpend)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Owed to You</div>
      <div class="kpi-value positive">${fmt(overview.totalOwedToMeMinor)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">You Owe</div>
      <div class="kpi-value negative">${fmt(overview.totalIOweMinor)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Net Balance</div>
      <div class="kpi-value ${overview.netBalanceMinor >= 0 ? 'positive' : 'negative'}">${fmt(overview.netBalanceMinor, true)}</div>
    </div>
  </div>

  <h2>1. All Expenses</h2>
  <table>
    <thead>
      <tr>
        <th>Date</th>
        <th>Group</th>
        <th>Description</th>
        <th>Paid By</th>
        <th>Category</th>
        <th class="num">Amount</th>
      </tr>
    </thead>
    <tbody>
      ${allExpenseRowsHtml}
    </tbody>
    <tfoot>
      <tr class="total-row">
        <td colspan="5">Total Expense (${totalExpenseCountLabel})</td>
        <td class="num">${fmt(totalCombinedSpend)}</td>
      </tr>
    </tfoot>
  </table>

  <h2>2. Who Owes Whom (Across All Groups)</h2>
  ${overallDebtSectionHtml}

  <h2>3. Per-Person Balance Overview</h2>
  <table>
    <thead>
      <tr>
        <th>Person</th>
        <th>Group Breakdown</th>
        <th class="num">Net Status</th>
      </tr>
    </thead>
    <tbody>
      ${personRowsHtml}
    </tbody>
  </table>

  <h2>4. Groups Summary</h2>
  <table>
    <thead>
      <tr>
        <th>Group Name</th>
        <th>Type</th>
        <th class="num">Members</th>
        <th class="num">Total Spend</th>
        <th class="num">Your Position</th>
      </tr>
    </thead>
    <tbody>
      ${groupRowsHtml}
    </tbody>
    ${groupsFooterHtml}
  </table>

  <div class="footer">
    <span>Calculated in exact minor currency units (zero rounding drift)</span>
    <span>Generated by ExpenseTracker Splitwise</span>
  </div>
</body>
</html>`;
  }
}
