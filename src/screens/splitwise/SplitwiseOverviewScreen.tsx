import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { AppTheme, ThemeMode } from '../../theme/AppTheme';
import {
  SplitGroupModel,
  SplitPersonModel,
  GlobalSplitwiseOverview,
  PersonGlobalBalance,
} from '../../types/splitwise';
import { SplitwiseCalculationEngine } from '../../services/SplitwiseCalculationEngine';

interface SplitwiseOverviewScreenProps {
  themeMode: ThemeMode;
  currencySymbol: string;
  userName: string;
  groups: SplitGroupModel[];
  people: SplitPersonModel[];
  overview: GlobalSplitwiseOverview;
  isPrivacyMode: boolean;
  isExportingPdf: boolean;
  isExportingExcel: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onTogglePrivacy: () => void;
  onSwitchToBudget: () => void;
  onExportOverallPdf: () => void;
  onExportOverallExcel: () => void;
  onOpenCreateGroup: () => void;
  onOpenGroupDetail: (groupId: string) => void;
  onSettleWithPerson: (personBalance: PersonGlobalBalance) => void;
  onOpenAllGroups: () => void;
}

export class SplitwiseOverviewScreen extends React.Component<SplitwiseOverviewScreenProps> {
  private getPerson(personId: string): SplitPersonModel | undefined {
    return this.props.people.find((p) => p.id === personId);
  }

  private formatDisplayAmount(minor: number, signed: boolean = false): string {
    const { isPrivacyMode, currencySymbol } = this.props;
    if (isPrivacyMode) {
      return `${currencySymbol || '₹'} • • • •`;
    }
    return SplitwiseCalculationEngine.formatMinorAmount(minor, currencySymbol, { signed });
  }

  private handleSettlePersonPress = (pb: PersonGlobalBalance): void => {
    if (pb.groupDetails.length === 0) return;
    if (pb.groupDetails.length === 1) {
      this.props.onSettleWithPerson(pb);
      return;
    }
    const person = this.getPerson(pb.personId);
    const { currencySymbol } = this.props;
    Alert.alert(
      `Settle with ${person?.name || 'Member'}`,
      'Choose which group balance to settle:',
      [
        ...pb.groupDetails.map((gd) => ({
          text: `${gd.groupEmoji} ${gd.groupName} (${
            gd.netWithMeMinor > 0 ? 'Owes you ' : 'You owe '
          }${SplitwiseCalculationEngine.formatMinorAmount(
            Math.abs(gd.netWithMeMinor),
            currencySymbol
          )})`,
          onPress: () =>
            this.props.onSettleWithPerson({
              personId: pb.personId,
              netWithMeMinor: gd.netWithMeMinor,
              groupDetails: [gd],
            }),
        })),
        { text: 'Cancel', style: 'cancel' as const },
      ]
    );
  };

  public render(): React.ReactNode {
    const {
      themeMode,
      userName,
      groups,
      overview,
      isPrivacyMode,
      isExportingPdf,
      isExportingExcel,
      refreshing,
      onRefresh,
      onTogglePrivacy,
      onSwitchToBudget,
      onExportOverallPdf,
      onExportOverallExcel,
      onOpenCreateGroup,
      onOpenGroupDetail,
      onOpenAllGroups,
    } = this.props;

    const palette = AppTheme.getPalette(themeMode);
    const activeGroups = groups.filter((g) => !g.isArchived);
    const unsettledBalances = overview.personBalances.filter((pb) => pb.netWithMeMinor !== 0);

    const netBannerBg =
      overview.netBalanceMinor > 0
        ? themeMode === 'dark'
          ? 'rgba(16, 185, 129, 0.16)'
          : '#ECFDF5'
        : overview.netBalanceMinor < 0
        ? themeMode === 'dark'
          ? 'rgba(255, 87, 87, 0.16)'
          : '#FEF2F2'
        : palette.pillBackground;

    const netBannerColor =
      overview.netBalanceMinor > 0
        ? '#16A34A'
        : overview.netBalanceMinor < 0
        ? '#DC2626'
        : palette.textSecondary;

    return (
      <View style={[styles.container, { backgroundColor: palette.background }]}>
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
          {/* Tier 1: Spacious Mode Bar & Vice-Versa Budget Switcher */}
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

            <View style={styles.headerActions}>
              <TouchableOpacity
                style={[
                  styles.iconCircleBtn,
                  { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
                ]}
                onPress={onTogglePrivacy}
                activeOpacity={0.8}
              >
                <Text style={styles.iconEmoji}>{isPrivacyMode ? '👁️' : '👁️‍🗨️'}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.budgetSwitchPill,
                  {
                    backgroundColor: themeMode === 'dark' ? '#1E293B' : palette.primaryNavy,
                    borderColor: palette.borderLight,
                  },
                ]}
                onPress={onSwitchToBudget}
                activeOpacity={0.85}
              >
                <Text style={styles.budgetSwitchText}>← Budget</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Tier 2: Screen Title & Export PDF CTA */}
          <View style={styles.titleHeaderRow}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={[styles.headerTitle, { color: palette.textPrimary }]} numberOfLines={1}>
                {userName ? `${userName}'s Splits` : 'Splitwise Overview'}
              </Text>
              <Text style={[styles.headerSubtitle, { color: palette.textSecondary }]}>
                Track shared trips, groceries & balances
              </Text>
            </View>

            <View style={styles.exportChipsRow}>
              <TouchableOpacity
                style={[
                  styles.pdfExportChip,
                  { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
                ]}
                onPress={onExportOverallPdf}
                disabled={isExportingPdf || isExportingExcel}
                activeOpacity={0.8}
              >
                {isExportingPdf ? (
                  <ActivityIndicator size="small" color={palette.islamicGreen} />
                ) : (
                  <Text style={[styles.pdfExportChipText, { color: palette.textPrimary }]}>
                    📄 PDF
                  </Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.pdfExportChip,
                  { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
                ]}
                onPress={onExportOverallExcel}
                disabled={isExportingPdf || isExportingExcel}
                activeOpacity={0.8}
              >
                {isExportingExcel ? (
                  <ActivityIndicator size="small" color={palette.islamicGreen} />
                ) : (
                  <Text style={[styles.pdfExportChipText, { color: palette.textPrimary }]}>
                    📊 Excel
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>

          {/* Dual Stat Hero Cards: Owed to Me vs I Owe */}
          <View style={styles.dualCardsRow}>
            <View
              style={[
                styles.heroStatCard,
                { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
              ]}
            >
              <View style={styles.statTopRow}>
                <Text style={[styles.statLabel, { color: palette.textSecondary }]}>
                  Owed to You
                </Text>
                <View style={[styles.statusDot, { backgroundColor: '#16A34A' }]} />
              </View>
              <Text
                style={[styles.statValue, { color: '#16A34A' }]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {this.formatDisplayAmount(overview.totalOwedToMeMinor)}
              </Text>
              <Text style={[styles.statFootnote, { color: palette.textMuted }]}>
                You will receive
              </Text>
            </View>

            <View
              style={[
                styles.heroStatCard,
                { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
              ]}
            >
              <View style={styles.statTopRow}>
                <Text style={[styles.statLabel, { color: palette.textSecondary }]}>You Owe</Text>
                <View
                  style={[
                    styles.statusDot,
                    { backgroundColor: overview.totalIOweMinor > 0 ? '#FF5757' : '#16A34A' },
                  ]}
                />
              </View>
              <Text
                style={[
                  styles.statValue,
                  { color: overview.totalIOweMinor > 0 ? '#FF5757' : palette.textPrimary },
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {this.formatDisplayAmount(overview.totalIOweMinor)}
              </Text>
              <Text style={[styles.statFootnote, { color: palette.textMuted }]}>
                You need to pay
              </Text>
            </View>
          </View>

          {/* Overall Net Balance Banner */}
          <View style={[styles.netBanner, { backgroundColor: netBannerBg }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.netBannerTitle, { color: netBannerColor }]}>
                {overview.netBalanceMinor > 0
                  ? `Overall, you are owed ${this.formatDisplayAmount(overview.netBalanceMinor)}`
                  : overview.netBalanceMinor < 0
                  ? `Overall, you owe ${this.formatDisplayAmount(Math.abs(overview.netBalanceMinor))}`
                  : 'All caught up! Net balance is zero.'}
              </Text>
              <Text style={[styles.netBannerSub, { color: palette.textSecondary }]}>
                Across {activeGroups.length} active group{activeGroups.length === 1 ? '' : 's'}
                {overview.totalPoolCashHeldByMeMinor > 0
                  ? ` • Includes ${this.formatDisplayAmount(overview.totalPoolCashHeldByMeMinor)} unspent pool cash you hold`
                  : ''}
              </Text>
            </View>
          </View>

          {/* Balances With People (Settle Directly From Overview) */}
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>
              Who Owes Whom
            </Text>
            <Text style={[styles.sectionCount, { color: palette.textSecondary }]}>
              {unsettledBalances.length} unsettled
            </Text>
          </View>

          {unsettledBalances.length === 0 ? (
            <View
              style={[
                styles.emptyCard,
                { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
              ]}
            >
              <Text style={styles.emptyEmoji}>✨</Text>
              <Text style={[styles.emptyTitle, { color: palette.textPrimary }]}>
                No pending balances
              </Text>
              <Text style={[styles.emptySubtitle, { color: palette.textSecondary }]}>
                Create a Trip or Daily Grocery group and add shared expenses to see who owes whom here.
              </Text>
              <TouchableOpacity
                style={[styles.emptyCta, { backgroundColor: palette.islamicGreen }]}
                onPress={onOpenCreateGroup}
              >
                <Text style={styles.emptyCtaText}>+ Create Your First Group</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.listGap}>
              {unsettledBalances.map((pb) => {
                const person = this.getPerson(pb.personId);
                const owesMe = pb.netWithMeMinor > 0;
                const amountDisplay = this.formatDisplayAmount(Math.abs(pb.netWithMeMinor));
                const groupSummaryText = pb.groupDetails
                  .map((g) => `${g.groupEmoji} ${g.groupName}`)
                  .join(' • ');

                return (
                  <View
                    key={pb.personId}
                    style={[
                      styles.personBalanceCard,
                      { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
                    ]}
                  >
                    <View style={[styles.avatarCircle, { backgroundColor: palette.pillBackground }]}>
                      <Text style={styles.avatarText}>{person?.avatarEmoji || '🙂'}</Text>
                    </View>

                    <View style={{ flex: 1 }}>
                      <Text style={[styles.personName, { color: palette.textPrimary }]}>
                        {person?.name || 'Member'}
                      </Text>
                      <Text
                        style={[
                          styles.personBalanceSub,
                          { color: owesMe ? '#16A34A' : '#DC2626' },
                        ]}
                      >
                        {owesMe ? `owes you ${amountDisplay}` : `you owe ${amountDisplay}`}
                      </Text>
                      <Text
                        style={[styles.personGroupsMeta, { color: palette.textMuted }]}
                        numberOfLines={1}
                      >
                        {groupSummaryText}
                      </Text>
                    </View>

                    <TouchableOpacity
                      style={[
                        styles.settleBtn,
                        {
                          backgroundColor: owesMe
                            ? themeMode === 'dark'
                              ? 'rgba(16, 185, 129, 0.2)'
                              : '#DCFCE7'
                            : themeMode === 'dark'
                            ? 'rgba(255, 87, 87, 0.2)'
                            : '#FEE2E2',
                        },
                      ]}
                      onPress={() => this.handleSettlePersonPress(pb)}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.settleBtnText,
                          { color: owesMe ? '#15803D' : '#DC2626' },
                        ]}
                      >
                        Settle
                      </Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          )}

          {/* Active Groups Quick Jump */}
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>
              Active Trips & Daily Groups
            </Text>
            <TouchableOpacity onPress={onOpenAllGroups}>
              <Text style={[styles.seeAllLink, { color: palette.vehicleBlue }]}>See all</Text>
            </TouchableOpacity>
          </View>

          {activeGroups.length === 0 ? (
            <TouchableOpacity
              style={[
                styles.quickCreateCard,
                { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
              ]}
              onPress={onOpenCreateGroup}
              activeOpacity={0.85}
            >
              <Text style={styles.quickCreateEmoji}>✈️</Text>
              <View style={{ flex: 1 }}>
                <Text style={[styles.quickCreateTitle, { color: palette.textPrimary }]}>
                  Start a Trip or Daily Expense Group
                </Text>
                <Text style={[styles.quickCreateSub, { color: palette.textSecondary }]}>
                  Track occasional trips or roommate groceries & export PDF reports
                </Text>
              </View>
              <Text style={[styles.quickCreateArrow, { color: palette.islamicGreen }]}>+</Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.listGap}>
              {activeGroups.slice(0, 5).map((group) => {
                const ledger = overview.groupLedgers.get(group.id);
                const mySummary = ledger?.memberSummaries.find((m) => m.personId === 'me');
                const myNet = mySummary ? mySummary.netBalanceMinor : 0;

                return (
                  <TouchableOpacity
                    key={group.id}
                    style={[
                      styles.groupRowCard,
                      { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
                    ]}
                    onPress={() => onOpenGroupDetail(group.id)}
                    activeOpacity={0.85}
                  >
                    <View style={[styles.groupIconBox, { backgroundColor: palette.pillBackground }]}>
                      <Text style={styles.groupEmoji}>{group.emoji}</Text>
                    </View>

                    <View style={{ flex: 1 }}>
                      <View style={styles.groupTitleRow}>
                        <Text
                          style={[styles.groupName, { color: palette.textPrimary }]}
                          numberOfLines={1}
                        >
                          {group.name}
                        </Text>
                        <View
                          style={[
                            styles.typePill,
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
                              styles.typePillText,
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
                      <Text style={[styles.groupMeta, { color: palette.textSecondary }]}>
                        {group.memberIds.length} members • Total:{' '}
                        {this.formatDisplayAmount(ledger ? ledger.totalSpentMinor : 0)}
                        {ledger && ledger.poolSummary.remainingMinor > 0
                          ? ` • 🏦 Pool: ${this.formatDisplayAmount(ledger.poolSummary.remainingMinor)}`
                          : ''}
                      </Text>
                    </View>

                    <View style={{ alignItems: 'flex-end' }}>
                      <Text
                        style={[
                          styles.groupNetText,
                          {
                            color:
                              myNet > 0
                                ? '#16A34A'
                                : myNet < 0
                                ? '#DC2626'
                                : palette.textMuted,
                          },
                        ]}
                      >
                        {myNet === 0
                          ? 'Settled'
                          : myNet > 0
                          ? `+${this.formatDisplayAmount(myNet)}`
                          : `-${this.formatDisplayAmount(Math.abs(myNet))}`}
                      </Text>
                      <Text style={[styles.groupNetSub, { color: palette.textMuted }]}>
                        {myNet > 0 ? 'owed to you' : myNet < 0 ? 'you owe' : 'all clear'}
                      </Text>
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
  scrollContent: {
    paddingBottom: 120,
    paddingHorizontal: 22,
    paddingTop: 14,
  },
  topUtilityBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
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
  titleHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  headerSubtitle: {
    fontSize: 13,
    marginTop: 4,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconCircleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    ...AppTheme.Elevation.softShadow,
  },
  iconEmoji: {
    fontSize: 16,
  },
  budgetSwitchPill: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 20,
    borderWidth: 1,
    ...AppTheme.Elevation.softShadow,
  },
  budgetSwitchText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  dualCardsRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 16,
  },
  heroStatCard: {
    flex: 1,
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    ...AppTheme.Elevation.softShadow,
  },
  statTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  statLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statValue: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.4,
    marginVertical: 4,
  },
  statFootnote: {
    fontSize: 11,
    fontWeight: '500',
    marginTop: 4,
  },
  netBanner: {
    borderRadius: 16,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 22,
  },
  netBannerTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  netBannerSub: {
    fontSize: 12,
    marginTop: 3,
  },
  exportChipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pdfExportChip: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    ...AppTheme.Elevation.softShadow,
  },
  pdfExportChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  sectionCount: {
    fontSize: 12,
    fontWeight: '600',
  },
  seeAllLink: {
    fontSize: 13,
    fontWeight: '700',
  },
  emptyCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 22,
    alignItems: 'center',
    marginBottom: 16,
  },
  emptyEmoji: {
    fontSize: 30,
    marginBottom: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  emptySubtitle: {
    fontSize: 12,
    textAlign: 'center',
    marginTop: 5,
    lineHeight: 18,
  },
  emptyCta: {
    marginTop: 14,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 14,
  },
  emptyCtaText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  listGap: {
    gap: 10,
    marginBottom: 16,
  },
  personBalanceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 12,
    ...AppTheme.Elevation.softShadow,
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 22,
  },
  personName: {
    fontSize: 15,
    fontWeight: '700',
  },
  personBalanceSub: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: 1,
  },
  personGroupsMeta: {
    fontSize: 11,
    marginTop: 2,
  },
  settleBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
  },
  settleBtnText: {
    fontSize: 12,
    fontWeight: '800',
  },
  quickCreateCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  quickCreateEmoji: {
    fontSize: 26,
  },
  quickCreateTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  quickCreateSub: {
    fontSize: 12,
    marginTop: 2,
  },
  quickCreateArrow: {
    fontSize: 24,
    fontWeight: '700',
  },
  groupRowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 12,
    ...AppTheme.Elevation.softShadow,
  },
  groupIconBox: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupEmoji: {
    fontSize: 22,
  },
  groupTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  groupName: {
    fontSize: 15,
    fontWeight: '700',
    flexShrink: 1,
  },
  typePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  typePillText: {
    fontSize: 10,
    fontWeight: '700',
  },
  groupMeta: {
    fontSize: 12,
    marginTop: 3,
  },
  groupNetText: {
    fontSize: 14,
    fontWeight: '800',
  },
  groupNetSub: {
    fontSize: 10,
    marginTop: 2,
  },
});
