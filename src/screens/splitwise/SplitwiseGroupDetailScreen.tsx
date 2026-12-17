import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Switch,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { AppTheme, ThemeMode } from '../../theme/AppTheme';
import {
  SplitGroupModel,
  SplitPersonModel,
  SplitExpenseModel,
  SplitSettlementModel,
  SplitPoolTransactionModel,
  GroupLedgerResult,
  SplitCategoryRegistry,
  MemberBalanceSummary,
  DebtTransfer,
} from '../../types/splitwise';
import { SplitwiseCalculationEngine } from '../../services/SplitwiseCalculationEngine';
import { SwipeableRow } from '../../components/SwipeableRow';
import { SettlementDraft } from '../../components/splitwise/SettleMemberModal';
import { PoolModalMode } from '../../components/splitwise/PoolTransactionModal';

type GroupDetailSubTab = 'EXPENSES' | 'POOL' | 'BALANCES' | 'MEMBERS';

interface SplitwiseGroupDetailScreenProps {
  themeMode: ThemeMode;
  currencySymbol: string;
  group: SplitGroupModel;
  people: SplitPersonModel[];
  expenses: SplitExpenseModel[];
  settlements: SplitSettlementModel[];
  poolTransactions: SplitPoolTransactionModel[];
  ledger: GroupLedgerResult;
  isExportingPdf: boolean;
  isExportingExcel: boolean;
  onBack: () => void;
  onSwitchToBudget: () => void;
  onExportPdf: () => void;
  onExportExcel: () => void;
  onEditGroup: () => void;
  onToggleSimplifyDebts: (enabled: boolean) => Promise<void>;
  onToggleArchiveGroup: () => Promise<void>;
  onDeleteGroup: () => Promise<void>;
  onAddExpense: (payFromPool?: boolean) => void;
  onViewExpense: (expense: SplitExpenseModel) => void;
  onEditExpense: (expense: SplitExpenseModel) => void;
  onDeleteExpense: (expenseId: string) => Promise<void>;
  onOpenSettle: (draft: SettlementDraft) => void;
  onDeleteSettlement: (settlementId: string) => Promise<void>;
  onOpenPoolModal: (mode: PoolModalMode) => void;
  onDeletePoolTransaction: (transactionId: string) => Promise<void>;
  onChangePoolCustodian: (custodianId: string) => Promise<void>;
  onAddExistingMember: (personId: string) => Promise<void>;
  onCreateAndAddPerson: () => void;
  onRemoveMember: (personId: string) => Promise<void>;
}

interface SplitwiseGroupDetailScreenState {
  activeSubTab: GroupDetailSubTab;
  isSwiping: boolean;
  selectedCategory: string;
}

export class SplitwiseGroupDetailScreen extends React.Component<
  SplitwiseGroupDetailScreenProps,
  SplitwiseGroupDetailScreenState
> {
  constructor(props: SplitwiseGroupDetailScreenProps) {
    super(props);
    this.state = {
      activeSubTab: 'EXPENSES',
      isSwiping: false,
      selectedCategory: 'ALL',
    };
  }

  private getPerson(personId: string): SplitPersonModel | undefined {
    return this.props.people.find((p) => p.id === personId);
  }

  private getPersonLabel(personId: string): string {
    if (SplitwiseCalculationEngine.isPoolPayer(personId)) {
      return '🏦 Group Pool';
    }
    const p = this.getPerson(personId);
    if (!p) return 'Member';
    return p.isCurrentUser ? `${p.name} (You)` : p.name;
  }

  private handleUndoPoolTransaction = (tx: SplitPoolTransactionModel): void => {
    const { currencySymbol, onDeletePoolTransaction } = this.props;
    const amt = SplitwiseCalculationEngine.formatMinorAmount(tx.amountMinor, currencySymbol);
    const kindLabel = tx.type === 'CONTRIBUTION' ? 'pool contribution' : 'pool refund';
    Alert.alert(
      'Remove Pool Entry',
      `Remove ${kindLabel} of ${amt} for ${this.getPersonLabel(tx.personId)}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            try {
              await onDeletePoolTransaction(tx.id);
            } catch (err) {
              Alert.alert(
                'Cannot Remove Pool Entry',
                err instanceof Error ? err.message : 'Unable to remove pool transaction.'
              );
            }
          },
        },
      ]
    );
  };

  private handleSelectPoolCustodian = (): void => {
    const { group, ledger, onChangePoolCustodian } = this.props;
    const currentCustodian = ledger.poolSummary.custodianId;
    Alert.alert(
      'Pool Custodian (Cash Holder)',
      'Choose who holds the collected Group Pool money:',
      [
        ...group.memberIds.map((memberId) => ({
          text: `${this.getPersonLabel(memberId)}${memberId === currentCustodian ? ' ✓' : ''}`,
          onPress: () => {
            if (memberId !== currentCustodian) {
              onChangePoolCustodian(memberId);
            }
          },
        })),
        { text: 'Cancel', style: 'cancel' as const },
      ]
    );
  };

  private handleOpenGroupMenu = (): void => {
    const { group, onEditGroup, onToggleArchiveGroup, onDeleteGroup } = this.props;
    Alert.alert(`${group.emoji} ${group.name}`, 'Manage group settings:', [
      { text: 'Cancel', style: 'cancel' },
      { text: '✏️ Edit Group Details', onPress: onEditGroup },
      {
        text: group.isArchived ? '📤 Unarchive Group' : '📦 Archive Group',
        onPress: () => onToggleArchiveGroup(),
      },
      {
        text: '🗑️ Delete Group',
        style: 'destructive',
        onPress: () => {
          Alert.alert(
            'Delete Group Permanently?',
            `This will remove "${group.name}" and all its expenses and settlements.`,
            [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Delete', style: 'destructive', onPress: () => onDeleteGroup() },
            ]
          );
        },
      },
    ]);
  };

  private handleSettleMemberButton = (memberSummary: MemberBalanceSummary): void => {
    const { group, ledger, onOpenSettle } = this.props;
    if (memberSummary.netBalanceMinor === 0) return;

    // Find the primary active debt transfer involving this member for prefill
    const matchingDebt = ledger.activeDebts.find(
      (d) => d.fromPersonId === memberSummary.personId || d.toPersonId === memberSummary.personId
    );
    if (matchingDebt) {
      onOpenSettle({
        groupId: group.id,
        fromPersonId: matchingDebt.fromPersonId,
        toPersonId: matchingDebt.toPersonId,
        suggestedAmountMinor: matchingDebt.amountMinor,
      });
      return;
    }

    // Fallback: settle against 'me' or largest counterparty
    if (memberSummary.netBalanceMinor < 0) {
      const topCreditor = ledger.memberSummaries.find(
        (m) => m.personId !== memberSummary.personId && m.netBalanceMinor > 0
      );
      if (topCreditor) {
        onOpenSettle({
          groupId: group.id,
          fromPersonId: memberSummary.personId,
          toPersonId: topCreditor.personId,
          suggestedAmountMinor: Math.min(
            Math.abs(memberSummary.netBalanceMinor),
            topCreditor.netBalanceMinor
          ),
        });
      }
    } else {
      const topDebtor = ledger.memberSummaries.find(
        (m) => m.personId !== memberSummary.personId && m.netBalanceMinor < 0
      );
      if (topDebtor) {
        onOpenSettle({
          groupId: group.id,
          fromPersonId: topDebtor.personId,
          toPersonId: memberSummary.personId,
          suggestedAmountMinor: Math.min(
            memberSummary.netBalanceMinor,
            Math.abs(topDebtor.netBalanceMinor)
          ),
        });
      }
    }
  };

  private handleSettleDebtRow = (debt: DebtTransfer): void => {
    this.props.onOpenSettle({
      groupId: this.props.group.id,
      fromPersonId: debt.fromPersonId,
      toPersonId: debt.toPersonId,
      suggestedAmountMinor: debt.amountMinor,
    });
  };

  private handleUndoSettlement = (settlement: SplitSettlementModel): void => {
    const { currencySymbol, onDeleteSettlement } = this.props;
    const amt = SplitwiseCalculationEngine.formatMinorAmount(settlement.amountMinor, currencySymbol);
    Alert.alert(
      'Undo Settlement',
      `Remove settlement of ${amt} from ${this.getPersonLabel(settlement.fromPersonId)} to ${this.getPersonLabel(settlement.toPersonId)}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => onDeleteSettlement(settlement.id),
        },
      ]
    );
  };

  private handleRemoveMemberPress = (personId: string): void => {
    const label = this.getPersonLabel(personId);
    Alert.alert('Remove Member', `Remove ${label} from this group?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await this.props.onRemoveMember(personId);
          } catch (err) {
            Alert.alert(
              'Cannot Remove Member',
              err instanceof Error ? err.message : 'Unable to remove member.'
            );
          }
        },
      },
    ]);
  };

  private handlePickExistingMember = (): void => {
    const { group, people, onAddExistingMember, onCreateAndAddPerson } = this.props;
    const available = people.filter((p) => !group.memberIds.includes(p.id));
    if (available.length === 0) {
      onCreateAndAddPerson();
      return;
    }

    Alert.alert('Add Person to Group', 'Choose an existing friend or create a new person:', [
      { text: '+ Create New Person', onPress: onCreateAndAddPerson },
      ...available.slice(0, 8).map((p) => ({
        text: `${p.avatarEmoji} ${p.name}`,
        onPress: () => onAddExistingMember(p.id),
      })),
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  };

  public render(): React.ReactNode {
    const {
      themeMode,
      currencySymbol,
      group,
      expenses,
      settlements,
      poolTransactions,
      ledger,
      isExportingPdf,
      isExportingExcel,
      onBack,
      onSwitchToBudget,
      onExportPdf,
      onExportExcel,
      onToggleSimplifyDebts,
      onAddExpense,
      onViewExpense,
      onEditExpense,
      onDeleteExpense,
      onOpenPoolModal,
    } = this.props;
    const { activeSubTab, isSwiping, selectedCategory } = this.state;
    const palette = AppTheme.getPalette(themeMode);
    const poolSummary = ledger.poolSummary;
    const poolUsedPct =
      poolSummary.totalCollectedMinor > 0
        ? Math.min(
            100,
            Math.round(
              ((poolSummary.totalSpentFromPoolMinor + poolSummary.totalRefundedMinor) /
                poolSummary.totalCollectedMinor) *
                100
            )
          )
        : 0;

    const mySummary = ledger.memberSummaries.find((m) => m.personId === 'me');
    const myPaid = mySummary ? mySummary.totalPaidMinor : 0;
    const myShare = mySummary ? mySummary.totalShareMinor : 0;
    const myNet = mySummary ? mySummary.netBalanceMinor : 0;

    const filteredExpenses =
      selectedCategory === 'ALL'
        ? expenses
        : expenses.filter((e) => e.category === selectedCategory);

    return (
      <View style={[styles.container, { backgroundColor: palette.background }]}>
        {/* Tier 1: Clean Navigation & Export Bar */}
        <View style={styles.topBar}>
          <TouchableOpacity
            style={[
              styles.backPillBtn,
              { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
            ]}
            onPress={onBack}
            activeOpacity={0.8}
          >
            <Text style={[styles.backBtnText, { color: palette.textPrimary }]}>← Groups</Text>
          </TouchableOpacity>

          <View style={styles.topRightActions}>
            <TouchableOpacity
              style={[styles.pdfBtn, { backgroundColor: palette.islamicGreen }]}
              onPress={onExportPdf}
              disabled={isExportingPdf || isExportingExcel}
              activeOpacity={0.85}
            >
              {isExportingPdf ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.pdfBtnText}>📄 PDF</Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.excelBtn,
                { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
              ]}
              onPress={onExportExcel}
              disabled={isExportingPdf || isExportingExcel}
              activeOpacity={0.85}
            >
              {isExportingExcel ? (
                <ActivityIndicator size="small" color={palette.islamicGreen} />
              ) : (
                <Text style={[styles.excelBtnText, { color: palette.textPrimary }]}>
                  📊 Excel
                </Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.iconBtn,
                { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
              ]}
              onPress={this.handleOpenGroupMenu}
              activeOpacity={0.8}
            >
              <Text style={[styles.iconBtnText, { color: palette.textPrimary }]}>⚙️</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Tier 2: Dedicated Group Title Hero Block */}
        <View style={styles.groupHeroHeader}>
          <View
            style={[
              styles.groupEmojiBadge,
              { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
            ]}
          >
            <Text style={styles.groupEmoji}>{group.emoji}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.groupTitle, { color: palette.textPrimary }]} numberOfLines={1}>
              {group.name}
            </Text>
            <Text style={[styles.groupMeta, { color: palette.textSecondary }]}>
              {group.type === 'TRIP' ? '✈️ Trip' : '🛒 Daily Shared'} • {group.memberIds.length} members
              {group.startDate ? ` • ${group.startDate}` : ''}
            </Text>
          </View>
        </View>

        {/* Summary KPI Strip */}
        <View
          style={[
            styles.kpiStrip,
            { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
          ]}
        >
          <View style={styles.kpiItem}>
            <Text style={[styles.kpiLabel, { color: palette.textMuted }]}>TOTAL SPEND</Text>
            <Text style={[styles.kpiValue, { color: palette.textPrimary }]} numberOfLines={1}>
              {SplitwiseCalculationEngine.formatMinorAmount(ledger.totalSpentMinor, currencySymbol)}
            </Text>
          </View>
          <View style={[styles.kpiDivider, { backgroundColor: palette.borderLight }]} />
          <View style={styles.kpiItem}>
            <Text style={[styles.kpiLabel, { color: palette.textMuted }]}>YOUR SHARE</Text>
            <Text style={[styles.kpiValue, { color: palette.textPrimary }]} numberOfLines={1}>
              {SplitwiseCalculationEngine.formatMinorAmount(myShare, currencySymbol)}
            </Text>
          </View>
          <View style={[styles.kpiDivider, { backgroundColor: palette.borderLight }]} />
          <View style={styles.kpiItem}>
            <Text style={[styles.kpiLabel, { color: palette.textMuted }]}>YOUR STATUS</Text>
            <Text
              style={[
                styles.kpiValue,
                {
                  color:
                    myNet > 0 ? '#16A34A' : myNet < 0 ? '#DC2626' : palette.textSecondary,
                },
              ]}
              numberOfLines={1}
            >
              {myNet === 0
                ? 'Settled'
                : SplitwiseCalculationEngine.formatMinorAmount(myNet, currencySymbol, {
                    signed: true,
                  })}
            </Text>
          </View>
        </View>

        {/* Compact Active Pool Strip (when Pool has funds collected) */}
        {poolSummary.totalCollectedMinor > 0 && (
          <TouchableOpacity
            style={[
              styles.poolCompactStrip,
              {
                backgroundColor:
                  themeMode === 'dark' ? 'rgba(16, 185, 129, 0.14)' : '#ECFDF5',
                borderColor: themeMode === 'dark' ? 'rgba(16, 185, 129, 0.35)' : '#A7F3D0',
              },
            ]}
            onPress={() => this.setState({ activeSubTab: 'POOL' })}
            activeOpacity={0.85}
          >
            <View style={{ flex: 1 }}>
              <Text style={[styles.poolCompactTitle, { color: palette.islamicGreen }]}>
                🏦 Pool Available:{' '}
                {SplitwiseCalculationEngine.formatMinorAmount(
                  poolSummary.remainingMinor,
                  currencySymbol
                )}
              </Text>
              <Text style={[styles.poolCompactSub, { color: palette.textSecondary }]}>
                Collected{' '}
                {SplitwiseCalculationEngine.formatMinorAmount(
                  poolSummary.totalCollectedMinor,
                  currencySymbol
                )}{' '}
                • Spent{' '}
                {SplitwiseCalculationEngine.formatMinorAmount(
                  poolSummary.totalSpentFromPoolMinor,
                  currencySymbol
                )}{' '}
                • Held by {this.getPersonLabel(poolSummary.custodianId)}
              </Text>
            </View>
            <Text style={[styles.poolCompactAction, { color: palette.islamicGreen }]}>
              Manage →
            </Text>
          </TouchableOpacity>
        )}

        {/* Sub-Tabs */}
        <View style={[styles.subTabBar, { backgroundColor: palette.pillBackground }]}>
          {(
            [
              { key: 'EXPENSES', label: `Expenses (${expenses.length})` },
              {
                key: 'POOL',
                label:
                  poolSummary.remainingMinor > 0
                    ? `Pool`
                    : `Pool`,
              },
              { key: 'BALANCES', label: 'Balances' },
              { key: 'MEMBERS', label: `Members (${group.memberIds.length})` },
            ] as const
          ).map((tab) => {
            const active = activeSubTab === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                style={[
                  styles.subTabBtn,
                  active && {
                    backgroundColor: themeMode === 'dark' ? '#10B981' : palette.primaryNavy,
                  },
                ]}
                onPress={() => this.setState({ activeSubTab: tab.key })}
              >
                <Text
                  style={[
                    styles.subTabText,
                    { color: active ? '#FFFFFF' : palette.textSecondary },
                  ]}
                  numberOfLines={1}
                >
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Main Content Scroll */}
        <ScrollView
          showsVerticalScrollIndicator={false}
          scrollEnabled={!isSwiping}
          contentContainerStyle={styles.scrollContent}
        >
          {activeSubTab === 'EXPENSES' && (
            <View>
              {/* Category Filter Chips + Quick Add */}
              <View style={styles.expToolbar}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.catFilterRow}
                >
                  <TouchableOpacity
                    style={[
                      styles.catChip,
                      {
                        backgroundColor:
                          selectedCategory === 'ALL'
                            ? palette.islamicGreen
                            : palette.cardBackground,
                        borderColor: palette.borderLight,
                      },
                    ]}
                    onPress={() => this.setState({ selectedCategory: 'ALL' })}
                  >
                    <Text
                      style={[
                        styles.catChipText,
                        { color: selectedCategory === 'ALL' ? '#FFFFFF' : palette.textSecondary },
                      ]}
                    >
                      All
                    </Text>
                  </TouchableOpacity>

                  {ledger.categoryBreakdown.map((cb) => {
                    const meta = SplitCategoryRegistry.getMeta(cb.category);
                    const active = selectedCategory === cb.category;
                    return (
                      <TouchableOpacity
                        key={cb.category}
                        style={[
                          styles.catChip,
                          {
                            backgroundColor: active ? meta.colorHex : palette.cardBackground,
                            borderColor: palette.borderLight,
                          },
                        ]}
                        onPress={() => this.setState({ selectedCategory: cb.category })}
                      >
                        <Text
                          style={[
                            styles.catChipText,
                            { color: active ? '#FFFFFF' : palette.textSecondary },
                          ]}
                        >
                          {meta.emoji} {meta.label} ({cb.percentage}%)
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>

              {filteredExpenses.length === 0 ? (
                <View
                  style={[
                    styles.emptyCard,
                    { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
                  ]}
                >
                  <Text style={styles.emptyEmoji}>🧾</Text>
                  <Text style={[styles.emptyTitle, { color: palette.textPrimary }]}>
                    No expenses recorded yet
                  </Text>
                  <Text style={[styles.emptySub, { color: palette.textSecondary }]}>
                    Add your first shared grocery bill, hotel stay, meal, or taxi expense and choose who was involved.
                  </Text>
                  <TouchableOpacity
                    style={[styles.primaryBtn, { backgroundColor: palette.islamicGreen }]}
                    onPress={() => onAddExpense(false)}
                  >
                    <Text style={styles.primaryBtnText}>+ Add Split Expense</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View>
                  <Text style={[styles.swipeHint, { color: palette.textMuted }]}>
                    Tap to inspect • Swipe left to edit • Swipe right to delete
                  </Text>
                  {filteredExpenses.map((exp) => {
                    const catMeta = SplitCategoryRegistry.getMeta(exp.category);
                    const impact = SplitwiseCalculationEngine.computeExpenseImpactForUser(exp, 'me');
                    const hasPoolPayer = exp.payers.some((p) =>
                      SplitwiseCalculationEngine.isPoolPayer(p.personId)
                    );
                    const payerLabel =
                      exp.payers.length === 1
                        ? `${this.getPersonLabel(exp.payers[0].personId)} paid`
                        : hasPoolPayer
                        ? `🏦 Pool + ${exp.payers.length - 1} paid`
                        : `${exp.payers.length} people paid`;

                    return (
                      <SwipeableRow
                        key={exp.id}
                        onDelete={() => onDeleteExpense(exp.id)}
                        onEdit={() => onEditExpense(exp)}
                        onSwipeStart={() => this.setState({ isSwiping: true })}
                        onSwipeEnd={() => this.setState({ isSwiping: false })}
                        deleteConfirmTitle="Delete Split Expense"
                        deleteConfirmMessage={`Remove "${exp.title}" of ${SplitwiseCalculationEngine.formatMinorAmount(exp.totalAmountMinor, currencySymbol)}?`}
                        containerStyle={{ marginBottom: 10 }}
                      >
                        <TouchableOpacity
                          style={[
                            styles.expenseCard,
                            {
                              backgroundColor: palette.cardBackground,
                              borderColor: palette.borderLight,
                            },
                          ]}
                          onPress={() => onViewExpense(exp)}
                          activeOpacity={0.85}
                        >
                          <View
                            style={[
                              styles.expIconBox,
                              { backgroundColor: `${catMeta.colorHex}20` },
                            ]}
                          >
                            <Text style={styles.expEmoji}>{catMeta.emoji}</Text>
                          </View>

                          <View style={{ flex: 1 }}>
                            <Text
                              style={[styles.expTitle, { color: palette.textPrimary }]}
                              numberOfLines={1}
                            >
                              {exp.title}
                            </Text>
                            <Text style={[styles.expSub, { color: palette.textSecondary }]}>
                              {payerLabel} • {exp.participants.length} split ({exp.splitMode.toLowerCase()}) • {exp.date}
                            </Text>
                          </View>

                          <View style={{ alignItems: 'flex-end' }}>
                            <Text style={[styles.expTotal, { color: palette.textPrimary }]}>
                              {SplitwiseCalculationEngine.formatMinorAmount(
                                exp.totalAmountMinor,
                                currencySymbol
                              )}
                            </Text>
                            <Text
                              style={[
                                styles.expImpact,
                                {
                                  color: !impact.isInvolved
                                    ? palette.textMuted
                                    : impact.isFullyPoolPaid
                                    ? palette.vehicleBlue
                                    : impact.netMinor > 0
                                    ? '#16A34A'
                                    : impact.netMinor < 0
                                    ? '#DC2626'
                                    : palette.textMuted,
                                },
                              ]}
                            >
                              {!impact.isInvolved
                                ? 'Not involved'
                                : impact.isFullyPoolPaid
                                ? `Pool • Share ${SplitwiseCalculationEngine.formatMinorAmount(impact.owedMinor, currencySymbol)}`
                                : impact.poolPaidMinor > 0
                                ? `Pool+Split • Share ${SplitwiseCalculationEngine.formatMinorAmount(impact.owedMinor, currencySymbol)}`
                                : impact.netMinor > 0
                                ? `Lent ${SplitwiseCalculationEngine.formatMinorAmount(impact.netMinor, currencySymbol)}`
                                : impact.netMinor < 0
                                ? `Owe ${SplitwiseCalculationEngine.formatMinorAmount(Math.abs(impact.netMinor), currencySymbol)}`
                                : 'Even'}
                            </Text>
                          </View>
                        </TouchableOpacity>
                      </SwipeableRow>
                    );
                  })}
                </View>
              )}
            </View>
          )}

          {activeSubTab === 'POOL' && (
            <View>
              {/* Pool Hero Card */}
              <View
                style={[
                  styles.poolHeroCard,
                  { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
                ]}
              >
                <View style={styles.poolHeroTopRow}>
                  <View>
                    <Text style={[styles.kpiLabel, { color: palette.textMuted }]}>
                      AVAILABLE IN GROUP POOL
                    </Text>
                    <Text
                      style={[
                        styles.poolHeroBalance,
                        {
                          color:
                            poolSummary.remainingMinor > 0
                              ? palette.islamicGreen
                              : palette.textPrimary,
                        },
                      ]}
                    >
                      {SplitwiseCalculationEngine.formatMinorAmount(
                        poolSummary.remainingMinor,
                        currencySymbol,
                        { forceDecimals: true }
                      )}
                    </Text>
                  </View>

                  <TouchableOpacity
                    style={[
                      styles.custodianBadge,
                      { backgroundColor: palette.pillBackground, borderColor: palette.borderLight },
                    ]}
                    onPress={this.handleSelectPoolCustodian}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.custodianLabel, { color: palette.textMuted }]}>
                      HELD BY ✏️
                    </Text>
                    <Text
                      style={[styles.custodianName, { color: palette.textPrimary }]}
                      numberOfLines={1}
                    >
                      {this.getPersonLabel(poolSummary.custodianId)}
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Pool Utilization Bar */}
                {poolSummary.totalCollectedMinor > 0 && (
                  <View style={styles.poolProgressWrap}>
                    <View
                      style={[styles.poolProgressTrack, { backgroundColor: palette.pillBackground }]}
                    >
                      <View
                        style={[
                          styles.poolProgressFill,
                          {
                            width: `${poolUsedPct}%`,
                            backgroundColor: palette.islamicGreen,
                          },
                        ]}
                      />
                    </View>
                    <Text style={[styles.poolProgressText, { color: palette.textMuted }]}>
                      {poolUsedPct}% used/refunded
                    </Text>
                  </View>
                )}

                {/* 3 Mini Pool Stats */}
                <View style={[styles.poolStatsRow, { borderTopColor: palette.borderLight }]}>
                  <View style={styles.poolStatCell}>
                    <Text style={[styles.kpiLabel, { color: palette.textMuted }]}>COLLECTED</Text>
                    <Text style={[styles.poolStatValue, { color: palette.textPrimary }]}>
                      {SplitwiseCalculationEngine.formatMinorAmount(
                        poolSummary.totalCollectedMinor,
                        currencySymbol
                      )}
                    </Text>
                  </View>
                  <View style={styles.poolStatCell}>
                    <Text style={[styles.kpiLabel, { color: palette.textMuted }]}>SPENT</Text>
                    <Text style={[styles.poolStatValue, { color: palette.vehicleBlue }]}>
                      {SplitwiseCalculationEngine.formatMinorAmount(
                        poolSummary.totalSpentFromPoolMinor,
                        currencySymbol
                      )}
                    </Text>
                  </View>
                  <View style={styles.poolStatCell}>
                    <Text style={[styles.kpiLabel, { color: palette.textMuted }]}>REFUNDED</Text>
                    <Text style={[styles.poolStatValue, { color: '#D97706' }]}>
                      {SplitwiseCalculationEngine.formatMinorAmount(
                        poolSummary.totalRefundedMinor,
                        currencySymbol
                      )}
                    </Text>
                  </View>
                </View>

                {/* Quick Pool Action Buttons */}
                <View style={styles.poolActionRow}>
                  <TouchableOpacity
                    style={[styles.poolActionBtn, { backgroundColor: palette.islamicGreen }]}
                    onPress={() => onOpenPoolModal('COLLECT')}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.poolActionBtnText}>+ Collect Money</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.poolActionBtn,
                      {
                        backgroundColor:
                          poolSummary.remainingMinor > 0
                            ? themeMode === 'dark'
                              ? '#2563EB'
                              : palette.primaryNavy
                            : palette.pillBackground,
                      },
                    ]}
                    onPress={() => {
                      if (poolSummary.remainingMinor <= 0) {
                        Alert.alert(
                          'Pool is Empty',
                          'Collect money into the Group Pool first before spending from it.'
                        );
                        return;
                      }
                      onAddExpense(true);
                    }}
                    activeOpacity={0.85}
                  >
                    <Text
                      style={[
                        styles.poolActionBtnText,
                        poolSummary.remainingMinor <= 0 && { color: palette.textMuted },
                      ]}
                    >
                      💸 Spend from Pool
                    </Text>
                  </TouchableOpacity>
                </View>

                {poolSummary.remainingMinor > 0 && (
                  <View style={styles.poolSecondaryActionsRow}>
                    <TouchableOpacity
                      style={[
                        styles.poolSecondaryBtn,
                        { backgroundColor: palette.pillBackground, borderColor: palette.borderLight },
                      ]}
                      onPress={() => onOpenPoolModal('REFUND')}
                    >
                      <Text style={[styles.poolSecondaryBtnText, { color: palette.textPrimary }]}>
                        ↩️ Refund Member
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.poolSecondaryBtn,
                        {
                          backgroundColor:
                            themeMode === 'dark' ? 'rgba(16, 185, 129, 0.16)' : '#ECFDF5',
                          borderColor: '#10B981',
                        },
                      ]}
                      onPress={() => onOpenPoolModal('DISTRIBUTE')}
                    >
                      <Text style={[styles.poolSecondaryBtnText, { color: '#15803D' }]}>
                        ✨ Distribute Leftover Pool
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>

              {/* Member Pool Contributions Breakdown */}
              <Text style={[styles.sectionHeading, { color: palette.textPrimary }]}>
                Member Pool Contributions
              </Text>
              <View style={styles.listGap}>
                {poolSummary.memberContributions.map((mc) => {
                  const person = this.getPerson(mc.personId);
                  const isCustodian = mc.personId === poolSummary.custodianId;
                  return (
                    <View
                      key={mc.personId}
                      style={[
                        styles.memberBalanceCard,
                        {
                          backgroundColor: palette.cardBackground,
                          borderColor: palette.borderLight,
                        },
                      ]}
                    >
                      <View
                        style={[styles.memberAvatar, { backgroundColor: palette.pillBackground }]}
                      >
                        <Text style={styles.memberAvatarEmoji}>
                          {person?.avatarEmoji || '🙂'}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text style={[styles.memberName, { color: palette.textPrimary }]}>
                            {this.getPersonLabel(mc.personId)}
                          </Text>
                          {isCustodian && (
                            <View
                              style={[
                                styles.custodianMiniTag,
                                { backgroundColor: palette.pillBackground },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.custodianMiniTagText,
                                  { color: palette.islamicGreen },
                                ]}
                              >
                                Custodian
                              </Text>
                            </View>
                          )}
                        </View>
                        <Text style={[styles.memberStatsLine, { color: palette.textSecondary }]}>
                          Added{' '}
                          {SplitwiseCalculationEngine.formatMinorAmount(
                            mc.contributedMinor,
                            currencySymbol
                          )}
                          {mc.refundedMinor > 0
                            ? ` • Refunded ${SplitwiseCalculationEngine.formatMinorAmount(
                                mc.refundedMinor,
                                currencySymbol
                              )}`
                            : ''}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={[styles.poolNetAmt, { color: palette.textPrimary }]}>
                          {SplitwiseCalculationEngine.formatMinorAmount(
                            mc.netContributedMinor,
                            currencySymbol
                          )}
                        </Text>
                        <Text style={[styles.poolNetSub, { color: palette.textMuted }]}>
                          net in pool
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>

              {/* Pool Transactions History */}
              <Text style={[styles.sectionHeading, { color: palette.textPrimary }]}>
                Pool Transactions ({poolTransactions.length})
              </Text>
              {poolTransactions.length === 0 ? (
                <View
                  style={[
                    styles.emptyCard,
                    { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
                  ]}
                >
                  <Text style={styles.emptyEmoji}>🏦</Text>
                  <Text style={[styles.emptyTitle, { color: palette.textPrimary }]}>
                    No pool money collected yet
                  </Text>
                  <Text style={[styles.emptySub, { color: palette.textSecondary }]}>
                    Collect upfront funds from members into a shared trip or grocery pool, then pay shared bills directly from the pool.
                  </Text>
                </View>
              ) : (
                <View style={styles.listGap}>
                  {poolTransactions.map((tx) => {
                    const isContrib = tx.type === 'CONTRIBUTION';
                    return (
                      <View
                        key={tx.id}
                        style={[
                          styles.settlementHistoryCard,
                          {
                            backgroundColor: palette.cardBackground,
                            borderColor: palette.borderLight,
                          },
                        ]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text
                            style={[styles.settlementHistoryTitle, { color: palette.textPrimary }]}
                          >
                            {isContrib
                              ? `${this.getPersonLabel(tx.personId)} added to Pool`
                              : `Pool refunded to ${this.getPersonLabel(tx.personId)}`}
                          </Text>
                          <Text
                            style={[styles.settlementHistorySub, { color: palette.textSecondary }]}
                          >
                            {tx.date} • {tx.method}
                            {tx.notes ? ` • ${tx.notes}` : ''}
                          </Text>
                        </View>
                        <View style={{ alignItems: 'flex-end', gap: 4 }}>
                          <Text
                            style={[
                              styles.settlementHistoryAmount,
                              { color: isContrib ? '#16A34A' : '#D97706' },
                            ]}
                          >
                            {isContrib ? '+' : '-'}
                            {SplitwiseCalculationEngine.formatMinorAmount(
                              tx.amountMinor,
                              currencySymbol
                            )}
                          </Text>
                          <TouchableOpacity onPress={() => this.handleUndoPoolTransaction(tx)}>
                            <Text style={styles.undoText}>Undo</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          )}

          {activeSubTab === 'BALANCES' && (
            <View>
              {/* Simplify Debts Switch */}
              <View
                style={[
                  styles.simplifyCard,
                  { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
                ]}
              >
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={[styles.simplifyTitle, { color: palette.textPrimary }]}>
                    Simplify Group Debts
                  </Text>
                  <Text style={[styles.simplifySub, { color: palette.textSecondary }]}>
                    {group.simplifyDebts
                      ? 'Showing minimum transfers required to settle everyone.'
                      : 'Showing direct pairwise balances between members.'}
                  </Text>
                </View>
                <Switch
                  value={group.simplifyDebts}
                  onValueChange={(val) => onToggleSimplifyDebts(val)}
                  trackColor={{ false: palette.borderLight, true: palette.islamicGreen }}
                  thumbColor="#FFFFFF"
                />
              </View>

              {/* Who Owes Whom Settlement Plan */}
              <Text style={[styles.sectionHeading, { color: palette.textPrimary }]}>
                Who Owes Whom
              </Text>

              {ledger.activeDebts.length === 0 ? (
                <View
                  style={[
                    styles.settledBanner,
                    {
                      backgroundColor:
                        themeMode === 'dark' ? 'rgba(16, 185, 129, 0.16)' : '#ECFDF5',
                      borderColor: '#10B981',
                    },
                  ]}
                >
                  <Text style={styles.settledBannerText}>
                    ✅ All members in this group are completely settled up!
                  </Text>
                </View>
              ) : (
                <View style={styles.listGap}>
                  {ledger.activeDebts.map((debt, idx) => (
                    <View
                      key={`${debt.fromPersonId}-${debt.toPersonId}-${idx}`}
                      style={[
                        styles.debtCard,
                        {
                          backgroundColor: palette.cardBackground,
                          borderColor: palette.borderLight,
                        },
                      ]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.debtFlowText, { color: palette.textPrimary }]}>
                          {this.getPersonLabel(debt.fromPersonId)}{' '}
                          <Text style={{ color: palette.textMuted }}>owes</Text>{' '}
                          {this.getPersonLabel(debt.toPersonId)}
                        </Text>
                        <Text style={styles.debtAmount}>
                          {SplitwiseCalculationEngine.formatMinorAmount(
                            debt.amountMinor,
                            currencySymbol,
                            { forceDecimals: true }
                          )}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={[styles.settleActionBtn, { backgroundColor: '#16A34A' }]}
                        onPress={() => this.handleSettleDebtRow(debt)}
                        activeOpacity={0.85}
                      >
                        <Text style={styles.settleActionText}>Settle</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              )}

              {/* Per-Member Complete Balance Breakdown + Settle Button per Member */}
              <Text style={[styles.sectionHeading, { color: palette.textPrimary }]}>
                Member Balances
              </Text>
              <View style={styles.listGap}>
                {ledger.memberSummaries.map((ms) => {
                  const person = this.getPerson(ms.personId);
                  const isOwed = ms.netBalanceMinor > 0;
                  const owes = ms.netBalanceMinor < 0;

                  return (
                    <View
                      key={ms.personId}
                      style={[
                        styles.memberBalanceCard,
                        {
                          backgroundColor: palette.cardBackground,
                          borderColor: palette.borderLight,
                        },
                      ]}
                    >
                      <View style={[styles.memberAvatar, { backgroundColor: palette.pillBackground }]}>
                        <Text style={styles.memberAvatarEmoji}>{person?.avatarEmoji || '🙂'}</Text>
                      </View>

                      <View style={{ flex: 1 }}>
                        <Text style={[styles.memberName, { color: palette.textPrimary }]}>
                          {this.getPersonLabel(ms.personId)}
                        </Text>
                        <Text style={[styles.memberStatsLine, { color: palette.textSecondary }]}>
                          {ms.totalPoolContributedMinor > 0
                            ? `Pool ${SplitwiseCalculationEngine.formatMinorAmount(ms.totalPoolContributedMinor, currencySymbol)} • `
                            : ''}
                          Paid {SplitwiseCalculationEngine.formatMinorAmount(ms.totalPaidMinor, currencySymbol)} • Share{' '}
                          {SplitwiseCalculationEngine.formatMinorAmount(ms.totalShareMinor, currencySymbol)}
                        </Text>
                        {ms.poolCashHeldMinor > 0 && (
                          <Text style={[styles.poolHeldNote, { color: palette.vehicleBlue }]}>
                            🏦 Holding{' '}
                            {SplitwiseCalculationEngine.formatMinorAmount(
                              ms.poolCashHeldMinor,
                              currencySymbol
                            )}{' '}
                            unspent pool cash
                          </Text>
                        )}
                        <Text
                          style={[
                            styles.memberNetLabel,
                            {
                              color: isOwed
                                ? '#16A34A'
                                : owes
                                ? '#DC2626'
                                : palette.textMuted,
                            },
                          ]}
                        >
                          {isOwed
                            ? `Gets back ${SplitwiseCalculationEngine.formatMinorAmount(ms.netBalanceMinor, currencySymbol)}`
                            : owes
                            ? `Owes ${SplitwiseCalculationEngine.formatMinorAmount(Math.abs(ms.netBalanceMinor), currencySymbol)}`
                            : 'Settled up'}
                        </Text>
                      </View>

                      {ms.netBalanceMinor !== 0 ? (
                        <TouchableOpacity
                          style={[
                            styles.memberSettleBtn,
                            {
                              backgroundColor: isOwed
                                ? themeMode === 'dark'
                                  ? 'rgba(16, 185, 129, 0.2)'
                                  : '#DCFCE7'
                                : themeMode === 'dark'
                                ? 'rgba(255, 87, 87, 0.2)'
                                : '#FEE2E2',
                            },
                          ]}
                          onPress={() => this.handleSettleMemberButton(ms)}
                        >
                          <Text
                            style={[
                              styles.memberSettleBtnText,
                              { color: isOwed ? '#15803D' : '#DC2626' },
                            ]}
                          >
                            Settle
                          </Text>
                        </TouchableOpacity>
                      ) : (
                        <View style={[styles.settledTag, { backgroundColor: palette.pillBackground }]}>
                          <Text style={[styles.settledTagText, { color: palette.textMuted }]}>
                            ✓ Even
                          </Text>
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>

              {/* Settlement History */}
              <Text style={[styles.sectionHeading, { color: palette.textPrimary }]}>
                Settlement History ({settlements.length})
              </Text>
              {settlements.length === 0 ? (
                <Text style={[styles.mutedHint, { color: palette.textMuted }]}>
                  No settlements recorded in this group yet.
                </Text>
              ) : (
                <View style={styles.listGap}>
                  {settlements.map((s) => (
                    <View
                      key={s.id}
                      style={[
                        styles.settlementHistoryCard,
                        {
                          backgroundColor: palette.cardBackground,
                          borderColor: palette.borderLight,
                        },
                      ]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.settlementHistoryTitle, { color: palette.textPrimary }]}>
                          {this.getPersonLabel(s.fromPersonId)} paid{' '}
                          {this.getPersonLabel(s.toPersonId)}
                        </Text>
                        <Text style={[styles.settlementHistorySub, { color: palette.textSecondary }]}>
                          {s.settledAt.split('T')[0]} • {s.method}
                          {s.notes ? ` • ${s.notes}` : ''}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 4 }}>
                        <Text style={styles.settlementHistoryAmount}>
                          {SplitwiseCalculationEngine.formatMinorAmount(
                            s.amountMinor,
                            currencySymbol
                          )}
                        </Text>
                        <TouchableOpacity onPress={() => this.handleUndoSettlement(s)}>
                          <Text style={styles.undoText}>Undo</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>
          )}

          {activeSubTab === 'MEMBERS' && (
            <View>
              <View style={styles.membersHeaderRow}>
                <Text style={[styles.sectionHeading, { color: palette.textPrimary, marginTop: 0 }]}>
                  Group Members
                </Text>
                <TouchableOpacity
                  style={[styles.addMemberBtn, { backgroundColor: palette.islamicGreen }]}
                  onPress={this.handlePickExistingMember}
                >
                  <Text style={styles.addMemberBtnText}>+ Add Person</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.listGap}>
                {group.memberIds.map((memberId) => {
                  const person = this.getPerson(memberId);
                  const summary = ledger.memberSummaries.find((m) => m.personId === memberId);
                  const net = summary ? summary.netBalanceMinor : 0;

                  return (
                    <View
                      key={memberId}
                      style={[
                        styles.memberCard,
                        {
                          backgroundColor: palette.cardBackground,
                          borderColor: palette.borderLight,
                        },
                      ]}
                    >
                      <View style={[styles.memberAvatar, { backgroundColor: palette.pillBackground }]}>
                        <Text style={styles.memberAvatarEmoji}>{person?.avatarEmoji || '🙂'}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.memberName, { color: palette.textPrimary }]}>
                          {this.getPersonLabel(memberId)}
                        </Text>
                        {Boolean(person?.phoneOrUpi) && (
                          <Text style={[styles.memberStatsLine, { color: palette.textSecondary }]}>
                            {person?.phoneOrUpi}
                          </Text>
                        )}
                      </View>

                      {!person?.isCurrentUser && net === 0 && (
                        <TouchableOpacity
                          style={[styles.removeChip, { backgroundColor: palette.pillBackground }]}
                          onPress={() => this.handleRemoveMemberPress(memberId)}
                        >
                          <Text style={[styles.removeChipText, { color: '#DC2626' }]}>Remove</Text>
                        </TouchableOpacity>
                      )}
                      {person?.isCurrentUser && (
                        <View style={[styles.settledTag, { backgroundColor: palette.pillBackground }]}>
                          <Text style={[styles.settledTagText, { color: palette.textSecondary }]}>
                            Owner
                          </Text>
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>

              <View
                style={[
                  styles.budgetFooterBox,
                  { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
                ]}
              >
                <Text style={[styles.budgetFooterText, { color: palette.textSecondary }]}>
                  Paid so far by you: {SplitwiseCalculationEngine.formatMinorAmount(myPaid, currencySymbol)}
                </Text>
                <TouchableOpacity onPress={onSwitchToBudget}>
                  <Text style={[styles.budgetFooterLink, { color: palette.vehicleBlue }]}>
                    Switch to Budget App →
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </ScrollView>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 22,
    paddingTop: 14,
    paddingBottom: 14,
  },
  backPillBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 18,
    borderWidth: 1,
    ...AppTheme.Elevation.softShadow,
  },
  backBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  groupHeroHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 22,
    marginBottom: 16,
    gap: 12,
  },
  groupEmojiBadge: {
    width: 48,
    height: 48,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    ...AppTheme.Elevation.softShadow,
  },
  groupEmoji: {
    fontSize: 24,
  },
  groupTitle: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  groupMeta: {
    fontSize: 12,
    marginTop: 3,
  },
  topRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pdfBtn: {
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 14,
  },
  pdfBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  excelBtn: {
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1,
  },
  excelBtnText: {
    fontSize: 12,
    fontWeight: '800',
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    ...AppTheme.Elevation.softShadow,
  },
  iconBtnText: {
    fontSize: 15,
  },
  kpiStrip: {
    flexDirection: 'row',
    marginHorizontal: 22,
    borderRadius: 18,
    borderWidth: 1,
    paddingVertical: 15,
    paddingHorizontal: 10,
    marginBottom: 16,
    ...AppTheme.Elevation.softShadow,
  },
  kpiItem: {
    flex: 1,
    alignItems: 'center',
  },
  kpiDivider: {
    width: 1,
    height: '80%',
    alignSelf: 'center',
  },
  kpiLabel: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  kpiValue: {
    fontSize: 15,
    fontWeight: '800',
    marginTop: 4,
  },
  subTabBar: {
    flexDirection: 'row',
    marginHorizontal: 22,
    borderRadius: 14,
    padding: 4,
    gap: 4,
    marginBottom: 14,
  },
  subTabBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 11,
    alignItems: 'center',
  },
  subTabText: {
    fontSize: 12,
    fontWeight: '700',
  },
  scrollContent: {
    paddingHorizontal: 22,
    paddingBottom: 120,
    paddingTop: 4,
  },
  expToolbar: {
    marginBottom: 10,
  },
  catFilterRow: {
    gap: 8,
  },
  catChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
  },
  catChipText: {
    fontSize: 11,
    fontWeight: '700',
  },
  swipeHint: {
    fontSize: 11,
    marginBottom: 8,
    textAlign: 'center',
  },
  expenseCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: 1,
    padding: 13,
    gap: 11,
    ...AppTheme.Elevation.softShadow,
  },
  expIconBox: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  expEmoji: {
    fontSize: 20,
  },
  expTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  expSub: {
    fontSize: 11,
    marginTop: 2,
  },
  expTotal: {
    fontSize: 14,
    fontWeight: '800',
  },
  expImpact: {
    fontSize: 11,
    fontWeight: '700',
    marginTop: 2,
  },
  emptyCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 26,
    alignItems: 'center',
    marginTop: 8,
  },
  emptyEmoji: {
    fontSize: 32,
    marginBottom: 8,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  emptySub: {
    fontSize: 12,
    textAlign: 'center',
    marginTop: 5,
    lineHeight: 18,
  },
  primaryBtn: {
    marginTop: 14,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 14,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  simplifyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    marginBottom: 14,
  },
  simplifyTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  simplifySub: {
    fontSize: 11,
    marginTop: 2,
  },
  sectionHeading: {
    fontSize: 15,
    fontWeight: '800',
    marginTop: 12,
    marginBottom: 10,
  },
  settledBanner: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 10,
  },
  settledBannerText: {
    color: '#15803D',
    fontSize: 13,
    fontWeight: '700',
  },
  listGap: {
    gap: 10,
    marginBottom: 8,
  },
  debtCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 12,
    ...AppTheme.Elevation.softShadow,
  },
  debtFlowText: {
    fontSize: 14,
    fontWeight: '700',
  },
  debtAmount: {
    fontSize: 16,
    fontWeight: '800',
    color: '#DC2626',
    marginTop: 3,
  },
  settleActionBtn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 12,
  },
  settleActionText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  memberBalanceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    padding: 13,
    gap: 11,
  },
  memberAvatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  memberAvatarEmoji: {
    fontSize: 20,
  },
  memberName: {
    fontSize: 14,
    fontWeight: '700',
  },
  memberStatsLine: {
    fontSize: 11,
    marginTop: 2,
  },
  memberNetLabel: {
    fontSize: 12,
    fontWeight: '800',
    marginTop: 3,
  },
  memberSettleBtn: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 11,
  },
  memberSettleBtnText: {
    fontSize: 12,
    fontWeight: '800',
  },
  settledTag: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  settledTagText: {
    fontSize: 11,
    fontWeight: '700',
  },
  mutedHint: {
    fontSize: 12,
    marginBottom: 10,
  },
  settlementHistoryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 15,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  settlementHistoryTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  settlementHistorySub: {
    fontSize: 11,
    marginTop: 2,
  },
  settlementHistoryAmount: {
    fontSize: 14,
    fontWeight: '800',
    color: '#16A34A',
  },
  undoText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#DC2626',
  },
  membersHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  addMemberBtn: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 12,
  },
  addMemberBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  memberCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    padding: 13,
    gap: 11,
  },
  removeChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 10,
  },
  removeChipText: {
    fontSize: 11,
    fontWeight: '700',
  },
  budgetFooterBox: {
    marginTop: 18,
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  budgetFooterText: {
    fontSize: 12,
    fontWeight: '600',
  },
  budgetFooterLink: {
    fontSize: 12,
    fontWeight: '800',
  },
  poolCompactStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 22,
    marginBottom: 12,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 10,
  },
  poolCompactTitle: {
    fontSize: 13,
    fontWeight: '800',
  },
  poolCompactSub: {
    fontSize: 11,
    marginTop: 2,
  },
  poolCompactAction: {
    fontSize: 12,
    fontWeight: '800',
  },
  poolHeroCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
    marginBottom: 8,
    ...AppTheme.Elevation.softShadow,
  },
  poolHeroTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  poolHeroBalance: {
    fontSize: 28,
    fontWeight: '800',
    marginTop: 4,
    letterSpacing: -0.4,
  },
  custodianBadge: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    maxWidth: 145,
  },
  custodianLabel: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  custodianName: {
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },
  poolProgressWrap: {
    marginTop: 12,
  },
  poolProgressTrack: {
    height: 7,
    borderRadius: 4,
    overflow: 'hidden',
  },
  poolProgressFill: {
    height: '100%',
    borderRadius: 4,
  },
  poolProgressText: {
    fontSize: 10,
    fontWeight: '600',
    marginTop: 4,
    textAlign: 'right',
  },
  poolStatsRow: {
    flexDirection: 'row',
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  poolStatCell: {
    flex: 1,
    alignItems: 'center',
  },
  poolStatValue: {
    fontSize: 14,
    fontWeight: '800',
    marginTop: 3,
  },
  poolActionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  poolActionBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 13,
    alignItems: 'center',
  },
  poolActionBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  poolSecondaryActionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  poolSecondaryBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
  },
  poolSecondaryBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  custodianMiniTag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 7,
  },
  custodianMiniTagText: {
    fontSize: 10,
    fontWeight: '700',
  },
  poolNetAmt: {
    fontSize: 14,
    fontWeight: '800',
  },
  poolNetSub: {
    fontSize: 10,
    marginTop: 2,
  },
  poolHeldNote: {
    fontSize: 11,
    fontWeight: '700',
    marginTop: 2,
  },
});
