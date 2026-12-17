import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  Alert,
} from 'react-native';
import { AppTheme, ThemeMode } from '../../theme/AppTheme';
import { SplitGroupModel, GroupLedgerResult } from '../../types/splitwise';
import { SplitwiseCalculationEngine } from '../../services/SplitwiseCalculationEngine';

type GroupFilterKey = 'ALL' | 'TRIP' | 'DAILY' | 'ARCHIVED';

interface SplitwiseGroupsScreenProps {
  themeMode: ThemeMode;
  currencySymbol: string;
  groups: SplitGroupModel[];
  groupLedgers: Map<string, GroupLedgerResult>;
  refreshing: boolean;
  onRefresh: () => void;
  onSwitchToBudget: () => void;
  onOpenCreateGroup: () => void;
  onOpenGroupDetail: (groupId: string) => void;
  onExportGroupPdf: (group: SplitGroupModel) => void;
  onExportGroupExcel: (group: SplitGroupModel) => void;
}

interface SplitwiseGroupsScreenState {
  filter: GroupFilterKey;
}

export class SplitwiseGroupsScreen extends React.Component<
  SplitwiseGroupsScreenProps,
  SplitwiseGroupsScreenState
> {
  constructor(props: SplitwiseGroupsScreenProps) {
    super(props);
    this.state = {
      filter: 'ALL',
    };
  }

  private handleExportGroupPress = (group: SplitGroupModel): void => {
    Alert.alert(`Export "${group.name}"`, 'Choose report format:', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: '📄 Export PDF',
        onPress: () => this.props.onExportGroupPdf(group),
      },
      {
        text: '📊 Export Excel (.xlsx)',
        onPress: () => this.props.onExportGroupExcel(group),
      },
    ]);
  };

  public render(): React.ReactNode {
    const {
      themeMode,
      currencySymbol,
      groups,
      groupLedgers,
      refreshing,
      onRefresh,
      onSwitchToBudget,
      onOpenCreateGroup,
      onOpenGroupDetail,
    } = this.props;
    const { filter } = this.state;
    const palette = AppTheme.getPalette(themeMode);

    const filtered = groups.filter((g) => {
      if (filter === 'ARCHIVED') return g.isArchived;
      if (g.isArchived) return false;
      if (filter === 'TRIP') return g.type === 'TRIP';
      if (filter === 'DAILY') return g.type === 'DAILY';
      return true;
    });

    const filters: Array<{ key: GroupFilterKey; label: string }> = [
      { key: 'ALL', label: 'All Active' },
      { key: 'TRIP', label: '✈️ Trips' },
      { key: 'DAILY', label: '🛒 Daily' },
      { key: 'ARCHIVED', label: '📦 Archived' },
    ];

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
            activeOpacity={0.85}
          >
            <Text style={styles.budgetPillText}>← Budget</Text>
          </TouchableOpacity>
        </View>

        {/* Tier 2: Title & Primary Action */}
        <View style={styles.headerRow}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={[styles.headerTitle, { color: palette.textPrimary }]}>Your Groups</Text>
            <Text style={[styles.headerSubtitle, { color: palette.textSecondary }]}>
              Trips & shared daily expenses
            </Text>
          </View>
          <TouchableOpacity
            style={[styles.newGroupBtn, { backgroundColor: palette.islamicGreen }]}
            onPress={onOpenCreateGroup}
            activeOpacity={0.85}
          >
            <Text style={styles.newGroupBtnText}>+ New Group</Text>
          </TouchableOpacity>
        </View>

        {/* Filter Chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.filterBar}
          contentContainerStyle={styles.filterBarContent}
        >
          {filters.map((item) => {
            const active = filter === item.key;
            return (
              <TouchableOpacity
                key={item.key}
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
                onPress={() => this.setState({ filter: item.key })}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    { color: active ? '#FFFFFF' : palette.textSecondary },
                  ]}
                >
                  {item.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Groups List */}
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
          {filtered.length === 0 ? (
            <View
              style={[
                styles.emptyCard,
                { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
              ]}
            >
              <Text style={styles.emptyEmoji}>{filter === 'TRIP' ? '✈️' : '🛒'}</Text>
              <Text style={[styles.emptyTitle, { color: palette.textPrimary }]}>
                No {filter === 'ARCHIVED' ? 'archived' : filter === 'TRIP' ? 'trip' : filter === 'DAILY' ? 'daily' : ''} groups yet
              </Text>
              <Text style={[styles.emptySub, { color: palette.textSecondary }]}>
                Create a group for a vacation trip or shared daily groceries with friends or roommates.
              </Text>
              {filter !== 'ARCHIVED' && (
                <TouchableOpacity
                  style={[styles.emptyBtn, { backgroundColor: palette.islamicGreen }]}
                  onPress={onOpenCreateGroup}
                >
                  <Text style={styles.emptyBtnText}>+ Create Group</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            <View style={styles.listGap}>
              {filtered.map((group) => {
                const ledger = groupLedgers.get(group.id);
                const mySummary = ledger?.memberSummaries.find((m) => m.personId === 'me');
                const myNet = mySummary ? mySummary.netBalanceMinor : 0;

                return (
                  <TouchableOpacity
                    key={group.id}
                    style={[
                      styles.groupCard,
                      { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
                    ]}
                    onPress={() => onOpenGroupDetail(group.id)}
                    activeOpacity={0.85}
                  >
                    <View style={styles.cardTopRow}>
                      <View style={[styles.emojiBox, { backgroundColor: palette.pillBackground }]}>
                        <Text style={styles.emojiChar}>{group.emoji}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={styles.nameBadgeRow}>
                          <Text
                            style={[styles.groupName, { color: palette.textPrimary }]}
                            numberOfLines={1}
                          >
                            {group.name}
                          </Text>
                          <View
                            style={[
                              styles.typeBadge,
                              {
                                backgroundColor:
                                  group.type === 'TRIP'
                                    ? themeMode === 'dark'
                                      ? 'rgba(59, 130, 246, 0.2)'
                                      : '#EFF6FF'
                                    : themeMode === 'dark'
                                    ? 'rgba(16, 185, 129, 0.2)'
                                    : '#ECFDF5',
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.typeBadgeText,
                                {
                                  color:
                                    group.type === 'TRIP'
                                      ? palette.vehicleBlue
                                      : palette.islamicGreen,
                                },
                              ]}
                            >
                              {group.type === 'TRIP' ? 'Trip' : 'Daily'}
                            </Text>
                          </View>
                        </View>
                        <Text style={[styles.groupSub, { color: palette.textSecondary }]}>
                          {group.memberIds.length} members • {ledger?.expenseCount || 0} expenses
                          {ledger && ledger.poolSummary.remainingMinor > 0
                            ? ` • 🏦 Pool ${SplitwiseCalculationEngine.formatMinorAmount(
                                ledger.poolSummary.remainingMinor,
                                currencySymbol
                              )}`
                            : ''}
                          {group.startDate ? ` • ${group.startDate}` : ''}
                        </Text>
                      </View>

                      <TouchableOpacity
                        style={[styles.pdfMiniBtn, { backgroundColor: palette.pillBackground }]}
                        onPress={(e) => {
                          e.stopPropagation();
                          this.handleExportGroupPress(group);
                        }}
                      >
                        <Text style={styles.pdfMiniText}>📤</Text>
                      </TouchableOpacity>
                    </View>

                    <View
                      style={[
                        styles.cardFooterRow,
                        { borderTopColor: palette.borderLight },
                      ]}
                    >
                      <View>
                        <Text style={[styles.footerLabel, { color: palette.textMuted }]}>
                          TOTAL SPEND
                        </Text>
                        <Text style={[styles.footerValue, { color: palette.textPrimary }]}>
                          {SplitwiseCalculationEngine.formatMinorAmount(
                            ledger ? ledger.totalSpentMinor : 0,
                            currencySymbol
                          )}
                        </Text>
                      </View>

                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={[styles.footerLabel, { color: palette.textMuted }]}>
                          YOUR STATUS
                        </Text>
                        <Text
                          style={[
                            styles.footerValue,
                            {
                              color:
                                myNet > 0
                                  ? '#16A34A'
                                  : myNet < 0
                                  ? '#DC2626'
                                  : palette.textSecondary,
                            },
                          ]}
                        >
                          {myNet === 0
                            ? 'All Settled'
                            : myNet > 0
                            ? `Owed ${SplitwiseCalculationEngine.formatMinorAmount(myNet, currencySymbol)}`
                            : `Owe ${SplitwiseCalculationEngine.formatMinorAmount(Math.abs(myNet), currencySymbol)}`}
                        </Text>
                      </View>
                    </View>
                  </TouchableOpacity>
                );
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
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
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
  newGroupBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
  },
  newGroupBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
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
  filterBar: {
    flexGrow: 0,
    marginBottom: 14,
  },
  filterBarContent: {
    paddingHorizontal: 22,
    gap: 8,
    alignItems: 'center',
  },
  filterChip: {
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderRadius: 14,
    borderWidth: 1,
  },
  filterChipText: {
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
  emptyBtn: {
    marginTop: 16,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 14,
  },
  emptyBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  listGap: {
    gap: 12,
  },
  groupCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
    ...AppTheme.Elevation.softShadow,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  emojiBox: {
    width: 48,
    height: 48,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiChar: {
    fontSize: 24,
  },
  nameBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  groupName: {
    fontSize: 16,
    fontWeight: '800',
    flexShrink: 1,
  },
  typeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  typeBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  groupSub: {
    fontSize: 12,
    marginTop: 3,
  },
  pdfMiniBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pdfMiniText: {
    fontSize: 16,
  },
  cardFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  footerLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  footerValue: {
    fontSize: 14,
    fontWeight: '800',
    marginTop: 2,
  },
});
