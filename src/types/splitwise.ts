export type SplitGroupType = 'TRIP' | 'DAILY';
export type SplitMode = 'EQUAL' | 'EXACT' | 'PERCENTAGE' | 'SHARES';
export type SettlementMethod = 'CASH' | 'UPI' | 'BANK' | 'CARD' | 'OTHER';
export type PoolTransactionType = 'CONTRIBUTION' | 'REFUND';
export type SplitExpenseCategory =
  | 'GROCERIES'
  | 'FOOD'
  | 'TRANSPORT'
  | 'STAY'
  | 'TICKETS'
  | 'UTILITIES'
  | 'SHOPPING'
  | 'OTHER';

export interface SplitCategoryMeta {
  key: SplitExpenseCategory;
  label: string;
  emoji: string;
  colorHex: string;
}

export class SplitCategoryRegistry {
  public static readonly CATEGORIES: SplitCategoryMeta[] = [
    { key: 'GROCERIES', label: 'Groceries', emoji: '🛒', colorHex: '#10B981' },
    { key: 'FOOD', label: 'Food & Drinks', emoji: '🍽️', colorHex: '#FF8A00' },
    { key: 'TRANSPORT', label: 'Travel & Fuel', emoji: '🚗', colorHex: '#2B82F6' },
    { key: 'STAY', label: 'Stay & Hotel', emoji: '🏨', colorHex: '#8B5CF6' },
    { key: 'TICKETS', label: 'Tickets & Fun', emoji: '🎟️', colorHex: '#EC4899' },
    { key: 'UTILITIES', label: 'Utilities & Rent', emoji: '⚡', colorHex: '#F59E0B' },
    { key: 'SHOPPING', label: 'Shopping', emoji: '🛍️', colorHex: '#FFAE19' },
    { key: 'OTHER', label: 'Other', emoji: '🧾', colorHex: '#64748B' },
  ];

  public static getMeta(category: SplitExpenseCategory): SplitCategoryMeta {
    return (
      SplitCategoryRegistry.CATEGORIES.find((item) => item.key === category) ||
      SplitCategoryRegistry.CATEGORIES[SplitCategoryRegistry.CATEGORIES.length - 1]
    );
  }
}

export class SplitPersonModel {
  public id: string;
  public name: string;
  public avatarEmoji: string;
  public phoneOrUpi?: string;
  public isCurrentUser: boolean;
  public createdAt: string;

  constructor(
    id: string,
    name: string,
    avatarEmoji: string = '🙂',
    phoneOrUpi?: string,
    isCurrentUser: boolean = false,
    createdAt: string = new Date().toISOString()
  ) {
    this.id = id;
    this.name = name;
    this.avatarEmoji = avatarEmoji;
    this.phoneOrUpi = phoneOrUpi;
    this.isCurrentUser = isCurrentUser;
    this.createdAt = createdAt;
  }
}

export class SplitGroupModel {
  public id: string;
  public name: string;
  public type: SplitGroupType;
  public emoji: string;
  public description?: string;
  public memberIds: string[];
  public simplifyDebts: boolean;
  public startDate?: string;
  public endDate?: string;
  public isArchived: boolean;
  public createdAt: string;
  public updatedAt: string;
  public poolCustodianId: string;

  constructor(
    id: string,
    name: string,
    type: SplitGroupType,
    emoji: string = type === 'TRIP' ? '✈️' : '🛒',
    memberIds: string[] = ['me'],
    description?: string,
    simplifyDebts: boolean = true,
    startDate?: string,
    endDate?: string,
    isArchived: boolean = false,
    createdAt: string = new Date().toISOString(),
    updatedAt: string = new Date().toISOString(),
    poolCustodianId: string = 'me'
  ) {
    this.id = id;
    this.name = name;
    this.type = type;
    this.emoji = emoji;
    this.memberIds = memberIds;
    this.description = description;
    this.simplifyDebts = simplifyDebts;
    this.startDate = startDate;
    this.endDate = endDate;
    this.isArchived = isArchived;
    this.createdAt = createdAt;
    this.updatedAt = updatedAt;
    this.poolCustodianId = poolCustodianId || 'me';
  }
}

export class SplitPayerEntry {
  public personId: string;
  public amountMinor: number;

  constructor(personId: string, amountMinor: number) {
    this.personId = personId;
    this.amountMinor = amountMinor;
  }
}

export class SplitParticipantEntry {
  public personId: string;
  public shareInput: number;
  public owedMinor: number;

  constructor(personId: string, shareInput: number, owedMinor: number) {
    this.personId = personId;
    this.shareInput = shareInput;
    this.owedMinor = owedMinor;
  }
}

export class SplitExpenseModel {
  public id: string;
  public groupId: string;
  public title: string;
  public category: SplitExpenseCategory;
  public totalAmountMinor: number;
  public splitMode: SplitMode;
  public payers: SplitPayerEntry[];
  public participants: SplitParticipantEntry[];
  public date: string;
  public notes?: string;
  public createdAt: string;
  public updatedAt: string;

  constructor(
    id: string,
    groupId: string,
    title: string,
    category: SplitExpenseCategory,
    totalAmountMinor: number,
    splitMode: SplitMode,
    payers: SplitPayerEntry[],
    participants: SplitParticipantEntry[],
    date: string = new Date().toISOString().split('T')[0],
    notes?: string,
    createdAt: string = new Date().toISOString(),
    updatedAt: string = new Date().toISOString()
  ) {
    this.id = id;
    this.groupId = groupId;
    this.title = title;
    this.category = category;
    this.totalAmountMinor = totalAmountMinor;
    this.splitMode = splitMode;
    this.payers = payers;
    this.participants = participants;
    this.date = date;
    this.notes = notes;
    this.createdAt = createdAt;
    this.updatedAt = updatedAt;
  }
}

export class SplitSettlementModel {
  public id: string;
  public groupId: string;
  public fromPersonId: string;
  public toPersonId: string;
  public amountMinor: number;
  public method: SettlementMethod;
  public notes?: string;
  public settledAt: string;

  constructor(
    id: string,
    groupId: string,
    fromPersonId: string,
    toPersonId: string,
    amountMinor: number,
    method: SettlementMethod = 'UPI',
    notes?: string,
    settledAt: string = new Date().toISOString()
  ) {
    this.id = id;
    this.groupId = groupId;
    this.fromPersonId = fromPersonId;
    this.toPersonId = toPersonId;
    this.amountMinor = amountMinor;
    this.method = method;
    this.notes = notes;
    this.settledAt = settledAt;
  }
}

export class SplitPoolTransactionModel {
  public id: string;
  public groupId: string;
  public personId: string;
  public type: PoolTransactionType;
  public amountMinor: number;
  public method: SettlementMethod;
  public date: string;
  public notes?: string;
  public createdAt: string;

  constructor(
    id: string,
    groupId: string,
    personId: string,
    type: PoolTransactionType,
    amountMinor: number,
    method: SettlementMethod = 'UPI',
    date: string = new Date().toISOString().split('T')[0],
    notes?: string,
    createdAt: string = new Date().toISOString()
  ) {
    this.id = id;
    this.groupId = groupId;
    this.personId = personId;
    this.type = type;
    this.amountMinor = amountMinor;
    this.method = method;
    this.date = date;
    this.notes = notes;
    this.createdAt = createdAt;
  }
}

export interface MemberBalanceSummary {
  personId: string;
  totalPaidMinor: number;
  totalPoolContributedMinor: number;
  totalPoolRefundedMinor: number;
  poolCashHeldMinor: number;
  totalShareMinor: number;
  settlementsPaidMinor: number;
  settlementsReceivedMinor: number;
  netBalanceMinor: number;
}

export interface MemberPoolContributionSummary {
  personId: string;
  contributedMinor: number;
  refundedMinor: number;
  netContributedMinor: number;
}

export interface GroupPoolSummary {
  custodianId: string;
  totalCollectedMinor: number;
  totalSpentFromPoolMinor: number;
  totalRefundedMinor: number;
  remainingMinor: number;
  contributionCount: number;
  refundCount: number;
  poolExpenseCount: number;
  memberContributions: MemberPoolContributionSummary[];
}

export interface PoolRefundSuggestion {
  personId: string;
  amountMinor: number;
}

export interface DebtTransfer {
  fromPersonId: string;
  toPersonId: string;
  amountMinor: number;
}

export interface GroupCategorySummary {
  category: SplitExpenseCategory;
  totalMinor: number;
  percentage: number;
  expenseCount: number;
}

export interface GroupLedgerResult {
  groupId: string;
  totalSpentMinor: number;
  totalSettledMinor: number;
  outstandingMinor: number;
  expenseCount: number;
  settlementCount: number;
  memberSummaries: MemberBalanceSummary[];
  simplifiedDebts: DebtTransfer[];
  pairwiseDebts: DebtTransfer[];
  activeDebts: DebtTransfer[];
  categoryBreakdown: GroupCategorySummary[];
  poolSummary: GroupPoolSummary;
  isAllSettled: boolean;
}

export interface PersonGroupDebtDetail {
  groupId: string;
  groupName: string;
  groupEmoji: string;
  groupType: SplitGroupType;
  netWithMeMinor: number;
}

export interface PersonGlobalBalance {
  personId: string;
  netWithMeMinor: number;
  groupDetails: PersonGroupDebtDetail[];
}

export interface GlobalSplitwiseOverview {
  currentUserId: string;
  totalOwedToMeMinor: number;
  totalIOweMinor: number;
  netBalanceMinor: number;
  totalPoolCashHeldByMeMinor: number;
  unsettledPeopleCount: number;
  personBalances: PersonGlobalBalance[];
  groupLedgers: Map<string, GroupLedgerResult>;
}
