import * as FileSystem from 'expo-file-system/legacy';
import {
  SplitGroupType,
  SplitMode,
  SettlementMethod,
  PoolTransactionType,
  SplitExpenseCategory,
  SplitPersonModel,
  SplitGroupModel,
  SplitPayerEntry,
  SplitParticipantEntry,
  SplitExpenseModel,
  SplitSettlementModel,
  SplitPoolTransactionModel,
  GroupLedgerResult,
  GlobalSplitwiseOverview,
} from '../types/splitwise';
import { SecurityService } from '../security/SecurityService';
import { SplitwiseCalculationEngine } from './SplitwiseCalculationEngine';
import { DateUtils } from '../utils/DateUtils';

export class SplitwiseStoreService {
  private static instance: SplitwiseStoreService;
  public static readonly CURRENT_USER_ID = 'me';
  private readonly LOCAL_VAULT_FILENAME = 'splitwise_vault_cache.enc';

  private people: Map<string, SplitPersonModel> = new Map();
  private groups: Map<string, SplitGroupModel> = new Map();
  private expenses: Map<string, SplitExpenseModel> = new Map();
  private settlements: Map<string, SplitSettlementModel> = new Map();
  private poolTransactions: Map<string, SplitPoolTransactionModel> = new Map();
  private isLoaded: boolean = false;

  private constructor() {
    this.ensureCurrentUser('You', '🧔🏽');
  }

  public static getInstance(): SplitwiseStoreService {
    if (!SplitwiseStoreService.instance) {
      SplitwiseStoreService.instance = new SplitwiseStoreService();
    }
    return SplitwiseStoreService.instance;
  }

  public static sanitizeText(raw: string, maxLength: number = 80): string {
    if (typeof raw !== 'string') return '';
    return raw.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, maxLength);
  }

  public static validateIsoDate(dateStr?: string): string | undefined {
    if (!dateStr) return undefined;
    const trimmed = dateStr.trim();
    if (!trimmed) return undefined;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      throw new Error('Date must be in YYYY-MM-DD format.');
    }
    const [y, m, d] = trimmed.split('-').map(Number);
    const parsed = new Date(Date.UTC(y, m - 1, d));
    if (
      isNaN(parsed.getTime()) ||
      parsed.getUTCFullYear() !== y ||
      parsed.getUTCMonth() !== m - 1 ||
      parsed.getUTCDate() !== d
    ) {
      throw new Error('Please enter a valid calendar date.');
    }
    return trimmed;
  }

  private ensureCurrentUser(name: string, avatarEmoji: string): void {
    const existing = this.people.get(SplitwiseStoreService.CURRENT_USER_ID);
    const cleanName = SplitwiseStoreService.sanitizeText(name, 40) || 'You';
    if (!existing) {
      this.people.set(
        SplitwiseStoreService.CURRENT_USER_ID,
        new SplitPersonModel(
          SplitwiseStoreService.CURRENT_USER_ID,
          cleanName,
          avatarEmoji || '🧔🏽',
          undefined,
          true
        )
      );
    } else {
      existing.name = cleanName;
      existing.avatarEmoji = avatarEmoji || existing.avatarEmoji || '🧔🏽';
      existing.isCurrentUser = true;
      this.people.set(SplitwiseStoreService.CURRENT_USER_ID, existing);
    }
  }

  public async syncCurrentUserProfile(name: string, avatarEmoji: string): Promise<void> {
    await this.loadFromLocalVault();
    this.ensureCurrentUser(name, avatarEmoji);
    await this.saveToLocalVault();
  }

  public async loadFromLocalVault(): Promise<void> {
    if (this.isLoaded) return;
    try {
      const fileUri = `${FileSystem.documentDirectory}${this.LOCAL_VAULT_FILENAME}`;
      const fileInfo = await FileSystem.getInfoAsync(fileUri);
      if (fileInfo.exists) {
        const encryptedContent = await FileSystem.readAsStringAsync(fileUri);
        const decryptedJson = await SecurityService.decryptZeroKnowledgePayload(encryptedContent);
        await this.importSplitwiseJson(decryptedJson, false);
      }
      this.isLoaded = true;
    } catch (error) {
      console.warn('Splitwise vault read fallback:', error);
      this.ensureCurrentUser('You', '🧔🏽');
      this.isLoaded = true;
    }
  }

  public async saveToLocalVault(): Promise<void> {
    try {
      const rawJson = this.exportSplitwiseJson();
      const encryptedContent = await SecurityService.encryptZeroKnowledgePayload(rawJson);
      const fileUri = `${FileSystem.documentDirectory}${this.LOCAL_VAULT_FILENAME}`;
      await FileSystem.writeAsStringAsync(fileUri, encryptedContent);
    } catch (error) {
      console.warn('Splitwise vault write warning:', error);
    }
  }

  // --- People API ---
  public async getPeople(): Promise<SplitPersonModel[]> {
    await this.loadFromLocalVault();
    return Array.from(this.people.values()).sort((a, b) => {
      if (a.isCurrentUser) return -1;
      if (b.isCurrentUser) return 1;
      return a.name.localeCompare(b.name);
    });
  }

  public async addPerson(
    name: string,
    avatarEmoji: string = '🙂',
    phoneOrUpi?: string
  ): Promise<SplitPersonModel> {
    await this.loadFromLocalVault();
    const cleanName = SplitwiseStoreService.sanitizeText(name, 50);
    if (!cleanName) {
      throw new Error('Please enter a valid person name.');
    }
    const cleanContact = phoneOrUpi ? SplitwiseStoreService.sanitizeText(phoneOrUpi, 60) : undefined;
    const id = `sp-person-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const person = new SplitPersonModel(id, cleanName, avatarEmoji || '🙂', cleanContact || undefined, false);
    this.people.set(person.id, person);
    await this.saveToLocalVault();
    return person;
  }

  public async updatePerson(
    personId: string,
    updates: { name?: string; avatarEmoji?: string; phoneOrUpi?: string }
  ): Promise<SplitPersonModel> {
    await this.loadFromLocalVault();
    const existing = this.people.get(personId);
    if (!existing) {
      throw new Error('Person not found.');
    }
    if (updates.name !== undefined) {
      const cleanName = SplitwiseStoreService.sanitizeText(updates.name, 50);
      if (!cleanName) {
        throw new Error('Person name cannot be empty.');
      }
      existing.name = cleanName;
    }
    if (updates.avatarEmoji !== undefined && updates.avatarEmoji.trim()) {
      existing.avatarEmoji = updates.avatarEmoji.trim();
    }
    if (updates.phoneOrUpi !== undefined) {
      const cleanContact = SplitwiseStoreService.sanitizeText(updates.phoneOrUpi, 60);
      existing.phoneOrUpi = cleanContact || undefined;
    }
    this.people.set(existing.id, existing);
    await this.saveToLocalVault();
    return existing;
  }

  public async deletePerson(personId: string): Promise<void> {
    await this.loadFromLocalVault();
    if (personId === SplitwiseStoreService.CURRENT_USER_ID) {
      throw new Error('You cannot remove yourself from Splitwise.');
    }
    const inGroup = Array.from(this.groups.values()).some((g) => g.memberIds.includes(personId));
    if (inGroup) {
      throw new Error('Remove this person from all groups first before deleting them.');
    }
    const hasExpense = Array.from(this.expenses.values()).some(
      (e) =>
        e.payers.some((p) => p.personId === personId) ||
        e.participants.some((p) => p.personId === personId)
    );
    const hasSettlement = Array.from(this.settlements.values()).some(
      (s) => s.fromPersonId === personId || s.toPersonId === personId
    );
    const hasPoolTx = Array.from(this.poolTransactions.values()).some(
      (t) => t.personId === personId
    );
    if (hasExpense || hasSettlement || hasPoolTx) {
      throw new Error(
        'This person is referenced by recorded expenses, pool transactions, or settlements and cannot be deleted.'
      );
    }
    this.people.delete(personId);
    await this.saveToLocalVault();
  }

  // --- Groups API ---
  public async getGroups(): Promise<SplitGroupModel[]> {
    await this.loadFromLocalVault();
    return Array.from(this.groups.values()).sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  }

  public async createGroup(params: {
    name: string;
    type: SplitGroupType;
    emoji?: string;
    memberIds: string[];
    description?: string;
    simplifyDebts?: boolean;
    startDate?: string;
    endDate?: string;
  }): Promise<SplitGroupModel> {
    await this.loadFromLocalVault();
    const cleanName = SplitwiseStoreService.sanitizeText(params.name, 60);
    if (!cleanName) {
      throw new Error('Please enter a group name.');
    }
    const cleanDesc = params.description
      ? SplitwiseStoreService.sanitizeText(params.description, 120)
      : undefined;
    const validStart = SplitwiseStoreService.validateIsoDate(params.startDate);
    const validEnd = SplitwiseStoreService.validateIsoDate(params.endDate);
    if (validStart && validEnd && validEnd < validStart) {
      throw new Error('End date cannot be earlier than start date.');
    }

    const memberSet = new Set<string>([SplitwiseStoreService.CURRENT_USER_ID]);
    params.memberIds.forEach((id) => {
      if (this.people.has(id)) {
        memberSet.add(id);
      }
    });

    const id = `sp-grp-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const nowIso = new Date().toISOString();
    const group = new SplitGroupModel(
      id,
      cleanName,
      params.type === 'TRIP' ? 'TRIP' : 'DAILY',
      params.emoji || (params.type === 'TRIP' ? '✈️' : '🛒'),
      Array.from(memberSet),
      cleanDesc || undefined,
      params.simplifyDebts !== undefined ? Boolean(params.simplifyDebts) : true,
      validStart,
      validEnd,
      false,
      nowIso,
      nowIso
    );
    this.groups.set(group.id, group);
    await this.saveToLocalVault();
    return group;
  }

  public async updateGroup(
    groupId: string,
    updates: {
      name?: string;
      type?: SplitGroupType;
      emoji?: string;
      description?: string;
      simplifyDebts?: boolean;
      startDate?: string;
      endDate?: string;
      isArchived?: boolean;
    }
  ): Promise<SplitGroupModel> {
    await this.loadFromLocalVault();
    const existing = this.groups.get(groupId);
    if (!existing) {
      throw new Error('Group not found.');
    }
    if (updates.name !== undefined) {
      const cleanName = SplitwiseStoreService.sanitizeText(updates.name, 60);
      if (!cleanName) {
        throw new Error('Group name cannot be empty.');
      }
      existing.name = cleanName;
    }
    if (updates.type !== undefined) {
      existing.type = updates.type === 'TRIP' ? 'TRIP' : 'DAILY';
    }
    if (updates.emoji !== undefined && updates.emoji.trim()) {
      existing.emoji = updates.emoji.trim();
    }
    if (updates.description !== undefined) {
      const cleanDesc = SplitwiseStoreService.sanitizeText(updates.description, 120);
      existing.description = cleanDesc || undefined;
    }
    if (updates.simplifyDebts !== undefined) {
      existing.simplifyDebts = Boolean(updates.simplifyDebts);
    }
    if (updates.startDate !== undefined) {
      existing.startDate = SplitwiseStoreService.validateIsoDate(updates.startDate);
    }
    if (updates.endDate !== undefined) {
      existing.endDate = SplitwiseStoreService.validateIsoDate(updates.endDate);
    }
    if (existing.startDate && existing.endDate && existing.endDate < existing.startDate) {
      throw new Error('End date cannot be earlier than start date.');
    }
    if (updates.isArchived !== undefined) {
      existing.isArchived = Boolean(updates.isArchived);
    }
    existing.updatedAt = new Date().toISOString();
    this.groups.set(existing.id, existing);
    await this.saveToLocalVault();
    return existing;
  }

  public async addMemberToGroup(groupId: string, personId: string): Promise<SplitGroupModel> {
    await this.loadFromLocalVault();
    const group = this.groups.get(groupId);
    if (!group) {
      throw new Error('Group not found.');
    }
    if (!this.people.has(personId)) {
      throw new Error('Selected person does not exist.');
    }
    if (!group.memberIds.includes(personId)) {
      group.memberIds = [...group.memberIds, personId];
      group.updatedAt = new Date().toISOString();
      this.groups.set(group.id, group);
      await this.saveToLocalVault();
    }
    return group;
  }

  public async removeMemberFromGroup(groupId: string, personId: string): Promise<SplitGroupModel> {
    await this.loadFromLocalVault();
    if (personId === SplitwiseStoreService.CURRENT_USER_ID) {
      throw new Error('You cannot remove yourself from a group.');
    }
    const group = this.groups.get(groupId);
    if (!group) {
      throw new Error('Group not found.');
    }

    const groupExpenses = Array.from(this.expenses.values()).filter((e) => e.groupId === groupId);
    const groupSettlements = Array.from(this.settlements.values()).filter((s) => s.groupId === groupId);
    const groupPoolTxs = Array.from(this.poolTransactions.values()).filter((t) => t.groupId === groupId);

    const ledger = SplitwiseCalculationEngine.computeGroupLedger(
      group,
      groupExpenses,
      groupSettlements,
      groupPoolTxs
    );
    const memberSummary = ledger.memberSummaries.find((m) => m.personId === personId);
    if (memberSummary && memberSummary.netBalanceMinor !== 0) {
      throw new Error('This member has an unsettled balance. Settle their balance before removing them.');
    }

    if (
      ledger.poolSummary.custodianId === personId &&
      ledger.poolSummary.remainingMinor > 0
    ) {
      throw new Error(
        'This member is currently holding unspent Group Pool cash. Transfer custody or refund the pool first.'
      );
    }

    const hasHistory =
      groupExpenses.some(
        (e) =>
          e.payers.some((p) => p.personId === personId) ||
          e.participants.some((p) => p.personId === personId)
      ) ||
      groupSettlements.some((s) => s.fromPersonId === personId || s.toPersonId === personId) ||
      groupPoolTxs.some((t) => t.personId === personId);

    if (hasHistory) {
      throw new Error('This member is part of existing expenses or pool transactions in this group and cannot be removed.');
    }

    group.memberIds = group.memberIds.filter((id) => id !== personId);
    if (group.poolCustodianId === personId) {
      group.poolCustodianId = SplitwiseStoreService.CURRENT_USER_ID;
    }
    group.updatedAt = new Date().toISOString();
    this.groups.set(group.id, group);
    await this.saveToLocalVault();
    return group;
  }

  public async deleteGroup(groupId: string): Promise<void> {
    await this.loadFromLocalVault();
    this.groups.delete(groupId);
    Array.from(this.expenses.values())
      .filter((e) => e.groupId === groupId)
      .forEach((e) => this.expenses.delete(e.id));
    Array.from(this.settlements.values())
      .filter((s) => s.groupId === groupId)
      .forEach((s) => this.settlements.delete(s.id));
    Array.from(this.poolTransactions.values())
      .filter((t) => t.groupId === groupId)
      .forEach((t) => this.poolTransactions.delete(t.id));
    await this.saveToLocalVault();
  }

  // --- Expenses API ---
  public async getExpenses(): Promise<SplitExpenseModel[]> {
    await this.loadFromLocalVault();
    return Array.from(this.expenses.values()).sort((a, b) => {
      const dateCmp = b.date.localeCompare(a.date);
      if (dateCmp !== 0) return dateCmp;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }

  public async getExpensesByGroup(groupId: string): Promise<SplitExpenseModel[]> {
    const all = await this.getExpenses();
    return all.filter((e) => e.groupId === groupId);
  }

  public async addExpense(expense: SplitExpenseModel): Promise<SplitExpenseModel> {
    await this.loadFromLocalVault();
    const group = this.groups.get(expense.groupId);
    if (!group) {
      throw new Error('Target group does not exist.');
    }

    const cleanTitle = SplitwiseStoreService.sanitizeText(expense.title, 80);
    if (!cleanTitle) {
      throw new Error('Please enter an expense description.');
    }
    const cleanDate = SplitwiseStoreService.validateIsoDate(expense.date) || new Date().toISOString().split('T')[0];
    const cleanNotes = expense.notes ? SplitwiseStoreService.sanitizeText(expense.notes, 160) : undefined;

    const normalizedExpense = new SplitExpenseModel(
      expense.id || `sp-exp-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      expense.groupId,
      cleanTitle,
      expense.category || 'OTHER',
      expense.totalAmountMinor,
      expense.splitMode,
      expense.payers,
      expense.participants,
      cleanDate,
      cleanNotes || undefined,
      expense.createdAt || new Date().toISOString(),
      new Date().toISOString()
    );

    const groupExpenses = Array.from(this.expenses.values()).filter((e) => e.groupId === group.id);
    const groupPoolTxs = Array.from(this.poolTransactions.values()).filter((t) => t.groupId === group.id);
    const availablePoolMinor = SplitwiseCalculationEngine.computePoolSummary(
      group,
      groupExpenses,
      groupPoolTxs
    ).remainingMinor;

    SplitwiseCalculationEngine.validateExpense(
      normalizedExpense,
      group.memberIds,
      availablePoolMinor
    );

    this.expenses.set(normalizedExpense.id, normalizedExpense);
    group.updatedAt = new Date().toISOString();
    this.groups.set(group.id, group);
    await this.saveToLocalVault();
    return normalizedExpense;
  }

  public async updateExpense(expense: SplitExpenseModel): Promise<SplitExpenseModel> {
    await this.loadFromLocalVault();
    const existing = this.expenses.get(expense.id);
    if (!existing) {
      return this.addExpense(expense);
    }
    const group = this.groups.get(expense.groupId);
    if (!group) {
      throw new Error('Target group does not exist.');
    }

    const cleanTitle = SplitwiseStoreService.sanitizeText(expense.title, 80);
    if (!cleanTitle) {
      throw new Error('Please enter an expense description.');
    }
    const cleanDate = SplitwiseStoreService.validateIsoDate(expense.date) || existing.date;
    const cleanNotes = expense.notes ? SplitwiseStoreService.sanitizeText(expense.notes, 160) : undefined;

    const updated = new SplitExpenseModel(
      existing.id,
      expense.groupId,
      cleanTitle,
      expense.category || 'OTHER',
      expense.totalAmountMinor,
      expense.splitMode,
      expense.payers,
      expense.participants,
      cleanDate,
      cleanNotes || undefined,
      existing.createdAt,
      new Date().toISOString()
    );

    const groupExpenses = Array.from(this.expenses.values()).filter((e) => e.groupId === group.id);
    const groupPoolTxs = Array.from(this.poolTransactions.values()).filter((t) => t.groupId === group.id);
    const currentRemaining = SplitwiseCalculationEngine.computePoolSummary(
      group,
      groupExpenses,
      groupPoolTxs
    ).remainingMinor;
    // Credit back the existing expense's own pool usage when validating its updated pool amount
    const existingPoolUsage =
      existing.groupId === group.id
        ? SplitwiseCalculationEngine.getExpensePoolAmountMinor(existing)
        : 0;
    const availablePoolForEdit = currentRemaining + existingPoolUsage;

    SplitwiseCalculationEngine.validateExpense(updated, group.memberIds, availablePoolForEdit);

    this.expenses.set(updated.id, updated);
    group.updatedAt = new Date().toISOString();
    this.groups.set(group.id, group);
    await this.saveToLocalVault();
    return updated;
  }

  public async deleteExpense(expenseId: string): Promise<void> {
    await this.loadFromLocalVault();
    const existing = this.expenses.get(expenseId);
    if (!existing) return;
    this.expenses.delete(expenseId);
    const group = this.groups.get(existing.groupId);
    if (group) {
      group.updatedAt = new Date().toISOString();
      this.groups.set(group.id, group);
    }
    await this.saveToLocalVault();
  }

  // --- Settlements API ---
  public async getSettlements(): Promise<SplitSettlementModel[]> {
    await this.loadFromLocalVault();
    return Array.from(this.settlements.values()).sort(
      (a, b) => new Date(b.settledAt).getTime() - new Date(a.settledAt).getTime()
    );
  }

  public async getSettlementsByGroup(groupId: string): Promise<SplitSettlementModel[]> {
    const all = await this.getSettlements();
    return all.filter((s) => s.groupId === groupId);
  }

  public async recordSettlement(params: {
    groupId: string;
    fromPersonId: string;
    toPersonId: string;
    amountMinor: number;
    method?: SettlementMethod;
    date?: string;
    notes?: string;
  }): Promise<SplitSettlementModel> {
    await this.loadFromLocalVault();
    const group = this.groups.get(params.groupId);
    if (!group) {
      throw new Error('Target group does not exist.');
    }

    const validDate =
      SplitwiseStoreService.validateIsoDate(params.date) || DateUtils.getTodayLocalIsoDate();
    const settledAtIso =
      DateUtils.isoDateToUtcMidnightIso(validDate) || new Date().toISOString();

    const cleanNotes = params.notes ? SplitwiseStoreService.sanitizeText(params.notes, 120) : undefined;
    const settlement = new SplitSettlementModel(
      `sp-settle-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      params.groupId,
      params.fromPersonId,
      params.toPersonId,
      params.amountMinor,
      params.method || 'UPI',
      cleanNotes || undefined,
      settledAtIso
    );

    SplitwiseCalculationEngine.validateSettlement(settlement, group.memberIds);

    this.settlements.set(settlement.id, settlement);
    group.updatedAt = new Date().toISOString();
    this.groups.set(group.id, group);
    await this.saveToLocalVault();
    return settlement;
  }

  public async deleteSettlement(settlementId: string): Promise<void> {
    await this.loadFromLocalVault();
    const existing = this.settlements.get(settlementId);
    if (!existing) return;
    this.settlements.delete(settlementId);
    const group = this.groups.get(existing.groupId);
    if (group) {
      group.updatedAt = new Date().toISOString();
      this.groups.set(group.id, group);
    }
    await this.saveToLocalVault();
  }

  // --- Group Pool (Collected Fund) API ---
  public async getPoolTransactions(): Promise<SplitPoolTransactionModel[]> {
    await this.loadFromLocalVault();
    return Array.from(this.poolTransactions.values()).sort((a, b) => {
      const dateCmp = b.date.localeCompare(a.date);
      if (dateCmp !== 0) return dateCmp;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }

  public async getPoolTransactionsByGroup(groupId: string): Promise<SplitPoolTransactionModel[]> {
    const all = await this.getPoolTransactions();
    return all.filter((t) => t.groupId === groupId);
  }

  public async setGroupPoolCustodian(groupId: string, custodianId: string): Promise<SplitGroupModel> {
    await this.loadFromLocalVault();
    const group = this.groups.get(groupId);
    if (!group) {
      throw new Error('Target group does not exist.');
    }
    if (
      SplitwiseCalculationEngine.isPoolPayer(custodianId) ||
      !group.memberIds.includes(custodianId)
    ) {
      throw new Error('Pool custodian must be a valid member of the group.');
    }
    group.poolCustodianId = custodianId;
    group.updatedAt = new Date().toISOString();
    this.groups.set(group.id, group);
    await this.saveToLocalVault();
    return group;
  }

  public async addPoolContribution(params: {
    groupId: string;
    personId: string;
    amountMinor: number;
    method?: SettlementMethod;
    date?: string;
    notes?: string;
  }): Promise<SplitPoolTransactionModel> {
    await this.loadFromLocalVault();
    const group = this.groups.get(params.groupId);
    if (!group) {
      throw new Error('Target group does not exist.');
    }

    const cleanDate =
      SplitwiseStoreService.validateIsoDate(params.date) || new Date().toISOString().split('T')[0];
    const cleanNotes = params.notes ? SplitwiseStoreService.sanitizeText(params.notes, 120) : undefined;
    const tx = new SplitPoolTransactionModel(
      `sp-pool-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      params.groupId,
      params.personId,
      'CONTRIBUTION',
      params.amountMinor,
      params.method || 'UPI',
      cleanDate,
      cleanNotes || undefined,
      new Date().toISOString()
    );

    SplitwiseCalculationEngine.validatePoolTransaction(tx, group.memberIds);

    this.poolTransactions.set(tx.id, tx);
    group.updatedAt = new Date().toISOString();
    this.groups.set(group.id, group);
    await this.saveToLocalVault();
    return tx;
  }

  public async addBulkPoolContributions(params: {
    groupId: string;
    contributions: Array<{ personId: string; amountMinor: number }>;
    method?: SettlementMethod;
    date?: string;
    notes?: string;
  }): Promise<SplitPoolTransactionModel[]> {
    await this.loadFromLocalVault();
    const group = this.groups.get(params.groupId);
    if (!group) {
      throw new Error('Target group does not exist.');
    }
    if (!Array.isArray(params.contributions) || params.contributions.length === 0) {
      throw new Error('Select at least one member to collect pool money from.');
    }

    const cleanDate =
      SplitwiseStoreService.validateIsoDate(params.date) || new Date().toISOString().split('T')[0];
    const cleanNotes = params.notes ? SplitwiseStoreService.sanitizeText(params.notes, 120) : undefined;
    const nowBase = Date.now();
    const created: SplitPoolTransactionModel[] = [];

    // Validate all entries before committing (atomic all-or-nothing)
    for (let i = 0; i < params.contributions.length; i++) {
      const entry = params.contributions[i];
      const tx = new SplitPoolTransactionModel(
        `sp-pool-${nowBase}-${i}-${Math.floor(Math.random() * 10000)}`,
        params.groupId,
        entry.personId,
        'CONTRIBUTION',
        entry.amountMinor,
        params.method || 'UPI',
        cleanDate,
        cleanNotes || undefined,
        new Date(nowBase + i).toISOString()
      );
      SplitwiseCalculationEngine.validatePoolTransaction(tx, group.memberIds);
      created.push(tx);
    }

    for (const tx of created) {
      this.poolTransactions.set(tx.id, tx);
    }
    group.updatedAt = new Date().toISOString();
    this.groups.set(group.id, group);
    await this.saveToLocalVault();
    return created;
  }

  public async recordPoolRefund(params: {
    groupId: string;
    personId: string;
    amountMinor: number;
    method?: SettlementMethod;
    date?: string;
    notes?: string;
  }): Promise<SplitPoolTransactionModel> {
    await this.loadFromLocalVault();
    const group = this.groups.get(params.groupId);
    if (!group) {
      throw new Error('Target group does not exist.');
    }

    const groupExpenses = Array.from(this.expenses.values()).filter((e) => e.groupId === group.id);
    const groupPoolTxs = Array.from(this.poolTransactions.values()).filter((t) => t.groupId === group.id);
    const currentRemaining = SplitwiseCalculationEngine.computePoolSummary(
      group,
      groupExpenses,
      groupPoolTxs
    ).remainingMinor;

    const cleanDate =
      SplitwiseStoreService.validateIsoDate(params.date) || new Date().toISOString().split('T')[0];
    const cleanNotes = params.notes ? SplitwiseStoreService.sanitizeText(params.notes, 120) : undefined;
    const tx = new SplitPoolTransactionModel(
      `sp-pool-ref-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      params.groupId,
      params.personId,
      'REFUND',
      params.amountMinor,
      params.method || 'UPI',
      cleanDate,
      cleanNotes || undefined,
      new Date().toISOString()
    );

    SplitwiseCalculationEngine.validatePoolTransaction(tx, group.memberIds, currentRemaining);

    this.poolTransactions.set(tx.id, tx);
    group.updatedAt = new Date().toISOString();
    this.groups.set(group.id, group);
    await this.saveToLocalVault();
    return tx;
  }

  public async distributeRemainingPool(params: {
    groupId: string;
    method?: SettlementMethod;
    date?: string;
    notes?: string;
  }): Promise<SplitPoolTransactionModel[]> {
    await this.loadFromLocalVault();
    const group = this.groups.get(params.groupId);
    if (!group) {
      throw new Error('Target group does not exist.');
    }

    const groupExpenses = Array.from(this.expenses.values()).filter((e) => e.groupId === group.id);
    const groupSettlements = Array.from(this.settlements.values()).filter((s) => s.groupId === group.id);
    const groupPoolTxs = Array.from(this.poolTransactions.values()).filter((t) => t.groupId === group.id);

    const plan = SplitwiseCalculationEngine.computePoolDistributionPlan(
      group,
      groupExpenses,
      groupSettlements,
      groupPoolTxs
    );
    if (plan.length === 0) {
      throw new Error('There is no remaining Group Pool balance to refund.');
    }

    const cleanDate =
      SplitwiseStoreService.validateIsoDate(params.date) || new Date().toISOString().split('T')[0];
    const cleanNotes = params.notes
      ? SplitwiseStoreService.sanitizeText(params.notes, 120)
      : 'Leftover pool refund';

    let available = SplitwiseCalculationEngine.computePoolSummary(
      group,
      groupExpenses,
      groupPoolTxs
    ).remainingMinor;
    const nowBase = Date.now();
    const created: SplitPoolTransactionModel[] = [];

    for (let i = 0; i < plan.length; i++) {
      const item = plan[i];
      const tx = new SplitPoolTransactionModel(
        `sp-pool-dist-${nowBase}-${i}-${Math.floor(Math.random() * 10000)}`,
        params.groupId,
        item.personId,
        'REFUND',
        item.amountMinor,
        params.method || 'UPI',
        cleanDate,
        cleanNotes,
        new Date(nowBase + i).toISOString()
      );
      SplitwiseCalculationEngine.validatePoolTransaction(tx, group.memberIds, available);
      available -= item.amountMinor;
      created.push(tx);
    }

    for (const tx of created) {
      this.poolTransactions.set(tx.id, tx);
    }
    group.updatedAt = new Date().toISOString();
    this.groups.set(group.id, group);
    await this.saveToLocalVault();
    return created;
  }

  public async deletePoolTransaction(transactionId: string): Promise<void> {
    await this.loadFromLocalVault();
    const existing = this.poolTransactions.get(transactionId);
    if (!existing) return;

    const group = this.groups.get(existing.groupId);
    if (group && existing.type === 'CONTRIBUTION') {
      const groupExpenses = Array.from(this.expenses.values()).filter((e) => e.groupId === group.id);
      const groupPoolTxs = Array.from(this.poolTransactions.values()).filter((t) => t.groupId === group.id);
      const currentRemaining = SplitwiseCalculationEngine.computePoolSummary(
        group,
        groupExpenses,
        groupPoolTxs
      ).remainingMinor;
      if (currentRemaining - existing.amountMinor < 0) {
        const shortfall = Math.abs(currentRemaining - existing.amountMinor);
        throw new Error(
          `Cannot delete this pool contribution because ${(shortfall / 100).toFixed(2)} of it has already been spent or refunded. Edit or remove pool expenses/refunds first.`
        );
      }
    }

    this.poolTransactions.delete(transactionId);
    if (group) {
      group.updatedAt = new Date().toISOString();
      this.groups.set(group.id, group);
    }
    await this.saveToLocalVault();
  }

  // --- Computed Queries ---
  public async getGlobalOverview(): Promise<GlobalSplitwiseOverview> {
    const groups = await this.getGroups();
    const expenses = await this.getExpenses();
    const settlements = await this.getSettlements();
    const poolTransactions = await this.getPoolTransactions();
    return SplitwiseCalculationEngine.computeGlobalOverview(
      groups,
      expenses,
      settlements,
      SplitwiseStoreService.CURRENT_USER_ID,
      poolTransactions
    );
  }

  public async getGroupLedger(groupId: string): Promise<GroupLedgerResult | null> {
    await this.loadFromLocalVault();
    const group = this.groups.get(groupId);
    if (!group) return null;
    const expenses = await this.getExpensesByGroup(groupId);
    const settlements = await this.getSettlementsByGroup(groupId);
    const poolTransactions = await this.getPoolTransactionsByGroup(groupId);
    return SplitwiseCalculationEngine.computeGroupLedger(
      group,
      expenses,
      settlements,
      poolTransactions
    );
  }

  // --- JSON Serialization (Isolated Encrypted Vault) ---
  public exportSplitwiseJson(): string {
    const payload = {
      version: 2,
      people: Array.from(this.people.values()),
      groups: Array.from(this.groups.values()),
      expenses: Array.from(this.expenses.values()),
      settlements: Array.from(this.settlements.values()),
      poolTransactions: Array.from(this.poolTransactions.values()),
      exportedAt: new Date().toISOString(),
    };
    return JSON.stringify(payload, null, 2);
  }

  public async importSplitwiseJson(jsonString: string, persistAfterImport: boolean = true): Promise<void> {
    const parsed = JSON.parse(jsonString);
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Invalid Splitwise vault format.');
    }

    if (Array.isArray(parsed.people)) {
      this.people.clear();
      parsed.people.forEach((p: any) => {
        if (!p || !p.id || !p.name) return;
        const person = new SplitPersonModel(
          String(p.id),
          SplitwiseStoreService.sanitizeText(String(p.name), 50) || 'Member',
          typeof p.avatarEmoji === 'string' ? p.avatarEmoji : '🙂',
          p.phoneOrUpi ? SplitwiseStoreService.sanitizeText(String(p.phoneOrUpi), 60) : undefined,
          Boolean(p.isCurrentUser) || String(p.id) === SplitwiseStoreService.CURRENT_USER_ID,
          typeof p.createdAt === 'string' ? p.createdAt : new Date().toISOString()
        );
        this.people.set(person.id, person);
      });
    }
    this.ensureCurrentUser(
      this.people.get(SplitwiseStoreService.CURRENT_USER_ID)?.name || 'You',
      this.people.get(SplitwiseStoreService.CURRENT_USER_ID)?.avatarEmoji || '🧔🏽'
    );

    if (Array.isArray(parsed.groups)) {
      this.groups.clear();
      parsed.groups.forEach((g: any) => {
        if (!g || !g.id || !g.name) return;
        const groupType: SplitGroupType = g.type === 'TRIP' ? 'TRIP' : 'DAILY';
        const memberIds: string[] = Array.isArray(g.memberIds)
          ? Array.from(new Set(g.memberIds.map((m: any) => String(m))))
          : [SplitwiseStoreService.CURRENT_USER_ID];
        const group = new SplitGroupModel(
          String(g.id),
          SplitwiseStoreService.sanitizeText(String(g.name), 60) || 'Group',
          groupType,
          typeof g.emoji === 'string' ? g.emoji : groupType === 'TRIP' ? '✈️' : '🛒',
          memberIds,
          g.description ? SplitwiseStoreService.sanitizeText(String(g.description), 120) : undefined,
          g.simplifyDebts !== undefined ? Boolean(g.simplifyDebts) : true,
          typeof g.startDate === 'string' ? g.startDate : undefined,
          typeof g.endDate === 'string' ? g.endDate : undefined,
          Boolean(g.isArchived),
          typeof g.createdAt === 'string' ? g.createdAt : new Date().toISOString(),
          typeof g.updatedAt === 'string' ? g.updatedAt : new Date().toISOString(),
          typeof g.poolCustodianId === 'string' && !SplitwiseCalculationEngine.isPoolPayer(g.poolCustodianId)
            ? g.poolCustodianId
            : SplitwiseStoreService.CURRENT_USER_ID
        );
        this.groups.set(group.id, group);
      });
    }

    if (Array.isArray(parsed.expenses)) {
      this.expenses.clear();
      parsed.expenses.forEach((e: any) => {
        if (!e || !e.id || !e.groupId) return;
        const payers: SplitPayerEntry[] = Array.isArray(e.payers)
          ? e.payers.map((p: any) => new SplitPayerEntry(String(p.personId), Math.round(Number(p.amountMinor) || 0)))
          : [];
        const participants: SplitParticipantEntry[] = Array.isArray(e.participants)
          ? e.participants.map(
              (p: any) =>
                new SplitParticipantEntry(
                  String(p.personId),
                  Number(p.shareInput) || 0,
                  Math.round(Number(p.owedMinor) || 0)
                )
            )
          : [];
        const validModes: SplitMode[] = ['EQUAL', 'EXACT', 'PERCENTAGE', 'SHARES'];
        const splitMode: SplitMode = validModes.includes(e.splitMode) ? e.splitMode : 'EQUAL';
        const expense = new SplitExpenseModel(
          String(e.id),
          String(e.groupId),
          SplitwiseStoreService.sanitizeText(String(e.title || 'Expense'), 80),
          (e.category as SplitExpenseCategory) || 'OTHER',
          Math.round(Number(e.totalAmountMinor) || 0),
          splitMode,
          payers,
          participants,
          typeof e.date === 'string' ? e.date : new Date().toISOString().split('T')[0],
          e.notes ? SplitwiseStoreService.sanitizeText(String(e.notes), 160) : undefined,
          typeof e.createdAt === 'string' ? e.createdAt : new Date().toISOString(),
          typeof e.updatedAt === 'string' ? e.updatedAt : new Date().toISOString()
        );
        try {
          SplitwiseCalculationEngine.validateExpense(expense);
          this.expenses.set(expense.id, expense);
        } catch {
          // Skip corrupted entries safely rather than poisoning the ledger
        }
      });
    }

    if (Array.isArray(parsed.settlements)) {
      this.settlements.clear();
      parsed.settlements.forEach((s: any) => {
        if (!s || !s.id || !s.groupId) return;
        const validMethods: SettlementMethod[] = ['CASH', 'UPI', 'BANK', 'CARD', 'OTHER'];
        const method: SettlementMethod = validMethods.includes(s.method) ? s.method : 'UPI';
        const settlement = new SplitSettlementModel(
          String(s.id),
          String(s.groupId),
          String(s.fromPersonId),
          String(s.toPersonId),
          Math.round(Number(s.amountMinor) || 0),
          method,
          s.notes ? SplitwiseStoreService.sanitizeText(String(s.notes), 120) : undefined,
          typeof s.settledAt === 'string' ? s.settledAt : new Date().toISOString()
        );
        try {
          SplitwiseCalculationEngine.validateSettlement(settlement);
          this.settlements.set(settlement.id, settlement);
        } catch {
          // Skip corrupted settlement records safely
        }
      });
    }

    this.poolTransactions.clear();
    if (Array.isArray(parsed.poolTransactions)) {
      parsed.poolTransactions.forEach((pt: any) => {
        if (!pt || !pt.id || !pt.groupId) return;
        const validMethods: SettlementMethod[] = ['CASH', 'UPI', 'BANK', 'CARD', 'OTHER'];
        const method: SettlementMethod = validMethods.includes(pt.method) ? pt.method : 'UPI';
        const txType: PoolTransactionType = pt.type === 'REFUND' ? 'REFUND' : 'CONTRIBUTION';
        const tx = new SplitPoolTransactionModel(
          String(pt.id),
          String(pt.groupId),
          String(pt.personId),
          txType,
          Math.round(Number(pt.amountMinor) || 0),
          method,
          typeof pt.date === 'string' ? pt.date : new Date().toISOString().split('T')[0],
          pt.notes ? SplitwiseStoreService.sanitizeText(String(pt.notes), 120) : undefined,
          typeof pt.createdAt === 'string' ? pt.createdAt : new Date().toISOString()
        );
        try {
          SplitwiseCalculationEngine.validatePoolTransaction(tx);
          this.poolTransactions.set(tx.id, tx);
        } catch {
          // Skip corrupted pool transaction records safely
        }
      });
    }

    if (persistAfterImport) {
      await this.saveToLocalVault();
    }
  }
}
