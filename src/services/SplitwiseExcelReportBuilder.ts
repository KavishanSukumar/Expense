import {
  SplitGroupModel,
  SplitPersonModel,
  SplitExpenseModel,
  SplitSettlementModel,
  SplitPoolTransactionModel,
  SplitCategoryRegistry,
} from '../types/splitwise';
import { SplitwiseCalculationEngine } from './SplitwiseCalculationEngine';

export interface ExcelCell {
  type: 'string' | 'number';
  value: string | number;
  styleIndex?: number;
}

export interface ExcelSheetDefinition {
  name: string;
  rows: ExcelCell[][];
}

interface ZipEntry {
  name: string;
  data: Uint8Array;
}

export class SplitwiseExcelReportBuilder {
  private static readonly MAX_ROWS_PER_SHEET = 10000;
  private static readonly MAX_SUMMARY_EXPENSE_ROWS = 9000;
  private static readonly BASE64_ALPHABET =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  private static crcTableCache: Uint32Array | null = null;

  private static readonly STYLE_NORMAL = 0;
  private static readonly STYLE_HEADER = 1;
  private static readonly STYLE_AMOUNT = 2;
  private static readonly STYLE_TITLE = 3;
  private static readonly STYLE_TOTAL_LABEL = 4;
  private static readonly STYLE_TOTAL_AMOUNT = 5;

  /**
   * OWASP A03 (XML Injection / XXE prevention):
   * Strips invalid XML 1.0 control characters and escapes all XML markup delimiters.
   */
  public static escapeXml(raw: string | undefined | null): string {
    if (raw === undefined || raw === null) return '';
    return String(raw)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  /**
   * OWASP A03 / CWE-1236 (CSV / Excel Formula & DDE Injection prevention):
   * Neutralizes text values that begin with formula trigger characters (=, +, -, @, tab, CR),
   * even when preceded by whitespace, so Excel treats them strictly as inert text.
   */
  public static neutralizeFormulaInjection(raw: string | undefined | null): string {
    if (raw === undefined || raw === null) return '';
    const cleaned = String(raw).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
    if (!cleaned) return '';
    if (/^[\s]*[=+\-@\t\r]/.test(cleaned)) {
      return `'${cleaned}`;
    }
    return cleaned;
  }

  /**
   * OWASP A08 / Path Traversal prevention:
   * Produces a clean, filesystem-safe .xlsx filename with strict allowlist characters.
   */
  public static sanitizeExcelFilename(rawTitle: string): string {
    const safeBase = String(rawTitle || 'Splitwise_Report')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48);
    const today = new Date().toISOString().split('T')[0];
    return `Splitwise_${safeBase || 'Report'}_${today}.xlsx`;
  }

  /**
   * Enforces Excel worksheet tab rules:
   * - Strips illegal characters (: \ / ? * [ ]) and control chars
   * - Removes leading/trailing single quotes
   * - Enforces max length of 31 characters and uniqueness across sheets
   */
  public static sanitizeSheetName(rawName: string, usedNames?: Set<string>): string {
    let clean = String(rawName || 'Sheet')
      .replace(/[\u0000-\u001F\u007F]/g, '')
      .replace(/[:\\/?*\[\]]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^'+|'+$/g, '');

    if (!clean) {
      clean = 'Sheet';
    }
    clean = clean.slice(0, 31).trim() || 'Sheet';

    if (!usedNames) {
      return clean;
    }

    let candidate = clean;
    let suffix = 2;
    while (usedNames.has(candidate.toLowerCase())) {
      const suffixTag = `_${suffix}`;
      candidate = `${clean.slice(0, 31 - suffixTag.length)}${suffixTag}`;
      suffix += 1;
    }
    usedNames.add(candidate.toLowerCase());
    return candidate;
  }

  private static textCell(value: string | undefined | null, styleIndex: number = SplitwiseExcelReportBuilder.STYLE_NORMAL): ExcelCell {
    return {
      type: 'string',
      value: SplitwiseExcelReportBuilder.neutralizeFormulaInjection(value),
      styleIndex,
    };
  }

  private static headerCell(value: string): ExcelCell {
    return SplitwiseExcelReportBuilder.textCell(value, SplitwiseExcelReportBuilder.STYLE_HEADER);
  }

  private static titleCell(value: string): ExcelCell {
    return SplitwiseExcelReportBuilder.textCell(value, SplitwiseExcelReportBuilder.STYLE_TITLE);
  }

  private static totalLabelCell(value: string): ExcelCell {
    return SplitwiseExcelReportBuilder.textCell(value, SplitwiseExcelReportBuilder.STYLE_TOTAL_LABEL);
  }

  private static amountCell(minorUnits: number): ExcelCell {
    const major = SplitwiseCalculationEngine.fromMinorUnits(minorUnits);
    const safeNumber = Number.isFinite(major) ? Number(major.toFixed(2)) : 0;
    return {
      type: 'number',
      value: safeNumber,
      styleIndex: SplitwiseExcelReportBuilder.STYLE_AMOUNT,
    };
  }

  private static totalAmountCell(minorUnits: number): ExcelCell {
    const major = SplitwiseCalculationEngine.fromMinorUnits(minorUnits);
    const safeNumber = Number.isFinite(major) ? Number(major.toFixed(2)) : 0;
    return {
      type: 'number',
      value: safeNumber,
      styleIndex: SplitwiseExcelReportBuilder.STYLE_TOTAL_AMOUNT,
    };
  }

  private static integerCell(value: number): ExcelCell {
    const safeInt = Number.isFinite(value) ? Math.round(value) : 0;
    return {
      type: 'number',
      value: safeInt,
      styleIndex: SplitwiseExcelReportBuilder.STYLE_NORMAL,
    };
  }

  private static getPersonName(peopleMap: Map<string, SplitPersonModel>, personId: string): string {
    if (SplitwiseCalculationEngine.isPoolPayer(personId)) {
      return 'Group Pool';
    }
    const person = peopleMap.get(personId);
    if (!person) return 'Unknown Member';
    return person.isCurrentUser ? `${person.name} (You)` : person.name;
  }

  private static formatCurrencyLabel(currencySymbol: string): string {
    return currencySymbol && currencySymbol.trim() ? currencySymbol.trim() : 'INR';
  }

  /**
   * Builds a multi-sheet .xlsx workbook for a single Splitwise group (Base64 encoded).
   */
  public static buildGroupWorkbookBase64(params: {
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
    const generatedAt = (params.generatedAtIso || new Date().toISOString())
      .replace('T', ' ')
      .slice(0, 16);
    const currencyLabel = SplitwiseExcelReportBuilder.formatCurrencyLabel(currencySymbol);

    const peopleMap = new Map<string, SplitPersonModel>();
    for (const p of people) {
      peopleMap.set(p.id, p);
    }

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

    const dateRange =
      group.startDate && group.endDate
        ? `${group.startDate} to ${group.endDate}`
        : group.startDate
        ? `From ${group.startDate}`
        : 'Ongoing';

    const memberNamesList = group.memberIds
      .map((id) => SplitwiseExcelReportBuilder.getPersonName(peopleMap, id))
      .join(', ');

    const expenseCountLabel = `${ledger.expenseCount} ${
      ledger.expenseCount === 1 ? 'expense' : 'expenses'
    }`;

    const expenseHeaders: ExcelCell[] = [
      SplitwiseExcelReportBuilder.headerCell('Date'),
      SplitwiseExcelReportBuilder.headerCell('Title'),
      SplitwiseExcelReportBuilder.headerCell('Paid By'),
      SplitwiseExcelReportBuilder.headerCell(`Amount (${currencyLabel})`),
      SplitwiseExcelReportBuilder.headerCell('Category'),
      SplitwiseExcelReportBuilder.headerCell('Split Mode'),
      SplitwiseExcelReportBuilder.headerCell('Split Details'),
      SplitwiseExcelReportBuilder.headerCell('Notes'),
    ];

    const buildGroupExpenseRow = (exp: SplitExpenseModel): ExcelCell[] => {
      const catMeta = SplitCategoryRegistry.getMeta(exp.category);
      const payersText = exp.payers
        .map(
          (p) =>
            `${SplitwiseExcelReportBuilder.getPersonName(peopleMap, p.personId)} (${SplitwiseCalculationEngine.fromMinorUnits(p.amountMinor).toFixed(2)})`
        )
        .join(', ');
      const splitDetailsText = exp.participants
        .map(
          (part) =>
            `${SplitwiseExcelReportBuilder.getPersonName(peopleMap, part.personId)}: ${SplitwiseCalculationEngine.fromMinorUnits(part.owedMinor).toFixed(2)}`
        )
        .join(', ');

      return [
        SplitwiseExcelReportBuilder.textCell(exp.date),
        SplitwiseExcelReportBuilder.textCell(exp.title),
        SplitwiseExcelReportBuilder.textCell(payersText),
        SplitwiseExcelReportBuilder.amountCell(exp.totalAmountMinor),
        SplitwiseExcelReportBuilder.textCell(catMeta.label),
        SplitwiseExcelReportBuilder.textCell(exp.splitMode),
        SplitwiseExcelReportBuilder.textCell(splitDetailsText),
        SplitwiseExcelReportBuilder.textCell(exp.notes || ''),
      ];
    };

    const expenseEndTotalRow: ExcelCell[] = [
      SplitwiseExcelReportBuilder.totalLabelCell('Total Expense'),
      SplitwiseExcelReportBuilder.totalLabelCell(expenseCountLabel),
      SplitwiseExcelReportBuilder.totalLabelCell(''),
      SplitwiseExcelReportBuilder.totalAmountCell(ledger.totalSpentMinor),
      SplitwiseExcelReportBuilder.totalLabelCell(''),
      SplitwiseExcelReportBuilder.totalLabelCell(''),
      SplitwiseExcelReportBuilder.totalLabelCell(''),
      SplitwiseExcelReportBuilder.totalLabelCell(''),
    ];

    const debtHeaderRow: ExcelCell[] = [
      SplitwiseExcelReportBuilder.headerCell('From (Owes)'),
      SplitwiseExcelReportBuilder.headerCell('To (Receives)'),
      SplitwiseExcelReportBuilder.headerCell(`Amount (${currencyLabel})`),
      SplitwiseExcelReportBuilder.headerCell('Currency'),
    ];

    const debtBodyRows: ExcelCell[][] =
      ledger.activeDebts.length === 0
        ? [[SplitwiseExcelReportBuilder.textCell('All balances in this group are completely settled!')]]
        : [
            ...ledger.activeDebts.map((debt) => [
              SplitwiseExcelReportBuilder.textCell(
                SplitwiseExcelReportBuilder.getPersonName(peopleMap, debt.fromPersonId)
              ),
              SplitwiseExcelReportBuilder.textCell(
                SplitwiseExcelReportBuilder.getPersonName(peopleMap, debt.toPersonId)
              ),
              SplitwiseExcelReportBuilder.amountCell(debt.amountMinor),
              SplitwiseExcelReportBuilder.textCell(currencyLabel),
            ]),
            [
              SplitwiseExcelReportBuilder.totalLabelCell('Total Outstanding'),
              SplitwiseExcelReportBuilder.totalLabelCell(''),
              SplitwiseExcelReportBuilder.totalAmountCell(ledger.outstandingMinor),
              SplitwiseExcelReportBuilder.totalLabelCell(currencyLabel),
            ],
          ];

    // Sheet 1: Overview (Primary Report: Total Expense on top -> Expenses Table + End Total -> Who Owes Whom)
    const overviewRows: ExcelCell[][] = [
      [SplitwiseExcelReportBuilder.titleCell(`${group.name} - Splitwise Group Report`)],
      [],
      [
        SplitwiseExcelReportBuilder.totalLabelCell(`Total Expense (${currencyLabel})`),
        SplitwiseExcelReportBuilder.totalAmountCell(ledger.totalSpentMinor),
      ],
      [
        SplitwiseExcelReportBuilder.textCell('Expenses Count'),
        SplitwiseExcelReportBuilder.integerCell(ledger.expenseCount),
      ],
      [
        SplitwiseExcelReportBuilder.textCell(`Total Settled (${currencyLabel})`),
        SplitwiseExcelReportBuilder.amountCell(ledger.totalSettledMinor),
      ],
      [
        SplitwiseExcelReportBuilder.textCell(`Outstanding Balance (${currencyLabel})`),
        SplitwiseExcelReportBuilder.amountCell(ledger.outstandingMinor),
      ],
      [
        SplitwiseExcelReportBuilder.textCell('Members'),
        SplitwiseExcelReportBuilder.textCell(memberNamesList),
      ],
      [
        SplitwiseExcelReportBuilder.textCell('Group Type'),
        SplitwiseExcelReportBuilder.textCell(group.type === 'TRIP' ? 'Trip / Outing' : 'Daily & Groceries'),
      ],
      [SplitwiseExcelReportBuilder.textCell('Date Range'), SplitwiseExcelReportBuilder.textCell(dateRange)],
      [
        SplitwiseExcelReportBuilder.textCell('Simplify Debts'),
        SplitwiseExcelReportBuilder.textCell(group.simplifyDebts ? 'Enabled' : 'Disabled'),
      ],
      [SplitwiseExcelReportBuilder.textCell('Generated At (UTC)'), SplitwiseExcelReportBuilder.textCell(generatedAt)],
    ];

    if (group.description) {
      overviewRows.push([
        SplitwiseExcelReportBuilder.textCell('Description'),
        SplitwiseExcelReportBuilder.textCell(group.description),
      ]);
    }

    if (hasPoolActivity) {
      overviewRows.push(
        [
          SplitwiseExcelReportBuilder.textCell(`Pool Collected (${currencyLabel})`),
          SplitwiseExcelReportBuilder.amountCell(pool.totalCollectedMinor),
        ],
        [
          SplitwiseExcelReportBuilder.textCell(`Pool Spent (${currencyLabel})`),
          SplitwiseExcelReportBuilder.amountCell(pool.totalSpentFromPoolMinor),
        ],
        [
          SplitwiseExcelReportBuilder.textCell(`Pool Remaining (${currencyLabel})`),
          SplitwiseExcelReportBuilder.amountCell(pool.remainingMinor),
        ],
        [
          SplitwiseExcelReportBuilder.textCell('Pool Custodian'),
          SplitwiseExcelReportBuilder.textCell(
            SplitwiseExcelReportBuilder.getPersonName(peopleMap, pool.custodianId)
          ),
        ]
      );
    }

    // Individual Expenses Table + End Total on Sheet 1
    overviewRows.push([]);
    overviewRows.push([SplitwiseExcelReportBuilder.titleCell('Expenses')]);
    overviewRows.push(expenseHeaders);
    if (groupExpenses.length === 0) {
      overviewRows.push([SplitwiseExcelReportBuilder.textCell('No expenses recorded in this group.')]);
    } else {
      for (const exp of groupExpenses.slice(0, SplitwiseExcelReportBuilder.MAX_SUMMARY_EXPENSE_ROWS)) {
        overviewRows.push(buildGroupExpenseRow(exp));
      }
    }
    overviewRows.push(expenseEndTotalRow);

    // Next Table: Who Owes Whom on Sheet 1
    overviewRows.push([]);
    overviewRows.push([SplitwiseExcelReportBuilder.titleCell('Who Owes Whom')]);
    overviewRows.push(debtHeaderRow);
    for (const row of debtBodyRows) {
      overviewRows.push(row);
    }

    // Sheet 2: Expenses (Dedicated sheet with Total Expense on top & End Total row at bottom)
    const expenseRows: ExcelCell[][] = [
      [
        SplitwiseExcelReportBuilder.totalLabelCell(`Total Expense (${currencyLabel})`),
        SplitwiseExcelReportBuilder.totalLabelCell(expenseCountLabel),
        SplitwiseExcelReportBuilder.totalLabelCell(''),
        SplitwiseExcelReportBuilder.totalAmountCell(ledger.totalSpentMinor),
      ],
      [],
      expenseHeaders,
    ];

    if (groupExpenses.length === 0) {
      expenseRows.push([SplitwiseExcelReportBuilder.textCell('No expenses recorded in this group.')]);
    } else {
      for (const exp of groupExpenses.slice(0, SplitwiseExcelReportBuilder.MAX_ROWS_PER_SHEET - 5)) {
        expenseRows.push(buildGroupExpenseRow(exp));
      }
    }
    expenseRows.push(expenseEndTotalRow);

    // Sheet 3: Who Owes Whom (Dedicated sheet)
    const debtRows: ExcelCell[][] = [debtHeaderRow, ...debtBodyRows];

    // Sheet 4: Member Balances
    const memberRows: ExcelCell[][] = [
      [
        SplitwiseExcelReportBuilder.headerCell('Member'),
        SplitwiseExcelReportBuilder.headerCell('Role'),
        SplitwiseExcelReportBuilder.headerCell(`Pool Added (${currencyLabel})`),
        SplitwiseExcelReportBuilder.headerCell(`Pool Refunded (${currencyLabel})`),
        SplitwiseExcelReportBuilder.headerCell(`Pool Cash Held (${currencyLabel})`),
        SplitwiseExcelReportBuilder.headerCell(`Paid Personally (${currencyLabel})`),
        SplitwiseExcelReportBuilder.headerCell(`Share (${currencyLabel})`),
        SplitwiseExcelReportBuilder.headerCell(`Settled Paid (${currencyLabel})`),
        SplitwiseExcelReportBuilder.headerCell(`Settled Received (${currencyLabel})`),
        SplitwiseExcelReportBuilder.headerCell(`Net Balance (${currencyLabel})`),
        SplitwiseExcelReportBuilder.headerCell('Status'),
      ],
    ];

    for (const ms of ledger.memberSummaries) {
      const person = peopleMap.get(ms.personId);
      const status =
        ms.netBalanceMinor > 0
          ? 'Gets back'
          : ms.netBalanceMinor < 0
          ? 'Owes'
          : 'Settled';
      memberRows.push([
        SplitwiseExcelReportBuilder.textCell(SplitwiseExcelReportBuilder.getPersonName(peopleMap, ms.personId)),
        SplitwiseExcelReportBuilder.textCell(person?.isCurrentUser ? 'You' : 'Member'),
        SplitwiseExcelReportBuilder.amountCell(ms.totalPoolContributedMinor),
        SplitwiseExcelReportBuilder.amountCell(ms.totalPoolRefundedMinor),
        SplitwiseExcelReportBuilder.amountCell(ms.poolCashHeldMinor),
        SplitwiseExcelReportBuilder.amountCell(ms.totalPaidMinor),
        SplitwiseExcelReportBuilder.amountCell(ms.totalShareMinor),
        SplitwiseExcelReportBuilder.amountCell(ms.settlementsPaidMinor),
        SplitwiseExcelReportBuilder.amountCell(ms.settlementsReceivedMinor),
        SplitwiseExcelReportBuilder.amountCell(ms.netBalanceMinor),
        SplitwiseExcelReportBuilder.textCell(status),
      ]);
    }

    // Sheet 5: Category Breakdown
    const categoryRows: ExcelCell[][] = [
      [
        SplitwiseExcelReportBuilder.headerCell('Category'),
        SplitwiseExcelReportBuilder.headerCell('Expenses'),
        SplitwiseExcelReportBuilder.headerCell(`Total (${currencyLabel})`),
        SplitwiseExcelReportBuilder.headerCell('Share (%)'),
      ],
    ];

    if (ledger.categoryBreakdown.length === 0) {
      categoryRows.push([SplitwiseExcelReportBuilder.textCell('No expenses recorded yet.')]);
    } else {
      for (const cat of ledger.categoryBreakdown) {
        const meta = SplitCategoryRegistry.getMeta(cat.category);
        categoryRows.push([
          SplitwiseExcelReportBuilder.textCell(meta.label),
          SplitwiseExcelReportBuilder.integerCell(cat.expenseCount),
          SplitwiseExcelReportBuilder.amountCell(cat.totalMinor),
          {
            type: 'number',
            value: Number.isFinite(cat.percentage) ? Number(cat.percentage.toFixed(1)) : 0,
            styleIndex: SplitwiseExcelReportBuilder.STYLE_AMOUNT,
          },
        ]);
      }
      categoryRows.push([
        SplitwiseExcelReportBuilder.totalLabelCell('Total'),
        SplitwiseExcelReportBuilder.integerCell(ledger.expenseCount),
        SplitwiseExcelReportBuilder.totalAmountCell(ledger.totalSpentMinor),
        {
          type: 'number',
          value: 100,
          styleIndex: SplitwiseExcelReportBuilder.STYLE_TOTAL_AMOUNT,
        },
      ]);
    }

    // Sheet 6: Settlements
    const settlementRows: ExcelCell[][] = [
      [
        SplitwiseExcelReportBuilder.headerCell('Date'),
        SplitwiseExcelReportBuilder.headerCell('Paid By'),
        SplitwiseExcelReportBuilder.headerCell('Paid To'),
        SplitwiseExcelReportBuilder.headerCell(`Amount (${currencyLabel})`),
        SplitwiseExcelReportBuilder.headerCell('Method'),
        SplitwiseExcelReportBuilder.headerCell('Notes'),
      ],
    ];

    for (const st of groupSettlements.slice(0, SplitwiseExcelReportBuilder.MAX_ROWS_PER_SHEET - 2)) {
      settlementRows.push([
        SplitwiseExcelReportBuilder.textCell(st.settledAt.slice(0, 10)),
        SplitwiseExcelReportBuilder.textCell(SplitwiseExcelReportBuilder.getPersonName(peopleMap, st.fromPersonId)),
        SplitwiseExcelReportBuilder.textCell(SplitwiseExcelReportBuilder.getPersonName(peopleMap, st.toPersonId)),
        SplitwiseExcelReportBuilder.amountCell(st.amountMinor),
        SplitwiseExcelReportBuilder.textCell(st.method),
        SplitwiseExcelReportBuilder.textCell(st.notes || ''),
      ]);
    }
    if (groupSettlements.length > 0) {
      settlementRows.push([
        SplitwiseExcelReportBuilder.totalLabelCell('Total Settled'),
        SplitwiseExcelReportBuilder.totalLabelCell(''),
        SplitwiseExcelReportBuilder.totalLabelCell(''),
        SplitwiseExcelReportBuilder.totalAmountCell(ledger.totalSettledMinor),
        SplitwiseExcelReportBuilder.totalLabelCell(''),
        SplitwiseExcelReportBuilder.totalLabelCell(''),
      ]);
    }

    // Sheet 7: Pool Transactions
    const poolRows: ExcelCell[][] = [
      [
        SplitwiseExcelReportBuilder.headerCell('Date'),
        SplitwiseExcelReportBuilder.headerCell('Member'),
        SplitwiseExcelReportBuilder.headerCell('Type'),
        SplitwiseExcelReportBuilder.headerCell(`Amount (${currencyLabel})`),
        SplitwiseExcelReportBuilder.headerCell('Method'),
        SplitwiseExcelReportBuilder.headerCell('Notes'),
      ],
    ];

    for (const tx of groupPoolTxs.slice(0, SplitwiseExcelReportBuilder.MAX_ROWS_PER_SHEET - 1)) {
      poolRows.push([
        SplitwiseExcelReportBuilder.textCell(tx.date),
        SplitwiseExcelReportBuilder.textCell(
          SplitwiseExcelReportBuilder.getPersonName(peopleMap, tx.personId)
        ),
        SplitwiseExcelReportBuilder.textCell(
          tx.type === 'CONTRIBUTION' ? 'Collection' : 'Refund'
        ),
        SplitwiseExcelReportBuilder.amountCell(tx.amountMinor),
        SplitwiseExcelReportBuilder.textCell(tx.method),
        SplitwiseExcelReportBuilder.textCell(tx.notes || ''),
      ]);
    }

    const sheets: ExcelSheetDefinition[] = [
      { name: 'Overview', rows: overviewRows },
      { name: 'Expenses', rows: expenseRows },
      { name: 'Who Owes Whom', rows: debtRows },
      { name: 'Member Balances', rows: memberRows },
      { name: 'Category Breakdown', rows: categoryRows },
      { name: 'Settlements', rows: settlementRows },
      { name: 'Pool Transactions', rows: poolRows },
    ];

    return SplitwiseExcelReportBuilder.buildWorkbookBase64(sheets);
  }

  /**
   * Builds a consolidated multi-sheet .xlsx workbook across all Splitwise groups (Base64 encoded).
   */
  public static buildOverallWorkbookBase64(params: {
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
    const generatedAt = (params.generatedAtIso || new Date().toISOString())
      .replace('T', ' ')
      .slice(0, 16);
    const currencyLabel = SplitwiseExcelReportBuilder.formatCurrencyLabel(currencySymbol);

    const peopleMap = new Map<string, SplitPersonModel>();
    for (const p of people) {
      peopleMap.set(p.id, p);
    }

    const groupsMap = new Map<string, SplitGroupModel>();
    for (const g of groups) {
      groupsMap.set(g.id, g);
    }

    const overview = SplitwiseCalculationEngine.computeGlobalOverview(
      groups,
      expenses,
      settlements,
      'me',
      poolTransactions
    );

    const sortedExpenses = [...expenses].sort((a, b) => a.date.localeCompare(b.date));
    const totalGroupSpendMinor = sortedExpenses.reduce((sum, e) => sum + e.totalAmountMinor, 0);
    const totalExpenseCountLabel = `${sortedExpenses.length} ${
      sortedExpenses.length === 1 ? 'expense' : 'expenses'
    }`;

    const activeGroupsCount = groups.filter((g) => !g.isArchived).length;
    const archivedGroupsCount = groups.length - activeGroupsCount;

    const allExpenseHeaders: ExcelCell[] = [
      SplitwiseExcelReportBuilder.headerCell('Date'),
      SplitwiseExcelReportBuilder.headerCell('Group'),
      SplitwiseExcelReportBuilder.headerCell('Title'),
      SplitwiseExcelReportBuilder.headerCell('Paid By'),
      SplitwiseExcelReportBuilder.headerCell(`Amount (${currencyLabel})`),
      SplitwiseExcelReportBuilder.headerCell('Category'),
      SplitwiseExcelReportBuilder.headerCell('Split Mode'),
      SplitwiseExcelReportBuilder.headerCell('Notes'),
    ];

    const buildOverallExpenseRow = (exp: SplitExpenseModel): ExcelCell[] => {
      const grp = groupsMap.get(exp.groupId);
      const catMeta = SplitCategoryRegistry.getMeta(exp.category);
      const payersText = exp.payers
        .map(
          (p) =>
            `${SplitwiseExcelReportBuilder.getPersonName(peopleMap, p.personId)} (${SplitwiseCalculationEngine.fromMinorUnits(p.amountMinor).toFixed(2)})`
        )
        .join(', ');
      return [
        SplitwiseExcelReportBuilder.textCell(exp.date),
        SplitwiseExcelReportBuilder.textCell(grp?.name || 'Unknown Group'),
        SplitwiseExcelReportBuilder.textCell(exp.title),
        SplitwiseExcelReportBuilder.textCell(payersText),
        SplitwiseExcelReportBuilder.amountCell(exp.totalAmountMinor),
        SplitwiseExcelReportBuilder.textCell(catMeta.label),
        SplitwiseExcelReportBuilder.textCell(exp.splitMode),
        SplitwiseExcelReportBuilder.textCell(exp.notes || ''),
      ];
    };

    const allExpensesEndTotalRow: ExcelCell[] = [
      SplitwiseExcelReportBuilder.totalLabelCell('Total Expense'),
      SplitwiseExcelReportBuilder.totalLabelCell(''),
      SplitwiseExcelReportBuilder.totalLabelCell(totalExpenseCountLabel),
      SplitwiseExcelReportBuilder.totalLabelCell(''),
      SplitwiseExcelReportBuilder.totalAmountCell(totalGroupSpendMinor),
      SplitwiseExcelReportBuilder.totalLabelCell(''),
      SplitwiseExcelReportBuilder.totalLabelCell(''),
      SplitwiseExcelReportBuilder.totalLabelCell(''),
    ];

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

    const overallDebtHeaderRow: ExcelCell[] = [
      SplitwiseExcelReportBuilder.headerCell('Group'),
      SplitwiseExcelReportBuilder.headerCell('From (Owes)'),
      SplitwiseExcelReportBuilder.headerCell('To (Receives)'),
      SplitwiseExcelReportBuilder.headerCell(`Amount (${currencyLabel})`),
      SplitwiseExcelReportBuilder.headerCell('Currency'),
    ];

    const overallDebtBodyRows: ExcelCell[][] =
      allGroupDebts.length === 0
        ? [[SplitwiseExcelReportBuilder.textCell('All balances across every group are completely settled!')]]
        : [
            ...allGroupDebts.map((debt) => [
              SplitwiseExcelReportBuilder.textCell(debt.groupName),
              SplitwiseExcelReportBuilder.textCell(
                SplitwiseExcelReportBuilder.getPersonName(peopleMap, debt.fromPersonId)
              ),
              SplitwiseExcelReportBuilder.textCell(
                SplitwiseExcelReportBuilder.getPersonName(peopleMap, debt.toPersonId)
              ),
              SplitwiseExcelReportBuilder.amountCell(debt.amountMinor),
              SplitwiseExcelReportBuilder.textCell(currencyLabel),
            ]),
            [
              SplitwiseExcelReportBuilder.totalLabelCell('Total Outstanding'),
              SplitwiseExcelReportBuilder.totalLabelCell(''),
              SplitwiseExcelReportBuilder.totalLabelCell(''),
              SplitwiseExcelReportBuilder.totalAmountCell(totalOutstandingAllGroupsMinor),
              SplitwiseExcelReportBuilder.totalLabelCell(currencyLabel),
            ],
          ];

    // Sheet 1: Overall Summary (Total Expense on top -> Expenses Table + End Total -> Who Owes Whom)
    const summaryRows: ExcelCell[][] = [
      [SplitwiseExcelReportBuilder.titleCell('Overall Splitwise Consolidated Report')],
      [],
      [
        SplitwiseExcelReportBuilder.totalLabelCell(`Total Expense (${currencyLabel})`),
        SplitwiseExcelReportBuilder.totalAmountCell(totalGroupSpendMinor),
      ],
      [
        SplitwiseExcelReportBuilder.textCell(`Owed to You (${currencyLabel})`),
        SplitwiseExcelReportBuilder.amountCell(overview.totalOwedToMeMinor),
      ],
      [
        SplitwiseExcelReportBuilder.textCell(`You Owe (${currencyLabel})`),
        SplitwiseExcelReportBuilder.amountCell(overview.totalIOweMinor),
      ],
      [
        SplitwiseExcelReportBuilder.textCell(`Net Balance (${currencyLabel})`),
        SplitwiseExcelReportBuilder.amountCell(overview.netBalanceMinor),
      ],
      [SplitwiseExcelReportBuilder.textCell('Active Groups'), SplitwiseExcelReportBuilder.integerCell(activeGroupsCount)],
      [SplitwiseExcelReportBuilder.textCell('Archived Groups'), SplitwiseExcelReportBuilder.integerCell(archivedGroupsCount)],
      [SplitwiseExcelReportBuilder.textCell('Total People'), SplitwiseExcelReportBuilder.integerCell(people.length)],
      [SplitwiseExcelReportBuilder.textCell('Total Expenses'), SplitwiseExcelReportBuilder.integerCell(expenses.length)],
      [SplitwiseExcelReportBuilder.textCell('Total Settlements'), SplitwiseExcelReportBuilder.integerCell(settlements.length)],
      [SplitwiseExcelReportBuilder.textCell('Currency'), SplitwiseExcelReportBuilder.textCell(currencyLabel)],
      [SplitwiseExcelReportBuilder.textCell('Generated At (UTC)'), SplitwiseExcelReportBuilder.textCell(generatedAt)],
      [],
      [SplitwiseExcelReportBuilder.titleCell('Expenses')],
      allExpenseHeaders,
    ];

    if (sortedExpenses.length === 0) {
      summaryRows.push([SplitwiseExcelReportBuilder.textCell('No expenses recorded yet.')]);
    } else {
      for (const exp of sortedExpenses.slice(0, SplitwiseExcelReportBuilder.MAX_SUMMARY_EXPENSE_ROWS)) {
        summaryRows.push(buildOverallExpenseRow(exp));
      }
    }
    summaryRows.push(allExpensesEndTotalRow);

    summaryRows.push([]);
    summaryRows.push([SplitwiseExcelReportBuilder.titleCell('Who Owes Whom')]);
    summaryRows.push(overallDebtHeaderRow);
    for (const row of overallDebtBodyRows) {
      summaryRows.push(row);
    }

    // Sheet 2: All Expenses (Dedicated sheet with Total Expense on top & End Total row)
    const allExpensesRows: ExcelCell[][] = [
      [
        SplitwiseExcelReportBuilder.totalLabelCell(`Total Expense (${currencyLabel})`),
        SplitwiseExcelReportBuilder.totalLabelCell(''),
        SplitwiseExcelReportBuilder.totalLabelCell(totalExpenseCountLabel),
        SplitwiseExcelReportBuilder.totalLabelCell(''),
        SplitwiseExcelReportBuilder.totalAmountCell(totalGroupSpendMinor),
      ],
      [],
      allExpenseHeaders,
    ];

    if (sortedExpenses.length === 0) {
      allExpensesRows.push([SplitwiseExcelReportBuilder.textCell('No expenses recorded yet.')]);
    } else {
      for (const exp of sortedExpenses.slice(0, SplitwiseExcelReportBuilder.MAX_ROWS_PER_SHEET - 5)) {
        allExpensesRows.push(buildOverallExpenseRow(exp));
      }
    }
    allExpensesRows.push(allExpensesEndTotalRow);

    // Sheet 3: Who Owes Whom (Dedicated sheet across all groups)
    const overallDebtRows: ExcelCell[][] = [overallDebtHeaderRow, ...overallDebtBodyRows];

    // Sheet 4: Groups
    const groupRows: ExcelCell[][] = [
      [
        SplitwiseExcelReportBuilder.headerCell('Group Name'),
        SplitwiseExcelReportBuilder.headerCell('Type'),
        SplitwiseExcelReportBuilder.headerCell('Status'),
        SplitwiseExcelReportBuilder.headerCell('Members'),
        SplitwiseExcelReportBuilder.headerCell('Expenses'),
        SplitwiseExcelReportBuilder.headerCell(`Total Spent (${currencyLabel})`),
        SplitwiseExcelReportBuilder.headerCell(`Your Net Balance (${currencyLabel})`),
      ],
    ];

    for (const g of groups) {
      const ledger = overview.groupLedgers.get(g.id);
      const mySummary = ledger?.memberSummaries.find((m) => m.personId === overview.currentUserId);
      groupRows.push([
        SplitwiseExcelReportBuilder.textCell(g.name),
        SplitwiseExcelReportBuilder.textCell(g.type === 'TRIP' ? 'Trip' : 'Daily'),
        SplitwiseExcelReportBuilder.textCell(g.isArchived ? 'Archived' : 'Active'),
        SplitwiseExcelReportBuilder.integerCell(g.memberIds.length),
        SplitwiseExcelReportBuilder.integerCell(ledger?.expenseCount ?? 0),
        SplitwiseExcelReportBuilder.amountCell(ledger?.totalSpentMinor ?? 0),
        SplitwiseExcelReportBuilder.amountCell(mySummary?.netBalanceMinor ?? 0),
      ]);
    }

    // Sheet 5: Person Balances
    const personRows: ExcelCell[][] = [
      [
        SplitwiseExcelReportBuilder.headerCell('Person'),
        SplitwiseExcelReportBuilder.headerCell('Phone / UPI'),
        SplitwiseExcelReportBuilder.headerCell('Shared Groups'),
        SplitwiseExcelReportBuilder.headerCell(`Net Balance With You (${currencyLabel})`),
        SplitwiseExcelReportBuilder.headerCell('Status'),
      ],
    ];

    for (const pb of overview.personBalances) {
      const person = peopleMap.get(pb.personId);
      const sharedGroupsCount = groups.filter((g) => g.memberIds.includes(pb.personId)).length;
      const status =
        pb.netWithMeMinor > 0
          ? 'Owes You'
          : pb.netWithMeMinor < 0
          ? 'You Owe'
          : 'Settled';
      personRows.push([
        SplitwiseExcelReportBuilder.textCell(SplitwiseExcelReportBuilder.getPersonName(peopleMap, pb.personId)),
        SplitwiseExcelReportBuilder.textCell(person?.phoneOrUpi || ''),
        SplitwiseExcelReportBuilder.integerCell(sharedGroupsCount),
        SplitwiseExcelReportBuilder.amountCell(pb.netWithMeMinor),
        SplitwiseExcelReportBuilder.textCell(status),
      ]);
    }

    // Sheet 6: All Settlements
    const allSettlementsRows: ExcelCell[][] = [
      [
        SplitwiseExcelReportBuilder.headerCell('Date'),
        SplitwiseExcelReportBuilder.headerCell('Group'),
        SplitwiseExcelReportBuilder.headerCell('Paid By'),
        SplitwiseExcelReportBuilder.headerCell('Paid To'),
        SplitwiseExcelReportBuilder.headerCell(`Amount (${currencyLabel})`),
        SplitwiseExcelReportBuilder.headerCell('Method'),
        SplitwiseExcelReportBuilder.headerCell('Notes'),
      ],
    ];

    const sortedSettlements = [...settlements].sort((a, b) =>
      a.settledAt.localeCompare(b.settledAt)
    );
    let totalSettledAllMinor = 0;
    for (const st of sortedSettlements.slice(0, SplitwiseExcelReportBuilder.MAX_ROWS_PER_SHEET - 2)) {
      const grp = groupsMap.get(st.groupId);
      totalSettledAllMinor += st.amountMinor;
      allSettlementsRows.push([
        SplitwiseExcelReportBuilder.textCell(st.settledAt.slice(0, 10)),
        SplitwiseExcelReportBuilder.textCell(grp?.name || 'Unknown Group'),
        SplitwiseExcelReportBuilder.textCell(SplitwiseExcelReportBuilder.getPersonName(peopleMap, st.fromPersonId)),
        SplitwiseExcelReportBuilder.textCell(SplitwiseExcelReportBuilder.getPersonName(peopleMap, st.toPersonId)),
        SplitwiseExcelReportBuilder.amountCell(st.amountMinor),
        SplitwiseExcelReportBuilder.textCell(st.method),
        SplitwiseExcelReportBuilder.textCell(st.notes || ''),
      ]);
    }
    if (sortedSettlements.length > 0) {
      allSettlementsRows.push([
        SplitwiseExcelReportBuilder.totalLabelCell('Total Settled'),
        SplitwiseExcelReportBuilder.totalLabelCell(''),
        SplitwiseExcelReportBuilder.totalLabelCell(''),
        SplitwiseExcelReportBuilder.totalLabelCell(''),
        SplitwiseExcelReportBuilder.totalAmountCell(totalSettledAllMinor),
        SplitwiseExcelReportBuilder.totalLabelCell(''),
        SplitwiseExcelReportBuilder.totalLabelCell(''),
      ]);
    }

    // Sheet 7: All Pool Activity
    const allPoolRows: ExcelCell[][] = [
      [
        SplitwiseExcelReportBuilder.headerCell('Date'),
        SplitwiseExcelReportBuilder.headerCell('Group'),
        SplitwiseExcelReportBuilder.headerCell('Member'),
        SplitwiseExcelReportBuilder.headerCell('Type'),
        SplitwiseExcelReportBuilder.headerCell(`Amount (${currencyLabel})`),
        SplitwiseExcelReportBuilder.headerCell('Method'),
        SplitwiseExcelReportBuilder.headerCell('Notes'),
      ],
    ];

    const sortedPoolTxs = [...poolTransactions].sort((a, b) => a.date.localeCompare(b.date));
    for (const tx of sortedPoolTxs.slice(0, SplitwiseExcelReportBuilder.MAX_ROWS_PER_SHEET - 1)) {
      const grp = groupsMap.get(tx.groupId);
      allPoolRows.push([
        SplitwiseExcelReportBuilder.textCell(tx.date),
        SplitwiseExcelReportBuilder.textCell(grp?.name || 'Unknown Group'),
        SplitwiseExcelReportBuilder.textCell(
          SplitwiseExcelReportBuilder.getPersonName(peopleMap, tx.personId)
        ),
        SplitwiseExcelReportBuilder.textCell(
          tx.type === 'CONTRIBUTION' ? 'Collection' : 'Refund'
        ),
        SplitwiseExcelReportBuilder.amountCell(tx.amountMinor),
        SplitwiseExcelReportBuilder.textCell(tx.method),
        SplitwiseExcelReportBuilder.textCell(tx.notes || ''),
      ]);
    }

    const sheets: ExcelSheetDefinition[] = [
      { name: 'Overall Summary', rows: summaryRows },
      { name: 'All Expenses', rows: allExpensesRows },
      { name: 'Who Owes Whom', rows: overallDebtRows },
      { name: 'Groups', rows: groupRows },
      { name: 'Person Balances', rows: personRows },
      { name: 'All Settlements', rows: allSettlementsRows },
      { name: 'All Pool Activity', rows: allPoolRows },
    ];

    return SplitwiseExcelReportBuilder.buildWorkbookBase64(sheets);
  }

  /**
   * Builds a complete standards-compliant ECMA-376 .xlsx ZIP archive and returns it as Base64.
   */
  public static buildWorkbookBase64(rawSheets: ExcelSheetDefinition[]): string {
    const bytes = SplitwiseExcelReportBuilder.buildWorkbookBytes(rawSheets);
    return SplitwiseExcelReportBuilder.bytesToBase64(bytes);
  }

  /**
   * Builds a complete standards-compliant ECMA-376 .xlsx ZIP archive as Uint8Array.
   */
  public static buildWorkbookBytes(rawSheets: ExcelSheetDefinition[]): Uint8Array {
    const usedSheetNames = new Set<string>();
    const sheets = (rawSheets.length > 0 ? rawSheets : [{ name: 'Sheet1', rows: [] }]).map(
      (sheet) => ({
        name: SplitwiseExcelReportBuilder.sanitizeSheetName(sheet.name, usedSheetNames),
        rows: sheet.rows.slice(0, SplitwiseExcelReportBuilder.MAX_ROWS_PER_SHEET),
      })
    );

    const entries: ZipEntry[] = [
      {
        name: '[Content_Types].xml',
        data: SplitwiseExcelReportBuilder.encodeUtf8(
          SplitwiseExcelReportBuilder.buildContentTypesXml(sheets.length)
        ),
      },
      {
        name: '_rels/.rels',
        data: SplitwiseExcelReportBuilder.encodeUtf8(SplitwiseExcelReportBuilder.buildRootRelsXml()),
      },
      {
        name: 'xl/workbook.xml',
        data: SplitwiseExcelReportBuilder.encodeUtf8(
          SplitwiseExcelReportBuilder.buildWorkbookXml(sheets)
        ),
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        data: SplitwiseExcelReportBuilder.encodeUtf8(
          SplitwiseExcelReportBuilder.buildWorkbookRelsXml(sheets.length)
        ),
      },
      {
        name: 'xl/styles.xml',
        data: SplitwiseExcelReportBuilder.encodeUtf8(SplitwiseExcelReportBuilder.buildStylesXml()),
      },
    ];

    sheets.forEach((sheet, idx) => {
      entries.push({
        name: `xl/worksheets/sheet${idx + 1}.xml`,
        data: SplitwiseExcelReportBuilder.encodeUtf8(
          SplitwiseExcelReportBuilder.buildWorksheetXml(sheet.rows)
        ),
      });
    });

    return SplitwiseExcelReportBuilder.buildZipArchive(entries);
  }

  private static buildContentTypesXml(sheetCount: number): string {
    const sheetOverrides = Array.from({ length: sheetCount }, (_, i) => {
      return `  <Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`;
    }).join('\n');

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${sheetOverrides}
</Types>`;
  }

  private static buildRootRelsXml(): string {
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;
  }

  private static buildWorkbookXml(sheets: ExcelSheetDefinition[]): string {
    const sheetTags = sheets
      .map((sheet, idx) => {
        const escapedName = SplitwiseExcelReportBuilder.escapeXml(sheet.name);
        return `    <sheet name="${escapedName}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`;
      })
      .join('\n');

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
${sheetTags}
  </sheets>
</workbook>`;
  }

  private static buildWorkbookRelsXml(sheetCount: number): string {
    const sheetRels = Array.from({ length: sheetCount }, (_, i) => {
      return `  <Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`;
    }).join('\n');

    const stylesRelId = sheetCount + 1;
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${sheetRels}
  <Relationship Id="rId${stylesRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;
  }

  private static buildStylesXml(): string {
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="3">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF0F1A2C"/><name val="Calibri"/></font>
    <font><b/><sz val="13"/><color rgb="FF141E30"/><name val="Calibri"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE8EEF6"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF0F3F8"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="3">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border><left/><right/><top/><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border>
    <border><left/><right/><top style="thin"><color rgb="FF94A3B8"/></top><bottom style="double"><color rgb="FF0F1A2C"/></bottom><diagonal/></border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="6">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="1" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="4" fontId="1" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
  </cellXfs>
</styleSheet>`;
  }

  private static toColumnLetter(zeroBasedColIndex: number): string {
    let n = zeroBasedColIndex + 1;
    let letters = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      letters = String.fromCharCode(65 + rem) + letters;
      n = Math.floor((n - 1) / 26);
    }
    return letters;
  }

  private static buildWorksheetXml(rows: ExcelCell[][]): string {
    const colMaxWidths: number[] = [];
    for (const row of rows) {
      row.forEach((cell, colIdx) => {
        const textLen = String(cell.value ?? '').length;
        const currentMax = colMaxWidths[colIdx] || 12;
        colMaxWidths[colIdx] = Math.min(44, Math.max(currentMax, textLen + 3));
      });
    }

    const colsXml =
      colMaxWidths.length > 0
        ? `  <cols>\n${colMaxWidths
            .map(
              (width, idx) =>
                `    <col min="${idx + 1}" max="${idx + 1}" width="${width}" customWidth="1"/>`
            )
            .join('\n')}\n  </cols>\n`
        : '';

    const rowsXml = rows
      .map((row, rowIdx) => {
        const rowNumber = rowIdx + 1;
        if (row.length === 0) {
          return `    <row r="${rowNumber}"/>`;
        }
        const cellsXml = row
          .map((cell, colIdx) => {
            const ref = `${SplitwiseExcelReportBuilder.toColumnLetter(colIdx)}${rowNumber}`;
            const style = cell.styleIndex ?? SplitwiseExcelReportBuilder.STYLE_NORMAL;
            if (cell.type === 'number') {
              const numVal =
                typeof cell.value === 'number' && Number.isFinite(cell.value) ? cell.value : 0;
              return `<c r="${ref}" s="${style}" t="n"><v>${numVal}</v></c>`;
            }
            const safeStr = SplitwiseExcelReportBuilder.escapeXml(String(cell.value ?? ''));
            const needsPreserve = /^\s|\s$/.test(safeStr);
            const spaceAttr = needsPreserve ? ' xml:space="preserve"' : '';
            return `<c r="${ref}" s="${style}" t="inlineStr"><is><t${spaceAttr}>${safeStr}</t></is></c>`;
          })
          .join('');
        return `    <row r="${rowNumber}">${cellsXml}</row>`;
      })
      .join('\n');

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
${colsXml}  <sheetData>
${rowsXml}
  </sheetData>
</worksheet>`;
  }

  /**
   * Pure TypeScript UTF-8 encoder (works identically on Hermes, Web, and Node without polyfills).
   */
  public static encodeUtf8(str: string): Uint8Array {
    const out: number[] = [];
    for (let i = 0; i < str.length; i += 1) {
      let codePoint = str.charCodeAt(i);
      if (codePoint >= 0xd800 && codePoint <= 0xdbff && i + 1 < str.length) {
        const low = str.charCodeAt(i + 1);
        if (low >= 0xdc00 && low <= 0xdfff) {
          codePoint = ((codePoint - 0xd800) << 10) + (low - 0xdc00) + 0x10000;
          i += 1;
        }
      }

      if (codePoint <= 0x7f) {
        out.push(codePoint);
      } else if (codePoint <= 0x7ff) {
        out.push(0xc0 | (codePoint >> 6), 0x80 | (codePoint & 0x3f));
      } else if (codePoint <= 0xffff) {
        out.push(
          0xe0 | (codePoint >> 12),
          0x80 | ((codePoint >> 6) & 0x3f),
          0x80 | (codePoint & 0x3f)
        );
      } else {
        out.push(
          0xf0 | (codePoint >> 18),
          0x80 | ((codePoint >> 12) & 0x3f),
          0x80 | ((codePoint >> 6) & 0x3f),
          0x80 | (codePoint & 0x3f)
        );
      }
    }
    return new Uint8Array(out);
  }

  private static getCrcTable(): Uint32Array {
    if (SplitwiseExcelReportBuilder.crcTableCache) {
      return SplitwiseExcelReportBuilder.crcTableCache;
    }
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i += 1) {
      let c = i;
      for (let k = 0; k < 8; k += 1) {
        c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      table[i] = c >>> 0;
    }
    SplitwiseExcelReportBuilder.crcTableCache = table;
    return table;
  }

  public static computeCrc32(bytes: Uint8Array): number {
    const table = SplitwiseExcelReportBuilder.getCrcTable();
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i += 1) {
      crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  private static writeUint16LE(buf: Uint8Array, offset: number, value: number): void {
    buf[offset] = value & 0xff;
    buf[offset + 1] = (value >>> 8) & 0xff;
  }

  private static writeUint32LE(buf: Uint8Array, offset: number, value: number): void {
    buf[offset] = value & 0xff;
    buf[offset + 1] = (value >>> 8) & 0xff;
    buf[offset + 2] = (value >>> 16) & 0xff;
    buf[offset + 3] = (value >>> 24) & 0xff;
  }

  private static buildZipArchive(entries: ZipEntry[]): Uint8Array {
    const localParts: Uint8Array[] = [];
    const centralParts: Uint8Array[] = [];
    let offset = 0;

    // Valid DOS timestamp (2026-01-01 00:00:00)
    const dosTime = 0x0000;
    const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;
    const utf8Flag = 0x0800;

    for (const entry of entries) {
      const nameBytes = SplitwiseExcelReportBuilder.encodeUtf8(entry.name);
      const dataBytes = entry.data;
      const crc = SplitwiseExcelReportBuilder.computeCrc32(dataBytes);
      const size = dataBytes.length;

      // Local file header (30 bytes + filename)
      const localHeader = new Uint8Array(30 + nameBytes.length);
      SplitwiseExcelReportBuilder.writeUint32LE(localHeader, 0, 0x04034b50);
      SplitwiseExcelReportBuilder.writeUint16LE(localHeader, 4, 20); // Version needed 2.0
      SplitwiseExcelReportBuilder.writeUint16LE(localHeader, 6, utf8Flag);
      SplitwiseExcelReportBuilder.writeUint16LE(localHeader, 8, 0); // Method: STORE
      SplitwiseExcelReportBuilder.writeUint16LE(localHeader, 10, dosTime);
      SplitwiseExcelReportBuilder.writeUint16LE(localHeader, 12, dosDate);
      SplitwiseExcelReportBuilder.writeUint32LE(localHeader, 14, crc);
      SplitwiseExcelReportBuilder.writeUint32LE(localHeader, 18, size);
      SplitwiseExcelReportBuilder.writeUint32LE(localHeader, 22, size);
      SplitwiseExcelReportBuilder.writeUint16LE(localHeader, 26, nameBytes.length);
      SplitwiseExcelReportBuilder.writeUint16LE(localHeader, 28, 0);
      localHeader.set(nameBytes, 30);

      // Central directory header (46 bytes + filename)
      const centralHeader = new Uint8Array(46 + nameBytes.length);
      SplitwiseExcelReportBuilder.writeUint32LE(centralHeader, 0, 0x02014b50);
      SplitwiseExcelReportBuilder.writeUint16LE(centralHeader, 4, 20); // Version made by
      SplitwiseExcelReportBuilder.writeUint16LE(centralHeader, 6, 20); // Version needed
      SplitwiseExcelReportBuilder.writeUint16LE(centralHeader, 8, utf8Flag);
      SplitwiseExcelReportBuilder.writeUint16LE(centralHeader, 10, 0); // Method: STORE
      SplitwiseExcelReportBuilder.writeUint16LE(centralHeader, 12, dosTime);
      SplitwiseExcelReportBuilder.writeUint16LE(centralHeader, 14, dosDate);
      SplitwiseExcelReportBuilder.writeUint32LE(centralHeader, 16, crc);
      SplitwiseExcelReportBuilder.writeUint32LE(centralHeader, 20, size);
      SplitwiseExcelReportBuilder.writeUint32LE(centralHeader, 24, size);
      SplitwiseExcelReportBuilder.writeUint16LE(centralHeader, 28, nameBytes.length);
      SplitwiseExcelReportBuilder.writeUint16LE(centralHeader, 30, 0);
      SplitwiseExcelReportBuilder.writeUint16LE(centralHeader, 32, 0);
      SplitwiseExcelReportBuilder.writeUint16LE(centralHeader, 34, 0);
      SplitwiseExcelReportBuilder.writeUint16LE(centralHeader, 36, 0);
      SplitwiseExcelReportBuilder.writeUint32LE(centralHeader, 38, 0);
      SplitwiseExcelReportBuilder.writeUint32LE(centralHeader, 42, offset);
      centralHeader.set(nameBytes, 46);

      localParts.push(localHeader, dataBytes);
      centralParts.push(centralHeader);
      offset += localHeader.length + dataBytes.length;
    }

    const centralDirOffset = offset;
    let centralDirSize = 0;
    for (const part of centralParts) {
      centralDirSize += part.length;
    }

    // End of Central Directory (22 bytes)
    const eocd = new Uint8Array(22);
    SplitwiseExcelReportBuilder.writeUint32LE(eocd, 0, 0x06054b50);
    SplitwiseExcelReportBuilder.writeUint16LE(eocd, 4, 0);
    SplitwiseExcelReportBuilder.writeUint16LE(eocd, 6, 0);
    SplitwiseExcelReportBuilder.writeUint16LE(eocd, 8, entries.length);
    SplitwiseExcelReportBuilder.writeUint16LE(eocd, 10, entries.length);
    SplitwiseExcelReportBuilder.writeUint32LE(eocd, 12, centralDirSize);
    SplitwiseExcelReportBuilder.writeUint32LE(eocd, 16, centralDirOffset);
    SplitwiseExcelReportBuilder.writeUint16LE(eocd, 20, 0);

    const totalLength = centralDirOffset + centralDirSize + eocd.length;
    const output = new Uint8Array(totalLength);
    let cursor = 0;
    for (const part of localParts) {
      output.set(part, cursor);
      cursor += part.length;
    }
    for (const part of centralParts) {
      output.set(part, cursor);
      cursor += part.length;
    }
    output.set(eocd, cursor);
    return output;
  }

  /**
   * Pure TypeScript Base64 encoder (Hermes, Web, and Node safe).
   */
  public static bytesToBase64(bytes: Uint8Array): string {
    const alphabet = SplitwiseExcelReportBuilder.BASE64_ALPHABET;
    const chunks: string[] = [];
    for (let i = 0; i < bytes.length; i += 3) {
      const b0 = bytes[i];
      const hasB1 = i + 1 < bytes.length;
      const hasB2 = i + 2 < bytes.length;
      const b1 = hasB1 ? bytes[i + 1] : 0;
      const b2 = hasB2 ? bytes[i + 2] : 0;

      const triplet = (b0 << 16) | (b1 << 8) | b2;
      chunks.push(
        alphabet[(triplet >>> 18) & 0x3f],
        alphabet[(triplet >>> 12) & 0x3f],
        hasB1 ? alphabet[(triplet >>> 6) & 0x3f] : '=',
        hasB2 ? alphabet[triplet & 0x3f] : '='
      );
    }
    return chunks.join('');
  }

  /**
   * Pure TypeScript Base64 decoder (Hermes, Web, and Node safe).
   */
  public static base64ToBytes(base64: string): Uint8Array {
    const clean = base64.replace(/[^A-Za-z0-9+/=]/g, '');
    const alphabet = SplitwiseExcelReportBuilder.BASE64_ALPHABET;
    const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
    const outLen = Math.floor((clean.length * 3) / 4) - padding;
    const out = new Uint8Array(Math.max(0, outLen));
    let outIdx = 0;

    for (let i = 0; i < clean.length; i += 4) {
      const c0 = alphabet.indexOf(clean[i]);
      const c1 = alphabet.indexOf(clean[i + 1]);
      const c2 = clean[i + 2] === '=' ? 0 : alphabet.indexOf(clean[i + 2]);
      const c3 = clean[i + 3] === '=' ? 0 : alphabet.indexOf(clean[i + 3]);
      if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) continue;

      const triplet = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
      if (outIdx < out.length) out[outIdx++] = (triplet >>> 16) & 0xff;
      if (outIdx < out.length) out[outIdx++] = (triplet >>> 8) & 0xff;
      if (outIdx < out.length) out[outIdx++] = triplet & 0xff;
    }
    return out;
  }
}
