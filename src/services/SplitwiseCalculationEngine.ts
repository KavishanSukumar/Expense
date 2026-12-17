import {
  SplitMode,
  SplitPayerEntry,
  SplitParticipantEntry,
  SplitExpenseModel,
  SplitSettlementModel,
  SplitPoolTransactionModel,
  SplitGroupModel,
  SplitExpenseCategory,
  MemberBalanceSummary,
  MemberPoolContributionSummary,
  GroupPoolSummary,
  PoolRefundSuggestion,
  DebtTransfer,
  GroupCategorySummary,
  GroupLedgerResult,
  PersonGlobalBalance,
  PersonGroupDebtDetail,
  GlobalSplitwiseOverview,
} from '../types/splitwise';

export interface ShareAllocationInput {
  personId: string;
  shareInput: number;
}

export class SplitwiseCalculationEngine {
  public static readonly POOL_PAYER_ID = '__POOL__';
  public static readonly MAX_MAJOR_AMOUNT = 10000000;
  public static readonly MAX_MINOR_AMOUNT = 1000000000; // 10,000,000.00 in minor units (paise/cents)
  public static readonly PERCENTAGE_BASIS_TOTAL = 10000; // 100.00%

  public static isPoolPayer(personId: string): boolean {
    return personId === SplitwiseCalculationEngine.POOL_PAYER_ID;
  }

  public static getExpensePoolAmountMinor(expense: SplitExpenseModel): number {
    return expense.payers
      .filter((p) => SplitwiseCalculationEngine.isPoolPayer(p.personId))
      .reduce((sum, p) => sum + p.amountMinor, 0);
  }

  public static resolveGroupPoolCustodian(group: SplitGroupModel): string {
    if (
      group.poolCustodianId &&
      !SplitwiseCalculationEngine.isPoolPayer(group.poolCustodianId) &&
      group.memberIds.includes(group.poolCustodianId)
    ) {
      return group.poolCustodianId;
    }
    if (group.memberIds.includes('me')) {
      return 'me';
    }
    return group.memberIds[0] || 'me';
  }

  /**
   * Converts a major-unit currency amount (e.g. 123.45) into exact integer minor units (12345).
   * Enforces strict finiteness and range limits (OWASP A04 financial integrity).
   */
  public static toMinorUnits(amount: number): number {
    if (typeof amount !== 'number' || !Number.isFinite(amount)) {
      throw new Error('Amount must be a valid finite number.');
    }
    if (amount < 0) {
      throw new Error('Amount cannot be negative.');
    }
    if (amount > SplitwiseCalculationEngine.MAX_MAJOR_AMOUNT) {
      throw new Error(`Amount cannot exceed ${SplitwiseCalculationEngine.MAX_MAJOR_AMOUNT.toLocaleString('en-IN')}.`);
    }
    const scaled = amount * 100;
    const rounded = Math.round(scaled + (scaled >= 0 ? Number.EPSILON : -Number.EPSILON));
    if (!Number.isSafeInteger(rounded) || rounded < 0 || rounded > SplitwiseCalculationEngine.MAX_MINOR_AMOUNT) {
      throw new Error('Amount is outside the safe financial precision range.');
    }
    return rounded;
  }

  /**
   * Parses a user-entered numeric string into exact integer minor units.
   * Accepts up to 2 decimal places cleanly.
   */
  public static parseAmountStringToMinor(raw: string): number {
    if (typeof raw !== 'string') {
      throw new Error('Amount input must be text.');
    }
    const trimmed = raw.trim().replace(/,/g, '');
    if (!trimmed || !/^\d+(\.\d{1,2})?$/.test(trimmed)) {
      throw new Error('Enter a valid amount with up to 2 decimal places (e.g. 250 or 250.50).');
    }
    const parts = trimmed.split('.');
    const majorPart = parseInt(parts[0], 10);
    const minorStr = (parts[1] || '').padEnd(2, '0');
    const minorPart = parseInt(minorStr, 10);
    if (!Number.isSafeInteger(majorPart) || !Number.isSafeInteger(minorPart)) {
      throw new Error('Amount is outside safe numeric bounds.');
    }
    const totalMinor = majorPart * 100 + minorPart;
    if (totalMinor > SplitwiseCalculationEngine.MAX_MINOR_AMOUNT) {
      throw new Error(`Amount cannot exceed ${SplitwiseCalculationEngine.MAX_MAJOR_AMOUNT.toLocaleString('en-IN')}.`);
    }
    return totalMinor;
  }

  public static fromMinorUnits(minor: number): number {
    if (!Number.isFinite(minor)) return 0;
    return Math.round(minor) / 100;
  }

  public static formatMinorAmount(
    minor: number,
    currencySymbol: string = '₹',
    options?: { signed?: boolean; forceDecimals?: boolean }
  ): string {
    const safeMinor = Number.isFinite(minor) ? Math.round(minor) : 0;
    const isNegative = safeMinor < 0;
    const absMinor = Math.abs(safeMinor);
    const major = absMinor / 100;
    const hasFraction = absMinor % 100 !== 0;
    const forceDecimals = options?.forceDecimals ?? false;
    const formatted = major.toLocaleString('en-IN', {
      minimumFractionDigits: hasFraction || forceDecimals ? 2 : 0,
      maximumFractionDigits: 2,
    });
    const symbol = currencySymbol || '₹';
    if (options?.signed) {
      if (safeMinor > 0) return `+${symbol}${formatted}`;
      if (safeMinor < 0) return `-${symbol}${formatted}`;
    } else if (isNegative) {
      return `-${symbol}${formatted}`;
    }
    return `${symbol}${formatted}`;
  }

  /**
   * Validates that an integer minor-unit amount is strictly positive and within bounds.
   */
  public static assertValidPositiveMinor(minor: number, label: string = 'Amount'): number {
    if (!Number.isSafeInteger(minor) || minor <= 0 || minor > SplitwiseCalculationEngine.MAX_MINOR_AMOUNT) {
      throw new Error(`${label} must be greater than 0 and within allowed limits.`);
    }
    return minor;
  }

  /**
   * Allocates an integer totalMinor across weighted entries using the Largest Remainder Method (Hamilton Method).
   * Guarantees exact conservation: sum(allocated) === totalMinor.
   */
  public static allocateByWeightsLargestRemainder(
    totalMinor: number,
    weightedItems: Array<{ id: string; weight: number }>
  ): Map<string, number> {
    if (!Number.isSafeInteger(totalMinor) || totalMinor < 0) {
      throw new Error('Total minor units must be a non-negative integer.');
    }
    if (weightedItems.length === 0) {
      throw new Error('At least one participant is required to split an amount.');
    }

    const totalWeight = weightedItems.reduce((sum, item) => sum + item.weight, 0);
    if (!Number.isFinite(totalWeight) || totalWeight <= 0) {
      throw new Error('Total split weights must be greater than 0.');
    }

    // Use BigInt-safe cross multiplication for exact fractional remainder comparison without floating-point bias
    // Scale weights by 10000 (supports up to 4 decimal places cleanly)
    const WEIGHT_SCALE = 10000;
    const scaledItems = weightedItems.map((item) => {
      if (!Number.isFinite(item.weight) || item.weight < 0) {
        throw new Error('Split weights cannot be negative or invalid.');
      }
      const scaledWeight = Math.round(item.weight * WEIGHT_SCALE);
      return { id: item.id, scaledWeight };
    });

    const totalScaledWeight = scaledItems.reduce((sum, item) => sum + item.scaledWeight, 0);
    if (totalScaledWeight <= 0) {
      throw new Error('Total split weights must be greater than 0.');
    }

    const totalBig = BigInt(totalMinor);
    const totalWeightBig = BigInt(totalScaledWeight);

    const quotas = scaledItems.map((item) => {
      const numerator = totalBig * BigInt(item.scaledWeight);
      const base = Number(numerator / totalWeightBig);
      const remainder = numerator % totalWeightBig;
      return {
        id: item.id,
        base,
        remainder,
      };
    });

    let allocatedSum = quotas.reduce((sum, q) => sum + q.base, 0);
    let remainingMinor = totalMinor - allocatedSum;

    // Sort by largest remainder descending, deterministic tie-break by sorted personId ascending
    const ranked = [...quotas].sort((a, b) => {
      if (b.remainder > a.remainder) return 1;
      if (b.remainder < a.remainder) return -1;
      return a.id.localeCompare(b.id);
    });

    const result = new Map<string, number>();
    quotas.forEach((q) => result.set(q.id, q.base));

    let idx = 0;
    while (remainingMinor > 0 && ranked.length > 0) {
      const target = ranked[idx % ranked.length];
      result.set(target.id, (result.get(target.id) || 0) + 1);
      remainingMinor -= 1;
      idx += 1;
    }

    return result;
  }

  /**
   * Computes exact SplitParticipantEntry[] in integer minor units for all 4 split modes.
   * Strictly enforces sum(owedMinor) === totalAmountMinor.
   */
  public static computeParticipantShares(
    totalAmountMinor: number,
    splitMode: SplitMode,
    inputs: ShareAllocationInput[]
  ): SplitParticipantEntry[] {
    SplitwiseCalculationEngine.assertValidPositiveMinor(totalAmountMinor, 'Expense amount');

    if (!Array.isArray(inputs) || inputs.length === 0) {
      throw new Error('Please select at least one person involved in this expense.');
    }

    // Guard against duplicate participants
    const seenIds = new Set<string>();
    for (const item of inputs) {
      if (!item.personId || typeof item.personId !== 'string') {
        throw new Error('Invalid participant ID.');
      }
      if (seenIds.has(item.personId)) {
        throw new Error('Duplicate participant detected in split.');
      }
      seenIds.add(item.personId);
    }

    if (splitMode === 'EQUAL') {
      const sortedIds = inputs.map((i) => i.personId).sort((a, b) => a.localeCompare(b));
      const count = sortedIds.length;
      const base = Math.floor(totalAmountMinor / count);
      const remainder = totalAmountMinor % count;

      const allocationMap = new Map<string, number>();
      sortedIds.forEach((personId, index) => {
        allocationMap.set(personId, base + (index < remainder ? 1 : 0));
      });

      return inputs.map(
        (item) => new SplitParticipantEntry(item.personId, 1, allocationMap.get(item.personId) || 0)
      );
    }

    if (splitMode === 'EXACT') {
      let sumMinor = 0;
      const entries: SplitParticipantEntry[] = [];
      for (const item of inputs) {
        if (!Number.isSafeInteger(item.shareInput) || item.shareInput < 0) {
          throw new Error('Exact split amounts must be non-negative.');
        }
        sumMinor += item.shareInput;
        entries.push(new SplitParticipantEntry(item.personId, item.shareInput, item.shareInput));
      }
      if (sumMinor !== totalAmountMinor) {
        const diff = totalAmountMinor - sumMinor;
        const direction = diff > 0 ? 'remaining to allocate' : 'over-allocated';
        throw new Error(
          `Exact split amounts must equal the total (${(Math.abs(diff) / 100).toFixed(2)} ${direction}).`
        );
      }
      return entries;
    }

    if (splitMode === 'PERCENTAGE') {
      // shareInput is percentage in major units (e.g. 33.33, 50, 25)
      let totalBasisPoints = 0;
      const weighted: Array<{ id: string; weight: number }> = [];
      for (const item of inputs) {
        if (!Number.isFinite(item.shareInput) || item.shareInput < 0 || item.shareInput > 100) {
          throw new Error('Each percentage share must be between 0% and 100%.');
        }
        const bp = Math.round((item.shareInput + Number.EPSILON) * 100);
        totalBasisPoints += bp;
        weighted.push({ id: item.personId, weight: bp });
      }
      if (totalBasisPoints !== SplitwiseCalculationEngine.PERCENTAGE_BASIS_TOTAL) {
        const diffPct = ((SplitwiseCalculationEngine.PERCENTAGE_BASIS_TOTAL - totalBasisPoints) / 100).toFixed(2);
        throw new Error(`Percentages must add up to exactly 100% (difference: ${diffPct}%).`);
      }

      const allocation = SplitwiseCalculationEngine.allocateByWeightsLargestRemainder(totalAmountMinor, weighted);
      return inputs.map(
        (item) =>
          new SplitParticipantEntry(
            item.personId,
            Math.round((item.shareInput + Number.EPSILON) * 100) / 100,
            allocation.get(item.personId) || 0
          )
      );
    }

    if (splitMode === 'SHARES') {
      const weighted: Array<{ id: string; weight: number }> = [];
      for (const item of inputs) {
        if (!Number.isFinite(item.shareInput) || item.shareInput <= 0 || item.shareInput > 10000) {
          throw new Error('Each share weight must be greater than 0.');
        }
        weighted.push({ id: item.personId, weight: item.shareInput });
      }
      const allocation = SplitwiseCalculationEngine.allocateByWeightsLargestRemainder(totalAmountMinor, weighted);
      return inputs.map(
        (item) => new SplitParticipantEntry(item.personId, item.shareInput, allocation.get(item.personId) || 0)
      );
    }

    throw new Error(`Unsupported split mode: ${String(splitMode)}`);
  }

  /**
   * Validates single-payer or multi-payer entries against the total expense amount.
   */
  public static validatePayers(totalAmountMinor: number, payers: SplitPayerEntry[]): SplitPayerEntry[] {
    SplitwiseCalculationEngine.assertValidPositiveMinor(totalAmountMinor, 'Expense amount');

    if (!Array.isArray(payers) || payers.length === 0) {
      throw new Error('Please select at least one payer.');
    }

    const seen = new Set<string>();
    let sumMinor = 0;
    const normalized: SplitPayerEntry[] = [];

    for (const payer of payers) {
      if (!payer.personId || typeof payer.personId !== 'string') {
        throw new Error('Invalid payer ID.');
      }
      if (seen.has(payer.personId)) {
        throw new Error('Duplicate payer entry detected.');
      }
      seen.add(payer.personId);

      if (!Number.isSafeInteger(payer.amountMinor) || payer.amountMinor < 0) {
        throw new Error('Payer contribution must be a valid non-negative amount.');
      }
      if (payer.amountMinor > 0) {
        sumMinor += payer.amountMinor;
        normalized.push(new SplitPayerEntry(payer.personId, payer.amountMinor));
      }
    }

    if (normalized.length === 0) {
      throw new Error('At least one payer must contribute a positive amount.');
    }
    if (sumMinor !== totalAmountMinor) {
      const diff = totalAmountMinor - sumMinor;
      throw new Error(
        `Payer contributions must equal the total expense (difference: ${(Math.abs(diff) / 100).toFixed(2)}).`
      );
    }

    return normalized;
  }

  /**
   * Validates that a requested pool spend does not overdraw the group's available pool balance.
   */
  public static validatePoolSpendCapacity(poolSpendMinor: number, availablePoolMinor: number): void {
    if (!Number.isSafeInteger(poolSpendMinor) || poolSpendMinor < 0) {
      throw new Error('Pool spend amount must be a valid non-negative integer.');
    }
    if (!Number.isSafeInteger(availablePoolMinor) || availablePoolMinor < 0) {
      throw new Error('Available pool balance cannot be negative.');
    }
    if (poolSpendMinor > availablePoolMinor) {
      throw new Error(
        `Insufficient Group Pool balance. Available: ${(availablePoolMinor / 100).toFixed(2)}, requested: ${(poolSpendMinor / 100).toFixed(2)}. Add a pool top-up or split with personal payment.`
      );
    }
  }

  /**
   * Validates an entire SplitExpenseModel before persistence.
   * Permits POOL_PAYER_ID in payers, while strictly forbidding POOL_PAYER_ID in participants.
   */
  public static validateExpense(
    expense: SplitExpenseModel,
    allowedMemberIds?: string[],
    availablePoolMinor?: number
  ): void {
    SplitwiseCalculationEngine.assertValidPositiveMinor(expense.totalAmountMinor, 'Expense amount');
    SplitwiseCalculationEngine.validatePayers(expense.totalAmountMinor, expense.payers);

    if (!Array.isArray(expense.participants) || expense.participants.length === 0) {
      throw new Error('Expense must include at least one participant.');
    }

    const seenParticipants = new Set<string>();
    let owedSum = 0;
    for (const p of expense.participants) {
      if (!p.personId || seenParticipants.has(p.personId)) {
        throw new Error('Invalid or duplicate participant in expense.');
      }
      if (SplitwiseCalculationEngine.isPoolPayer(p.personId)) {
        throw new Error('Group Pool cannot be selected as an expense participant.');
      }
      seenParticipants.add(p.personId);
      if (!Number.isSafeInteger(p.owedMinor) || p.owedMinor < 0) {
        throw new Error('Participant owed share must be a non-negative integer minor amount.');
      }
      owedSum += p.owedMinor;
    }

    if (owedSum !== expense.totalAmountMinor) {
      throw new Error('Participant shares do not equal the total expense amount.');
    }

    if (allowedMemberIds && allowedMemberIds.length > 0) {
      const memberSet = new Set(allowedMemberIds);
      for (const payer of expense.payers) {
        if (!SplitwiseCalculationEngine.isPoolPayer(payer.personId) && !memberSet.has(payer.personId)) {
          throw new Error('All payers must be members of the group or the Group Pool.');
        }
      }
      for (const participant of expense.participants) {
        if (!memberSet.has(participant.personId)) {
          throw new Error('All participants must be members of the group.');
        }
      }
    }

    if (availablePoolMinor !== undefined) {
      const poolPaidMinor = SplitwiseCalculationEngine.getExpensePoolAmountMinor(expense);
      if (poolPaidMinor > 0) {
        SplitwiseCalculationEngine.validatePoolSpendCapacity(poolPaidMinor, availablePoolMinor);
      }
    }
  }

  /**
   * Validates a SplitSettlementModel before persistence.
   */
  public static validateSettlement(settlement: SplitSettlementModel, allowedMemberIds?: string[]): void {
    SplitwiseCalculationEngine.assertValidPositiveMinor(settlement.amountMinor, 'Settlement amount');
    if (!settlement.fromPersonId || !settlement.toPersonId) {
      throw new Error('Both payer and recipient must be specified for a settlement.');
    }
    if (
      SplitwiseCalculationEngine.isPoolPayer(settlement.fromPersonId) ||
      SplitwiseCalculationEngine.isPoolPayer(settlement.toPersonId)
    ) {
      throw new Error('Use Pool Contribution or Pool Refund instead of settlement for the Group Pool.');
    }
    if (settlement.fromPersonId === settlement.toPersonId) {
      throw new Error('A member cannot settle a balance with themselves.');
    }
    if (allowedMemberIds && allowedMemberIds.length > 0) {
      const memberSet = new Set(allowedMemberIds);
      if (!memberSet.has(settlement.fromPersonId) || !memberSet.has(settlement.toPersonId)) {
        throw new Error('Both settlement members must belong to the group.');
      }
    }
  }

  /**
   * Validates a SplitPoolTransactionModel (CONTRIBUTION or REFUND) before persistence.
   */
  public static validatePoolTransaction(
    tx: SplitPoolTransactionModel,
    allowedMemberIds?: string[],
    currentPoolRemainingMinor?: number
  ): void {
    SplitwiseCalculationEngine.assertValidPositiveMinor(tx.amountMinor, 'Pool amount');
    if (tx.type !== 'CONTRIBUTION' && tx.type !== 'REFUND') {
      throw new Error('Pool transaction type must be CONTRIBUTION or REFUND.');
    }
    if (!tx.personId || typeof tx.personId !== 'string') {
      throw new Error('A valid group member must be specified for a pool transaction.');
    }
    if (SplitwiseCalculationEngine.isPoolPayer(tx.personId)) {
      throw new Error('Group Pool cannot contribute to or refund itself.');
    }
    if (!tx.date || !/^\d{4}-\d{2}-\d{2}$/.test(tx.date)) {
      throw new Error('Pool transaction date must be in YYYY-MM-DD format.');
    }
    const [y, m, d] = tx.date.split('-').map(Number);
    const parsedDate = new Date(Date.UTC(y, m - 1, d));
    if (
      isNaN(parsedDate.getTime()) ||
      parsedDate.getUTCFullYear() !== y ||
      parsedDate.getUTCMonth() !== m - 1 ||
      parsedDate.getUTCDate() !== d
    ) {
      throw new Error('Pool transaction date is not a valid calendar date.');
    }
    if (allowedMemberIds && allowedMemberIds.length > 0) {
      const memberSet = new Set(allowedMemberIds);
      if (!memberSet.has(tx.personId)) {
        throw new Error('Pool transaction member must belong to the group.');
      }
    }
    if (tx.type === 'REFUND' && currentPoolRemainingMinor !== undefined) {
      if (tx.amountMinor > currentPoolRemainingMinor) {
        throw new Error(
          `Refund exceeds available pool balance (${(currentPoolRemainingMinor / 100).toFixed(2)} available).`
        );
      }
    }
  }

  /**
   * Computes minimum-cash-flow simplified debt transfers from member net balances.
   * Positive netBalanceMinor = creditor (is owed money).
   * Negative netBalanceMinor = debtor (owes money).
   * Guarantees:
   *  - Sum of incoming - outgoing equals each member's exact netBalanceMinor
   *  - At most N - 1 transfers
   *  - Deterministic ordering
   */
  public static simplifyDebts(memberBalances: Map<string, number>): DebtTransfer[] {
    const creditors: Array<{ personId: string; amountMinor: number }> = [];
    const debtors: Array<{ personId: string; amountMinor: number }> = [];

    memberBalances.forEach((balance, personId) => {
      const rounded = Math.round(balance);
      if (rounded > 0) {
        creditors.push({ personId, amountMinor: rounded });
      } else if (rounded < 0) {
        debtors.push({ personId, amountMinor: Math.abs(rounded) });
      }
    });

    const transfers: DebtTransfer[] = [];

    const sortDesc = (a: { personId: string; amountMinor: number }, b: { personId: string; amountMinor: number }) => {
      if (b.amountMinor !== a.amountMinor) return b.amountMinor - a.amountMinor;
      return a.personId.localeCompare(b.personId);
    };

    while (creditors.length > 0 && debtors.length > 0) {
      creditors.sort(sortDesc);
      debtors.sort(sortDesc);

      // Prefer an exact match first if available (reduces transfers even further!)
      let matchedCreditorIdx = 0;
      let matchedDebtorIdx = 0;
      let exactFound = false;

      for (let d = 0; d < debtors.length && !exactFound; d++) {
        for (let c = 0; c < creditors.length; c++) {
          if (debtors[d].amountMinor === creditors[c].amountMinor) {
            matchedDebtorIdx = d;
            matchedCreditorIdx = c;
            exactFound = true;
            break;
          }
        }
      }

      const creditor = creditors[matchedCreditorIdx];
      const debtor = debtors[matchedDebtorIdx];
      const transferAmount = Math.min(creditor.amountMinor, debtor.amountMinor);

      if (transferAmount > 0 && debtor.personId !== creditor.personId) {
        transfers.push({
          fromPersonId: debtor.personId,
          toPersonId: creditor.personId,
          amountMinor: transferAmount,
        });
      }

      creditor.amountMinor -= transferAmount;
      debtor.amountMinor -= transferAmount;

      if (creditor.amountMinor <= 0) {
        creditors.splice(matchedCreditorIdx, 1);
      }
      if (debtor.amountMinor <= 0) {
        debtors.splice(matchedDebtorIdx, 1);
      }
    }

    return transfers.sort((a, b) => {
      if (b.amountMinor !== a.amountMinor) return b.amountMinor - a.amountMinor;
      const fromCmp = a.fromPersonId.localeCompare(b.fromPersonId);
      return fromCmp !== 0 ? fromCmp : a.toPersonId.localeCompare(b.toPersonId);
    });
  }

  /**
   * Computes raw pairwise debts directly from expenses, settlements, and pool transactions without cross-member simplification.
   * For expenses funded by Group Pool, pool payer amounts are attributed through the group's pool custodian,
   * paired with directed custodian obligations from pool contributions/refunds so exact conservation holds.
   */
  public static computePairwiseDebts(
    expenses: SplitExpenseModel[],
    settlements: SplitSettlementModel[],
    poolTransactions: SplitPoolTransactionModel[] = [],
    poolCustodianId: string = 'me'
  ): DebtTransfer[] {
    // Net directed edge map keyed by "A|B" where A < B:
    // positive value means A owes B; negative value means B owes A.
    const pairLedger = new Map<string, number>();

    const addDirectedDebt = (debtorId: string, creditorId: string, amountMinor: number): void => {
      if (debtorId === creditorId || amountMinor === 0) return;
      if (debtorId < creditorId) {
        const key = `${debtorId}|${creditorId}`;
        pairLedger.set(key, (pairLedger.get(key) || 0) + amountMinor);
      } else {
        const key = `${creditorId}|${debtorId}`;
        pairLedger.set(key, (pairLedger.get(key) || 0) - amountMinor);
      }
    };

    // Pool contributions & refunds against custodian
    for (const tx of poolTransactions) {
      if (tx.type === 'CONTRIBUTION') {
        // Member contributed cash to custodian -> custodian owes member
        addDirectedDebt(poolCustodianId, tx.personId, tx.amountMinor);
      } else if (tx.type === 'REFUND') {
        // Custodian refunded cash back to member -> reduces custodian's debt to member
        addDirectedDebt(tx.personId, poolCustodianId, tx.amountMinor);
      }
    }

    for (const expense of expenses) {
      // Map POOL_PAYER_ID -> poolCustodianId and merge duplicate custodian entries (e.g. hybrid Pool + Custodian personal pay)
      const mergedPayerMap = new Map<string, number>();
      for (const payer of expense.payers) {
        const effectivePersonId = SplitwiseCalculationEngine.isPoolPayer(payer.personId)
          ? poolCustodianId
          : payer.personId;
        mergedPayerMap.set(
          effectivePersonId,
          (mergedPayerMap.get(effectivePersonId) || 0) + payer.amountMinor
        );
      }
      const effectivePayers: SplitPayerEntry[] = [];
      mergedPayerMap.forEach((amountMinor, personId) => {
        if (amountMinor > 0) {
          effectivePayers.push(new SplitPayerEntry(personId, amountMinor));
        }
      });

      if (effectivePayers.length === 1) {
        const payerId = effectivePayers[0].personId;
        for (const participant of expense.participants) {
          if (participant.personId !== payerId && participant.owedMinor > 0) {
            addDirectedDebt(participant.personId, payerId, participant.owedMinor);
          }
        }
      } else if (effectivePayers.length > 1) {
        // Compute net positions strictly inside this expense and settle internally via exact allocation
        const expenseNet = new Map<string, number>();
        for (const payer of effectivePayers) {
          expenseNet.set(payer.personId, (expenseNet.get(payer.personId) || 0) + payer.amountMinor);
        }
        for (const participant of expense.participants) {
          expenseNet.set(participant.personId, (expenseNet.get(participant.personId) || 0) - participant.owedMinor);
        }
        const expenseCreditors: Array<{ id: string; weight: number }> = [];
        expenseNet.forEach((net, id) => {
          if (net > 0) expenseCreditors.push({ id, weight: net });
        });
        const expenseDebtors: Array<{ id: string; amountMinor: number }> = [];
        expenseNet.forEach((net, id) => {
          if (net < 0) expenseDebtors.push({ id, amountMinor: Math.abs(net) });
        });

        if (expenseCreditors.length > 0 && expenseDebtors.length > 0) {
          // Track exact remaining creditor caps so multi-debtor allocations never mismatch creditor totals
          const internalTransfers = SplitwiseCalculationEngine.simplifyDebts(expenseNet);
          for (const t of internalTransfers) {
            addDirectedDebt(t.fromPersonId, t.toPersonId, t.amountMinor);
          }
        }
      }
    }

    // Apply settlements: when fromPerson pays toPerson, fromPerson's debt to toPerson decreases (or reverses)
    for (const settlement of settlements) {
      addDirectedDebt(settlement.toPersonId, settlement.fromPersonId, settlement.amountMinor);
    }

    const transfers: DebtTransfer[] = [];
    pairLedger.forEach((net, key) => {
      if (net === 0) return;
      const [firstId, secondId] = key.split('|');
      if (net > 0) {
        transfers.push({ fromPersonId: firstId, toPersonId: secondId, amountMinor: net });
      } else {
        transfers.push({ fromPersonId: secondId, toPersonId: firstId, amountMinor: Math.abs(net) });
      }
    });

    return transfers.sort((a, b) => {
      if (b.amountMinor !== a.amountMinor) return b.amountMinor - a.amountMinor;
      const fromCmp = a.fromPersonId.localeCompare(b.fromPersonId);
      return fromCmp !== 0 ? fromCmp : a.toPersonId.localeCompare(b.toPersonId);
    });
  }

  /**
   * Computes the complete Pool (Collected Fund) summary for a single group.
   */
  public static computePoolSummary(
    group: SplitGroupModel,
    expenses: SplitExpenseModel[],
    poolTransactions: SplitPoolTransactionModel[] = []
  ): GroupPoolSummary {
    const groupExpenses = expenses.filter((e) => e.groupId === group.id);
    const groupPoolTxs = poolTransactions.filter((t) => t.groupId === group.id);
    const custodianId = SplitwiseCalculationEngine.resolveGroupPoolCustodian(group);

    const memberSet = new Set<string>(group.memberIds);
    groupPoolTxs.forEach((t) => {
      if (!SplitwiseCalculationEngine.isPoolPayer(t.personId)) {
        memberSet.add(t.personId);
      }
    });

    const contribMap = new Map<string, MemberPoolContributionSummary>();
    memberSet.forEach((personId) => {
      contribMap.set(personId, {
        personId,
        contributedMinor: 0,
        refundedMinor: 0,
        netContributedMinor: 0,
      });
    });

    let totalCollectedMinor = 0;
    let totalRefundedMinor = 0;
    let contributionCount = 0;
    let refundCount = 0;

    for (const tx of groupPoolTxs) {
      const entry = contribMap.get(tx.personId);
      if (tx.type === 'CONTRIBUTION') {
        totalCollectedMinor += tx.amountMinor;
        contributionCount += 1;
        if (entry) {
          entry.contributedMinor += tx.amountMinor;
          entry.netContributedMinor += tx.amountMinor;
        }
      } else if (tx.type === 'REFUND') {
        totalRefundedMinor += tx.amountMinor;
        refundCount += 1;
        if (entry) {
          entry.refundedMinor += tx.amountMinor;
          entry.netContributedMinor -= tx.amountMinor;
        }
      }
    }

    let totalSpentFromPoolMinor = 0;
    let poolExpenseCount = 0;
    for (const exp of groupExpenses) {
      const poolAmt = SplitwiseCalculationEngine.getExpensePoolAmountMinor(exp);
      if (poolAmt > 0) {
        totalSpentFromPoolMinor += poolAmt;
        poolExpenseCount += 1;
      }
    }

    const remainingMinor = totalCollectedMinor - totalSpentFromPoolMinor - totalRefundedMinor;

    const memberContributions = Array.from(contribMap.values()).sort((a, b) => {
      if (a.personId === 'me') return -1;
      if (b.personId === 'me') return 1;
      if (b.netContributedMinor !== a.netContributedMinor) {
        return b.netContributedMinor - a.netContributedMinor;
      }
      return a.personId.localeCompare(b.personId);
    });

    return {
      custodianId,
      totalCollectedMinor,
      totalSpentFromPoolMinor,
      totalRefundedMinor,
      remainingMinor,
      contributionCount,
      refundCount,
      poolExpenseCount,
      memberContributions,
    };
  }

  /**
   * Computes the complete financial ledger for a single group from immutable expenses, settlements, and pool transactions.
   */
  public static computeGroupLedger(
    group: SplitGroupModel,
    expenses: SplitExpenseModel[],
    settlements: SplitSettlementModel[],
    poolTransactions: SplitPoolTransactionModel[] = []
  ): GroupLedgerResult {
    const groupExpenses = expenses.filter((e) => e.groupId === group.id);
    const groupSettlements = settlements.filter((s) => s.groupId === group.id);
    const groupPoolTxs = poolTransactions.filter((t) => t.groupId === group.id);
    const custodianId = SplitwiseCalculationEngine.resolveGroupPoolCustodian(group);

    // Collect all human member IDs (never include reserved POOL_PAYER_ID)
    const memberIdSet = new Set<string>(
      group.memberIds.filter((id) => !SplitwiseCalculationEngine.isPoolPayer(id))
    );
    memberIdSet.add(custodianId);
    groupExpenses.forEach((e) => {
      e.payers.forEach((p) => {
        if (!SplitwiseCalculationEngine.isPoolPayer(p.personId)) {
          memberIdSet.add(p.personId);
        }
      });
      e.participants.forEach((p) => {
        if (!SplitwiseCalculationEngine.isPoolPayer(p.personId)) {
          memberIdSet.add(p.personId);
        }
      });
    });
    groupSettlements.forEach((s) => {
      memberIdSet.add(s.fromPersonId);
      memberIdSet.add(s.toPersonId);
    });
    groupPoolTxs.forEach((t) => {
      if (!SplitwiseCalculationEngine.isPoolPayer(t.personId)) {
        memberIdSet.add(t.personId);
      }
    });

    const summaryMap = new Map<string, MemberBalanceSummary>();
    memberIdSet.forEach((personId) => {
      summaryMap.set(personId, {
        personId,
        totalPaidMinor: 0,
        totalPoolContributedMinor: 0,
        totalPoolRefundedMinor: 0,
        poolCashHeldMinor: 0,
        totalShareMinor: 0,
        settlementsPaidMinor: 0,
        settlementsReceivedMinor: 0,
        netBalanceMinor: 0,
      });
    });

    let totalSpentMinor = 0;
    const categoryTotals = new Map<SplitExpenseCategory, { totalMinor: number; count: number }>();

    for (const expense of groupExpenses) {
      totalSpentMinor += expense.totalAmountMinor;
      const catEntry = categoryTotals.get(expense.category) || { totalMinor: 0, count: 0 };
      catEntry.totalMinor += expense.totalAmountMinor;
      catEntry.count += 1;
      categoryTotals.set(expense.category, catEntry);

      for (const payer of expense.payers) {
        if (SplitwiseCalculationEngine.isPoolPayer(payer.personId)) {
          continue; // Pool funding is accounted through contributions and custodian's remaining pool cash
        }
        const entry = summaryMap.get(payer.personId);
        if (entry) {
          entry.totalPaidMinor += payer.amountMinor;
          entry.netBalanceMinor += payer.amountMinor;
        }
      }

      for (const participant of expense.participants) {
        const entry = summaryMap.get(participant.personId);
        if (entry) {
          entry.totalShareMinor += participant.owedMinor;
          entry.netBalanceMinor -= participant.owedMinor;
        }
      }
    }

    // Apply Pool Contributions (+ to contributor) and Pool Refunds (- to recipient)
    for (const tx of groupPoolTxs) {
      const entry = summaryMap.get(tx.personId);
      if (!entry) continue;
      if (tx.type === 'CONTRIBUTION') {
        entry.totalPoolContributedMinor += tx.amountMinor;
        entry.netBalanceMinor += tx.amountMinor;
      } else if (tx.type === 'REFUND') {
        entry.totalPoolRefundedMinor += tx.amountMinor;
        entry.netBalanceMinor -= tx.amountMinor;
      }
    }

    let totalSettledMinor = 0;
    for (const settlement of groupSettlements) {
      totalSettledMinor += settlement.amountMinor;
      const fromEntry = summaryMap.get(settlement.fromPersonId);
      const toEntry = summaryMap.get(settlement.toPersonId);
      if (fromEntry) {
        fromEntry.settlementsPaidMinor += settlement.amountMinor;
        fromEntry.netBalanceMinor += settlement.amountMinor;
      }
      if (toEntry) {
        toEntry.settlementsReceivedMinor += settlement.amountMinor;
        toEntry.netBalanceMinor -= settlement.amountMinor;
      }
    }

    // Apply Pool Custodian liability for unspent remaining pool cash so sum(netBalances) === 0
    const poolSummary = SplitwiseCalculationEngine.computePoolSummary(group, groupExpenses, groupPoolTxs);
    const custodianEntry = summaryMap.get(custodianId);
    if (custodianEntry && poolSummary.remainingMinor !== 0) {
      custodianEntry.poolCashHeldMinor = poolSummary.remainingMinor;
      custodianEntry.netBalanceMinor -= poolSummary.remainingMinor;
    }

    const netBalanceMap = new Map<string, number>();
    const memberSummaries: MemberBalanceSummary[] = [];
    summaryMap.forEach((summary) => {
      netBalanceMap.set(summary.personId, summary.netBalanceMinor);
      memberSummaries.push(summary);
    });

    // Sort summaries: current user 'me' first, then highest net balance
    memberSummaries.sort((a, b) => {
      if (a.personId === 'me') return -1;
      if (b.personId === 'me') return 1;
      if (b.netBalanceMinor !== a.netBalanceMinor) return b.netBalanceMinor - a.netBalanceMinor;
      return a.personId.localeCompare(b.personId);
    });

    const simplifiedDebts = SplitwiseCalculationEngine.simplifyDebts(netBalanceMap);
    const pairwiseDebts = SplitwiseCalculationEngine.computePairwiseDebts(
      groupExpenses,
      groupSettlements,
      groupPoolTxs,
      custodianId
    );
    const activeDebts = group.simplifyDebts ? simplifiedDebts : pairwiseDebts;

    const outstandingMinor = simplifiedDebts.reduce((sum, d) => sum + d.amountMinor, 0);

    const categoryBreakdown: GroupCategorySummary[] = [];
    categoryTotals.forEach((val, category) => {
      const percentage = totalSpentMinor > 0 ? Math.round((val.totalMinor / totalSpentMinor) * 100) : 0;
      categoryBreakdown.push({
        category,
        totalMinor: val.totalMinor,
        percentage,
        expenseCount: val.count,
      });
    });
    categoryBreakdown.sort((a, b) => b.totalMinor - a.totalMinor);

    return {
      groupId: group.id,
      totalSpentMinor,
      totalSettledMinor,
      outstandingMinor,
      expenseCount: groupExpenses.length,
      settlementCount: groupSettlements.length,
      memberSummaries,
      simplifiedDebts,
      pairwiseDebts,
      activeDebts,
      categoryBreakdown,
      poolSummary,
      isAllSettled: outstandingMinor === 0,
    };
  }

  /**
   * Computes an exact payout plan to refund/close out all remaining money in the Group Pool.
   * Guarantees:
   *  - sum(refunds) === poolSummary.remainingMinor
   *  - No member is refunded more than their positive pre-custody credit
   *  - Custodian's own surplus is allocated first (kept by custodian) to avoid unnecessary round-trip transfers
   */
  public static computePoolDistributionPlan(
    group: SplitGroupModel,
    expenses: SplitExpenseModel[],
    settlements: SplitSettlementModel[],
    poolTransactions: SplitPoolTransactionModel[]
  ): PoolRefundSuggestion[] {
    const ledger = SplitwiseCalculationEngine.computeGroupLedger(
      group,
      expenses,
      settlements,
      poolTransactions
    );
    let remainingToDistribute = ledger.poolSummary.remainingMinor;
    if (remainingToDistribute <= 0) {
      return [];
    }

    const custodianId = ledger.poolSummary.custodianId;
    const positiveCredits = ledger.memberSummaries
      .map((m) => ({
        personId: m.personId,
        preCustodyNetMinor: m.netBalanceMinor + m.poolCashHeldMinor,
      }))
      .filter((entry) => entry.preCustodyNetMinor > 0);

    // Custodian retains their own positive surplus first, then largest positive creditors descending
    positiveCredits.sort((a, b) => {
      if (a.personId === custodianId && b.personId !== custodianId) return -1;
      if (b.personId === custodianId && a.personId !== custodianId) return 1;
      if (b.preCustodyNetMinor !== a.preCustodyNetMinor) {
        return b.preCustodyNetMinor - a.preCustodyNetMinor;
      }
      return a.personId.localeCompare(b.personId);
    });

    const suggestions: PoolRefundSuggestion[] = [];
    for (const credit of positiveCredits) {
      if (remainingToDistribute <= 0) break;
      const refundMinor = Math.min(remainingToDistribute, credit.preCustodyNetMinor);
      if (refundMinor > 0) {
        suggestions.push({
          personId: credit.personId,
          amountMinor: refundMinor,
        });
        remainingToDistribute -= refundMinor;
      }
    }

    return suggestions;
  }

  /**
   * Computes how much `currentUserId` ('me') is owed vs owes across all groups,
   * plus per-person consolidated balances with group-by-group breakdown and total held pool cash.
   */
  public static computeGlobalOverview(
    groups: SplitGroupModel[],
    expenses: SplitExpenseModel[],
    settlements: SplitSettlementModel[],
    currentUserId: string = 'me',
    poolTransactions: SplitPoolTransactionModel[] = []
  ): GlobalSplitwiseOverview {
    const groupLedgers = new Map<string, GroupLedgerResult>();
    const perPersonDetails = new Map<string, PersonGroupDebtDetail[]>();
    const perPersonNet = new Map<string, number>();
    let totalPoolCashHeldByMeMinor = 0;

    for (const group of groups) {
      const ledger = SplitwiseCalculationEngine.computeGroupLedger(
        group,
        expenses,
        settlements,
        poolTransactions
      );
      groupLedgers.set(group.id, ledger);

      const mySummary = ledger.memberSummaries.find((m) => m.personId === currentUserId);
      if (mySummary && mySummary.poolCashHeldMinor > 0) {
        totalPoolCashHeldByMeMinor += mySummary.poolCashHeldMinor;
      }

      // Extract debts involving currentUserId from the group's active debt plan
      const groupWithMeByPerson = new Map<string, number>();
      for (const debt of ledger.activeDebts) {
        if (debt.toPersonId === currentUserId) {
          // Other person owes current user (positive)
          groupWithMeByPerson.set(
            debt.fromPersonId,
            (groupWithMeByPerson.get(debt.fromPersonId) || 0) + debt.amountMinor
          );
        } else if (debt.fromPersonId === currentUserId) {
          // Current user owes other person (negative)
          groupWithMeByPerson.set(
            debt.toPersonId,
            (groupWithMeByPerson.get(debt.toPersonId) || 0) - debt.amountMinor
          );
        }
      }

      groupWithMeByPerson.forEach((netMinor, otherPersonId) => {
        if (netMinor === 0) return;
        perPersonNet.set(otherPersonId, (perPersonNet.get(otherPersonId) || 0) + netMinor);
        const list = perPersonDetails.get(otherPersonId) || [];
        list.push({
          groupId: group.id,
          groupName: group.name,
          groupEmoji: group.emoji,
          groupType: group.type,
          netWithMeMinor: netMinor,
        });
        perPersonDetails.set(otherPersonId, list);
      });
    }

    const personBalances: PersonGlobalBalance[] = [];
    let totalOwedToMeMinor = 0;
    let totalIOweMinor = 0;

    perPersonNet.forEach((netMinor, personId) => {
      const details = perPersonDetails.get(personId) || [];
      personBalances.push({
        personId,
        netWithMeMinor: netMinor,
        groupDetails: details,
      });
      if (netMinor > 0) {
        totalOwedToMeMinor += netMinor;
      } else if (netMinor < 0) {
        totalIOweMinor += Math.abs(netMinor);
      }
    });

    // Sort by absolute balance descending
    personBalances.sort((a, b) => {
      const absDiff = Math.abs(b.netWithMeMinor) - Math.abs(a.netWithMeMinor);
      if (absDiff !== 0) return absDiff;
      return a.personId.localeCompare(b.personId);
    });

    const unsettledPeopleCount = personBalances.filter((p) => p.netWithMeMinor !== 0).length;

    return {
      currentUserId,
      totalOwedToMeMinor,
      totalIOweMinor,
      netBalanceMinor: totalOwedToMeMinor - totalIOweMinor,
      totalPoolCashHeldByMeMinor,
      unsettledPeopleCount,
      personBalances,
      groupLedgers,
    };
  }

  /**
   * Computes a single expense's personal net impact for `currentUserId` ('me'), including Pool funding metadata.
   * Positive = you lent (paid more than your share); Negative = you borrowed; 0 = settled or not involved.
   */
  public static computeExpenseImpactForUser(
    expense: SplitExpenseModel,
    personId: string = 'me'
  ): {
    isInvolved: boolean;
    paidMinor: number;
    owedMinor: number;
    netMinor: number;
    poolPaidMinor: number;
    isFullyPoolPaid: boolean;
  } {
    const paidMinor = expense.payers
      .filter((p) => p.personId === personId)
      .reduce((sum, p) => sum + p.amountMinor, 0);
    const poolPaidMinor = SplitwiseCalculationEngine.getExpensePoolAmountMinor(expense);
    const owedMinor = expense.participants
      .filter((p) => p.personId === personId)
      .reduce((sum, p) => sum + p.owedMinor, 0);
    const isInvolved =
      expense.payers.some((p) => p.personId === personId) ||
      expense.participants.some((p) => p.personId === personId);
    return {
      isInvolved,
      paidMinor,
      owedMinor,
      netMinor: paidMinor - owedMinor,
      poolPaidMinor,
      isFullyPoolPaid: poolPaidMinor > 0 && poolPaidMinor === expense.totalAmountMinor,
    };
  }
}
