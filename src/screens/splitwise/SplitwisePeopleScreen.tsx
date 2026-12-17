import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  RefreshControl,
} from 'react-native';
import { AppTheme, ThemeMode } from '../../theme/AppTheme';
import {
  SplitPersonModel,
  SplitGroupModel,
  GlobalSplitwiseOverview,
  PersonGlobalBalance,
} from '../../types/splitwise';
import { SplitwiseCalculationEngine } from '../../services/SplitwiseCalculationEngine';

interface SplitwisePeopleScreenProps {
  themeMode: ThemeMode;
  currencySymbol: string;
  people: SplitPersonModel[];
  groups: SplitGroupModel[];
  overview: GlobalSplitwiseOverview;
  refreshing: boolean;
  onRefresh: () => void;
  onSwitchToBudget: () => void;
  onAddPerson: () => void;
  onEditPerson: (person: SplitPersonModel) => void;
  onDeletePerson: (personId: string) => Promise<void>;
  onSettleWithPerson: (pb: PersonGlobalBalance) => void;
}

export class SplitwisePeopleScreen extends React.Component<SplitwisePeopleScreenProps> {
  private handleConfirmDelete = (person: SplitPersonModel): void => {
    Alert.alert('Remove Contact', `Delete "${person.name}" from Splitwise?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await this.props.onDeletePerson(person.id);
          } catch (err) {
            Alert.alert(
              'Cannot Delete',
              err instanceof Error ? err.message : 'Unable to delete person.'
            );
          }
        },
      },
    ]);
  };

  private handleSettlePress = (pb: PersonGlobalBalance, personName: string): void => {
    if (pb.groupDetails.length === 0) return;
    if (pb.groupDetails.length === 1) {
      this.props.onSettleWithPerson(pb);
      return;
    }
    const { currencySymbol } = this.props;
    Alert.alert(`Settle with ${personName}`, 'Select group to settle:', [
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
    ]);
  };

  public render(): React.ReactNode {
    const {
      themeMode,
      currencySymbol,
      people,
      groups,
      overview,
      refreshing,
      onRefresh,
      onSwitchToBudget,
      onAddPerson,
      onEditPerson,
    } = this.props;
    const palette = AppTheme.getPalette(themeMode);

    const friends = people.filter((p) => !p.isCurrentUser);
    const balanceMap = new Map<string, PersonGlobalBalance>();
    overview.personBalances.forEach((pb) => balanceMap.set(pb.personId, pb));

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

        {/* Tier 2: Title & Primary Action */}
        <View style={styles.headerRow}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={[styles.headerTitle, { color: palette.textPrimary }]}>People</Text>
            <Text style={[styles.headerSubtitle, { color: palette.textSecondary }]}>
              Friends, roommates & split contacts
            </Text>
          </View>
          <TouchableOpacity
            style={[styles.addBtn, { backgroundColor: palette.islamicGreen }]}
            onPress={onAddPerson}
            activeOpacity={0.85}
          >
            <Text style={styles.addBtnText}>+ Add Person</Text>
          </TouchableOpacity>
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
          {friends.length === 0 ? (
            <View
              style={[
                styles.emptyCard,
                { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
              ]}
            >
              <Text style={styles.emptyEmoji}>🤝</Text>
              <Text style={[styles.emptyTitle, { color: palette.textPrimary }]}>
                No friends added yet
              </Text>
              <Text style={[styles.emptySub, { color: palette.textSecondary }]}>
                Add roommates, travel buddies, or colleagues so you can quickly include them in any Trip or Daily group.
              </Text>
              <TouchableOpacity
                style={[styles.emptyBtn, { backgroundColor: palette.islamicGreen }]}
                onPress={onAddPerson}
              >
                <Text style={styles.emptyBtnText}>+ Add First Person</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.listGap}>
              {friends.map((person) => {
                const pb = balanceMap.get(person.id);
                const netMinor = pb ? pb.netWithMeMinor : 0;
                const sharedGroupsCount = groups.filter((g) =>
                  g.memberIds.includes(person.id)
                ).length;

                return (
                  <View
                    key={person.id}
                    style={[
                      styles.personCard,
                      { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
                    ]}
                  >
                    <TouchableOpacity
                      style={styles.personMainRow}
                      onPress={() => onEditPerson(person)}
                      onLongPress={() => this.handleConfirmDelete(person)}
                      activeOpacity={0.8}
                    >
                      <View style={[styles.avatar, { backgroundColor: palette.pillBackground }]}>
                        <Text style={styles.avatarEmoji}>{person.avatarEmoji}</Text>
                      </View>

                      <View style={{ flex: 1 }}>
                        <Text style={[styles.personName, { color: palette.textPrimary }]}>
                          {person.name}
                        </Text>
                        <Text style={[styles.personMeta, { color: palette.textSecondary }]}>
                          {sharedGroupsCount} shared group{sharedGroupsCount === 1 ? '' : 's'}
                          {person.phoneOrUpi ? ` • ${person.phoneOrUpi}` : ''}
                        </Text>
                        <Text
                          style={[
                            styles.personBalance,
                            {
                              color:
                                netMinor > 0
                                  ? '#16A34A'
                                  : netMinor < 0
                                  ? '#DC2626'
                                  : palette.textMuted,
                            },
                          ]}
                        >
                          {netMinor > 0
                            ? `Owes you ${SplitwiseCalculationEngine.formatMinorAmount(netMinor, currencySymbol)}`
                            : netMinor < 0
                            ? `You owe ${SplitwiseCalculationEngine.formatMinorAmount(Math.abs(netMinor), currencySymbol)}`
                            : 'Settled up'}
                        </Text>
                      </View>

                      {pb && netMinor !== 0 ? (
                        <TouchableOpacity
                          style={[
                            styles.settleBtn,
                            {
                              backgroundColor:
                                netMinor > 0
                                  ? themeMode === 'dark'
                                    ? 'rgba(16, 185, 129, 0.2)'
                                    : '#DCFCE7'
                                  : themeMode === 'dark'
                                  ? 'rgba(255, 87, 87, 0.2)'
                                  : '#FEE2E2',
                            },
                          ]}
                          onPress={() => this.handleSettlePress(pb, person.name)}
                        >
                          <Text
                            style={[
                              styles.settleBtnText,
                              { color: netMinor > 0 ? '#15803D' : '#DC2626' },
                            ]}
                          >
                            Settle
                          </Text>
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity
                          style={[styles.editChip, { backgroundColor: palette.pillBackground }]}
                          onPress={() => onEditPerson(person)}
                        >
                          <Text style={[styles.editChipText, { color: palette.textSecondary }]}>
                            Edit
                          </Text>
                        </TouchableOpacity>
                      )}
                    </TouchableOpacity>
                  </View>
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
    marginBottom: 18,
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
  addBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
  },
  addBtnText: {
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
    gap: 10,
  },
  personCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    ...AppTheme.Elevation.softShadow,
  },
  personMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarEmoji: {
    fontSize: 22,
  },
  personName: {
    fontSize: 15,
    fontWeight: '700',
  },
  personMeta: {
    fontSize: 11,
    marginTop: 2,
  },
  personBalance: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: 3,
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
  editChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  editChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
});
