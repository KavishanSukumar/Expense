import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
} from 'react-native';
import { AppTheme, ThemeMode } from '../../theme/AppTheme';
import {
  SplitGroupModel,
  SplitPersonModel,
  SplitExpenseModel,
  SplitSettlementModel,
  SplitPoolTransactionModel,
  SplitCategoryRegistry,
} from '../../types/splitwise';
import { SplitwiseCalculationEngine } from '../../services/SplitwiseCalculationEngine';

type ActivityFilter = 'ALL' | 'EXPENSES' | 'POOL' | 'SETTLEMENTS';

interface ActivityItem {
  id: string;
  kind: 'EXPENSE' | 'POOL' | 'SETTLEMENT';
  timestamp: string;
  groupId: string;
  expense?: SplitExpenseModel;
  poolTx?: SplitPoolTransactionModel;
  settlement?: SplitSettlementModel;
}

interface SplitwiseActivityScreenProps {
  themeMode: ThemeMode;
  currencySymbol: string;
  groups: SplitGroupModel[];
  people: SplitPersonModel[];
  expenses: SplitExpenseModel[];
  settlements: SplitSettlementModel[];
  poolTransactions: SplitPoolTransactionModel[];
  refreshing: boolean;
  onRefresh: () => void;
  onSwitchToBudget: () => void;
  onViewExpense: (expense: SplitExpenseModel) => void;
  onOpenGroupDetail: (groupId: string) => void;
}

interface SplitwiseActivityScreenState {
  filter: ActivityFilter;
}

export class SplitwiseActivityScreen extends React.Component<
  SplitwiseActivityScreenProps,
  SplitwiseActivityScreenState
> {
  constructor(props: SplitwiseActivityScreenProps) {
    super(props);
    this.state = {
      filter: 'ALL',
    };
  }

  private getPersonName(personId: string): string {
    if (SplitwiseCalculationEngine.isPoolPayer(personId)) {
      return 'Group Pool';
    }
    const found = this.props.people.find((p) => p.id === personId);
    if (!found) return 'Member';
    return found.isCurrentUser ? 'You' : found.name;
  }

  private getGroup(groupId: string): SplitGroupModel | undefined {
    return this.props.groups.find((g) => g.id === groupId);
  }

  public render(): React.ReactNode {
    const {
      themeMode,
      currencySymbol,
      expenses,
      settlements,
      poolTransactions,
      refreshing,
      onRefresh,
      onSwitchToBudget,
      onViewExpense,
      onOpenGroupDetail,
    } = this.props;
    const { filter } = this.state;
    const palette = AppTheme.getPalette(themeMode);

    const items: ActivityItem[] = [];
    if (filter === 'ALL' || filter === 'EXPENSES') {
      expenses.forEach((exp) =>
        items.push({
          id: `act-exp-${exp.id}`,
          kind: 'EXPENSE',
          timestamp: exp.createdAt || `${exp.date}T12:00:00.000Z`,
          groupId: exp.groupId,
          expense: exp,
        })
      );
    }
    if (filter === 'ALL' || filter === 'POOL') {
      poolTransactions.forEach((tx) =>
        items.push({
          id: `act-pool-${tx.id}`,
          kind: 'POOL',
          timestamp: tx.createdAt || `${tx.date}T12:00:00.000Z`,
          groupId: tx.groupId,
          poolTx: tx,
        })
      );
    }
    if (filter === 'ALL' || filter === 'SETTLEMENTS') {
      settlements.forEach((s) =>
        items.push({
          id: `act-set-${s.id}`,
          kind: 'SETTLEMENT',
          timestamp: s.settledAt,
          groupId: s.groupId,
          settlement: s,
        })
      );
    }

    items.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    return (
      <View style={[styles.container, { backgroundColor: palette.background }]}>
        {/* Tier 1: Mode Utility Bar */}
        <View style={styles.topUtilityBar}>
          <View
            style={[
              styles.modeBadgePill,
              {
                backgroundColor:
                  themeMode === 'dark' ? 'rgba(16, 185, 129, 0.16)' : '#ECFDF5',
                borderColor:
                  themeMode === 'dark' ? 'rgba(16, 185, 129, 0.35)' : '#A7F3D0',
              },
            ]}
          >
            <Text style={[styles.modeBadgeText, { color: palette.islamicGreen }]}>
              🧾 Splitwise
            </Text>
          </View>
          <TouchableOpacity
            style={[
              styles.budgetPill,
              {
                backgroundColor: themeMode === 'dark' ? '#1E293B' : palette.primaryNavy,
                borderColor: palette.borderLight,
              },
            ]}
            onPress={onSwitchToBudget}
          >
            <Text style={styles.budgetPillText}>← Budget</Text>
          </TouchableOpacity>
        </View>

        {/* Tier 2: Title */}
        <View style={styles.headerRow}>
          <Text style={[styles.headerTitle, { color: palette.textPrimary }]}>Activity Ledger</Text>
          <Text style={[styles.headerSubtitle, { color: palette.textSecondary }]}>
            All shared expenses & recorded settlements
          </Text>
        </View>

        {/* Filter Bar */}
        <View style={styles.filterRow}>
          {(
            [
              { key: 'ALL', label: 'All' },
              { key: 'EXPENSES', label: 'Expenses' },
              { key: 'POOL', label: '🏦 Pool' },
              { key: 'SETTLEMENTS', label: 'Settlements' },
            ] as const
          ).map((f) => {
            const active = filter === f.key;
            return (
              <TouchableOpacity
                key={f.key}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: active
                      ? themeMode === 'dark'
                        ? '#10B981'
                        : palette.primaryNavy
                      : palette.cardBackground,
                    borderColor: active ? 'transparent' : palette.borderLight,
                  },
                ]}
                onPress={() => this.setState({ filter: f.key })}
              >
                <Text
                  style={[
                    styles.filterText,
                    { color: active ? '#FFFFFF' : palette.textSecondary },
                  ]}
                >
                  {f.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={palette.islamicGreen}
            />
          }
        >
          {items.length === 0 ? (
            <View
              style={[
                styles.emptyCard,
                { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
              ]}
            >
              <Text style={styles.emptyEmoji}>📜</Text>
              <Text style={[styles.emptyTitle, { color: palette.textPrimary }]}>
                No Splitwise activity yet
              </Text>
              <Text style={[styles.emptySub, { color: palette.textSecondary }]}>
                Every shared expense and member settlement across your Trips and Daily groups will appear here.
              </Text>
            </View>
          ) : (
            <View style={styles.listGap}>
              {items.map((item) => {
                const group = this.getGroup(item.groupId);
                if (item.kind === 'EXPENSE' && item.expense) {
                  const exp = item.expense;
                  const meta = SplitCategoryRegistry.getMeta(exp.category);
                  const payerStr =
                    exp.payers.length === 1
                      ? this.getPersonName(exp.payers[0].personId)
                      : `${exp.payers.length} people`;

                  return (
                    <TouchableOpacity
                      key={item.id}
                      style={[
                        styles.activityCard,
                        { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
                      ]}
                      onPress={() => onViewExpense(exp)}
                      activeOpacity={0.85}
                    >
                      <View style={[styles.iconBox, { backgroundColor: `${meta.colorHex}20` }]}>
                        <Text style={styles.iconEmoji}>{meta.emoji}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.cardTitle, { color: palette.textPrimary }]} numberOfLines={1}>
                          {exp.title}
                        </Text>
                        <Text style={[styles.cardSub, { color: palette.textSecondary }]}>
                          {payerStr} paid • {group ? `${group.emoji} ${group.name}` : 'Group'}
                        </Text>
                        <Text style={[styles.cardDate, { color: palette.textMuted }]}>
                          {exp.date} • Split among {exp.participants.length}
                        </Text>
                      </View>
                      <Text style={[styles.amountText, { color: palette.textPrimary }]}>
                        {SplitwiseCalculationEngine.formatMinorAmount(
                          exp.totalAmountMinor,
                          currencySymbol
                        )}
                      </Text>
                    </TouchableOpacity>
                  );
                }

                if (item.kind === 'POOL' && item.poolTx) {
                  const tx = item.poolTx;
                  const isContrib = tx.type === 'CONTRIBUTION';
                  return (
                    <TouchableOpacity
                      key={item.id}
                      style={[
                        styles.activityCard,
                        { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
                      ]}
                      onPress={() => onOpenGroupDetail(tx.groupId)}
                      activeOpacity={0.85}
                    >
                      <View
                        style={[
                          styles.iconBox,
                          {
                            backgroundColor: isContrib
                              ? themeMode === 'dark'
                                ? 'rgba(16, 185, 129, 0.2)'
                                : '#DCFCE7'
                              : themeMode === 'dark'
                              ? 'rgba(245, 158, 11, 0.2)'
                              : '#FEF3C7',
                          },
                        ]}
                      >
                        <Text style={styles.iconEmoji}>{isContrib ? '🏦' : '↩️'}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
                          {isContrib
                            ? `${this.getPersonName(tx.personId)} contributed to Pool`
                            : `Pool refunded to ${this.getPersonName(tx.personId)}`}
                        </Text>
                        <Text style={[styles.cardSub, { color: palette.textSecondary }]}>
                          {isContrib ? 'Pool Collection' : 'Pool Refund'} via {tx.method} •{' '}
                          {group ? `${group.emoji} ${group.name}` : 'Group'}
                        </Text>
                        <Text style={[styles.cardDate, { color: palette.textMuted }]}>
                          {tx.date}
                          {tx.notes ? ` • ${tx.notes}` : ''}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.amountText,
                          { color: isContrib ? '#16A34A' : '#D97706' },
                        ]}
                      >
                        {isContrib ? '+' : '-'}
                        {SplitwiseCalculationEngine.formatMinorAmount(
                          tx.amountMinor,
                          currencySymbol
                        )}
                      </Text>
                    </TouchableOpacity>
                  );
                }

                if (item.kind === 'SETTLEMENT' && item.settlement) {
                  const s = item.settlement;
                  return (
                    <TouchableOpacity
                      key={item.id}
                      style={[
                        styles.activityCard,
                        { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
                      ]}
                      onPress={() => onOpenGroupDetail(s.groupId)}
                      activeOpacity={0.85}
                    >
                      <View
                        style={[
                          styles.iconBox,
                          {
                            backgroundColor:
                              themeMode === 'dark' ? 'rgba(16, 185, 129, 0.2)' : '#DCFCE7',
                          },
                        ]}
                      >
                        <Text style={styles.iconEmoji}>✅</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.cardTitle, { color: palette.textPrimary }]}>
                          {this.getPersonName(s.fromPersonId)} paid {this.getPersonName(s.toPersonId)}
                        </Text>
                        <Text style={[styles.cardSub, { color: palette.textSecondary }]}>
                          Settlement via {s.method} • {group ? `${group.emoji} ${group.name}` : 'Group'}
                        </Text>
                        <Text style={[styles.cardDate, { color: palette.textMuted }]}>
                          {s.settledAt.split('T')[0]}
                        </Text>
                      </View>
                      <Text style={[styles.amountText, { color: '#16A34A' }]}>
                        {SplitwiseCalculationEngine.formatMinorAmount(
                          s.amountMinor,
                          currencySymbol
                        )}
                      </Text>
                    </TouchableOpacity>
                  );
                }

                return null;
              })}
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
  topUtilityBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 22,
    paddingTop: 14,
    marginBottom: 14,
  },
  modeBadgePill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
  },
  modeBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  headerRow: {
    paddingHorizontal: 22,
    marginBottom: 16,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  headerSubtitle: {
    fontSize: 13,
    marginTop: 3,
  },
  budgetPill: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 20,
    borderWidth: 1,
    ...AppTheme.Elevation.softShadow,
  },
  budgetPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  filterRow: {
    flexDirection: 'row',
    paddingHorizontal: 22,
    gap: 8,
    marginBottom: 14,
  },
  filterChip: {
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderRadius: 14,
    borderWidth: 1,
  },
  filterText: {
    fontSize: 12,
    fontWeight: '700',
  },
  scrollContent: {
    paddingHorizontal: 22,
    paddingTop: 4,
    paddingBottom: 120,
  },
  emptyCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 28,
    alignItems: 'center',
    marginTop: 12,
  },
  emptyEmoji: {
    fontSize: 34,
    marginBottom: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  emptySub: {
    fontSize: 12,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
  listGap: {
    gap: 10,
  },
  activityCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: 1,
    padding: 13,
    gap: 11,
    ...AppTheme.Elevation.softShadow,
  },
  iconBox: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconEmoji: {
    fontSize: 19,
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  cardSub: {
    fontSize: 11,
    marginTop: 2,
  },
  cardDate: {
    fontSize: 10,
    marginTop: 2,
  },
  amountText: {
    fontSize: 14,
    fontWeight: '800',
  },
});
