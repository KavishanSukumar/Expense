import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  Alert,
} from 'react-native';
import { AppTheme, ThemeMode } from '../../theme/AppTheme';
import {
  SplitExpenseModel,
  SplitGroupModel,
  SplitPersonModel,
  SplitCategoryRegistry,
} from '../../types/splitwise';
import { SplitwiseCalculationEngine } from '../../services/SplitwiseCalculationEngine';

interface SplitExpenseDetailModalProps {
  visible: boolean;
  themeMode?: ThemeMode;
  currencySymbol: string;
  expense: SplitExpenseModel | null;
  group?: SplitGroupModel | null;
  people: SplitPersonModel[];
  onClose: () => void;
  onEdit: (expense: SplitExpenseModel) => void;
  onDelete: (expenseId: string) => Promise<void>;
}

export class SplitExpenseDetailModal extends React.Component<SplitExpenseDetailModalProps> {
  private getPersonName(personId: string): string {
    if (SplitwiseCalculationEngine.isPoolPayer(personId)) {
      return '🏦 Group Pool';
    }
    const found = this.props.people.find((p) => p.id === personId);
    if (!found) return 'Unknown Member';
    return found.isCurrentUser ? `${found.avatarEmoji} ${found.name} (You)` : `${found.avatarEmoji} ${found.name}`;
  }

  private handleDeletePress = (): void => {
    const { expense, currencySymbol, onDelete, onClose } = this.props;
    if (!expense) return;
    const amountStr = SplitwiseCalculationEngine.formatMinorAmount(
      expense.totalAmountMinor,
      currencySymbol
    );
    Alert.alert(
      'Delete Split Expense',
      `Remove "${expense.title}" (${amountStr})? All member balances will recalculate automatically.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await onDelete(expense.id);
            onClose();
          },
        },
      ]
    );
  };

  public render(): React.ReactNode {
    const { visible, themeMode = 'light', currencySymbol, expense, group, onClose, onEdit } =
      this.props;
    if (!expense) return null;

    const palette = AppTheme.getPalette(themeMode);
    const catMeta = SplitCategoryRegistry.getMeta(expense.category);
    const myImpact = SplitwiseCalculationEngine.computeExpenseImpactForUser(expense, 'me');

    return (
      <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
        <View style={styles.overlay}>
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: palette.cardBackgroundElevated,
                borderColor: palette.borderLight,
              },
            ]}
          >
            <View style={styles.headerRow}>
              <View style={styles.headerLeft}>
                <View style={[styles.catBadge, { backgroundColor: `${catMeta.colorHex}22` }]}>
                  <Text style={styles.catEmoji}>{catMeta.emoji}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.title, { color: palette.textPrimary }]} numberOfLines={2}>
                    {expense.title}
                  </Text>
                  <Text style={[styles.metaSub, { color: palette.textSecondary }]}>
                    {catMeta.label} • {expense.date}
                    {group ? ` • ${group.name}` : ''}
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={onClose}
                style={[styles.closeBtn, { backgroundColor: palette.pillBackground }]}
              >
                <Text style={[styles.closeText, { color: palette.textSecondary }]}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              {/* Total Hero Card */}
              <View
                style={[
                  styles.heroBox,
                  { backgroundColor: palette.inputBackground, borderColor: palette.borderLight },
                ]}
              >
                <Text style={[styles.heroLabel, { color: palette.textSecondary }]}>TOTAL AMOUNT</Text>
                <Text style={[styles.heroAmount, { color: palette.textPrimary }]}>
                  {SplitwiseCalculationEngine.formatMinorAmount(
                    expense.totalAmountMinor,
                    currencySymbol,
                    { forceDecimals: true }
                  )}
                </Text>
                <View style={styles.badgesRow}>
                  <View style={[styles.modePill, { backgroundColor: palette.pillBackground }]}>
                    <Text style={[styles.modePillText, { color: palette.textSecondary }]}>
                      Split: {expense.splitMode}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.modePill,
                      {
                        backgroundColor: !myImpact.isInvolved
                          ? palette.pillBackground
                          : myImpact.isFullyPoolPaid
                          ? themeMode === 'dark'
                            ? 'rgba(59, 130, 246, 0.2)'
                            : '#EFF6FF'
                          : myImpact.netMinor >= 0
                          ? themeMode === 'dark'
                            ? 'rgba(16, 185, 129, 0.2)'
                            : '#DCFCE7'
                          : themeMode === 'dark'
                          ? 'rgba(255, 87, 87, 0.2)'
                          : '#FEE2E2',
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.modePillText,
                        {
                          color: !myImpact.isInvolved
                            ? palette.textMuted
                            : myImpact.isFullyPoolPaid
                            ? palette.vehicleBlue
                            : myImpact.netMinor >= 0
                            ? '#16A34A'
                            : '#DC2626',
                        },
                      ]}
                    >
                      {!myImpact.isInvolved
                        ? 'You were not involved'
                        : myImpact.isFullyPoolPaid
                        ? `Paid from Pool • Your share ${SplitwiseCalculationEngine.formatMinorAmount(myImpact.owedMinor, currencySymbol)}`
                        : myImpact.poolPaidMinor > 0
                        ? `Pool + Personal • Your share ${SplitwiseCalculationEngine.formatMinorAmount(myImpact.owedMinor, currencySymbol)}`
                        : myImpact.netMinor > 0
                        ? `You lent ${SplitwiseCalculationEngine.formatMinorAmount(myImpact.netMinor, currencySymbol)}`
                        : myImpact.netMinor < 0
                        ? `You owe ${SplitwiseCalculationEngine.formatMinorAmount(Math.abs(myImpact.netMinor), currencySymbol)}`
                        : 'Your share is even'}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Paid By Section */}
              <Text style={[styles.sectionTitle, { color: palette.textMuted }]}>PAID BY</Text>
              <View
                style={[
                  styles.sectionCard,
                  { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
                ]}
              >
                {expense.payers.map((payer, idx) => (
                  <View
                    key={payer.personId}
                    style={[
                      styles.rowItem,
                      idx > 0 && { borderTopWidth: 1, borderTopColor: palette.borderLight },
                    ]}
                  >
                    <Text style={[styles.rowName, { color: palette.textPrimary }]}>
                      {this.getPersonName(payer.personId)}
                    </Text>
                    <Text style={[styles.rowAmount, { color: '#16A34A' }]}>
                      {SplitwiseCalculationEngine.formatMinorAmount(
                        payer.amountMinor,
                        currencySymbol,
                        { forceDecimals: true }
                      )}
                    </Text>
                  </View>
                ))}
              </View>

              {/* Split Shares Section */}
              <Text style={[styles.sectionTitle, { color: palette.textMuted }]}>
                SPLIT BETWEEN ({expense.participants.length} PEOPLE)
              </Text>
              <View
                style={[
                  styles.sectionCard,
                  { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
                ]}
              >
                {expense.participants.map((part, idx) => (
                  <View
                    key={part.personId}
                    style={[
                      styles.rowItem,
                      idx > 0 && { borderTopWidth: 1, borderTopColor: palette.borderLight },
                    ]}
                  >
                    <View>
                      <Text style={[styles.rowName, { color: palette.textPrimary }]}>
                        {this.getPersonName(part.personId)}
                      </Text>
                      {expense.splitMode === 'PERCENTAGE' && (
                        <Text style={[styles.rowSub, { color: palette.textMuted }]}>
                          {part.shareInput}% share
                        </Text>
                      )}
                      {expense.splitMode === 'SHARES' && (
                        <Text style={[styles.rowSub, { color: palette.textMuted }]}>
                          {part.shareInput} share(s)
                        </Text>
                      )}
                    </View>
                    <Text style={[styles.rowAmount, { color: palette.textPrimary }]}>
                      {SplitwiseCalculationEngine.formatMinorAmount(
                        part.owedMinor,
                        currencySymbol,
                        { forceDecimals: true }
                      )}
                    </Text>
                  </View>
                ))}
              </View>

              {/* Notes */}
              {Boolean(expense.notes) && (
                <View>
                  <Text style={[styles.sectionTitle, { color: palette.textMuted }]}>NOTES</Text>
                  <View
                    style={[
                      styles.notesCard,
                      { backgroundColor: palette.inputBackground, borderColor: palette.borderLight },
                    ]}
                  >
                    <Text style={[styles.notesText, { color: palette.textSecondary }]}>
                      {expense.notes}
                    </Text>
                  </View>
                </View>
              )}

              {/* Actions */}
              <View style={styles.actionsRow}>
                <TouchableOpacity
                  style={[
                    styles.deleteBtn,
                    {
                      backgroundColor:
                        themeMode === 'dark' ? 'rgba(255, 87, 87, 0.18)' : '#FEF2F2',
                      borderColor: '#FCA5A5',
                    },
                  ]}
                  onPress={this.handleDeletePress}
                >
                  <Text style={styles.deleteBtnText}>Delete</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.editBtn,
                    { backgroundColor: themeMode === 'dark' ? '#2563EB' : palette.primaryNavy },
                  ]}
                  onPress={() => {
                    onClose();
                    onEdit(expense);
                  }}
                >
                  <Text style={styles.editBtnText}>Edit Expense</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    );
  }
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(11, 17, 30, 0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 22,
    maxHeight: '88%',
    borderWidth: 1,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 14,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    paddingRight: 10,
    gap: 12,
  },
  catBadge: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catEmoji: {
    fontSize: 22,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
  },
  metaSub: {
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    fontSize: 16,
    fontWeight: '700',
  },
  heroBox: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    alignItems: 'center',
    marginBottom: 14,
  },
  heroLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  heroAmount: {
    fontSize: 28,
    fontWeight: '800',
    marginTop: 4,
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 10,
  },
  modePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  modePillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginTop: 10,
    marginBottom: 6,
  },
  sectionCard: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  rowItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  rowName: {
    fontSize: 14,
    fontWeight: '600',
  },
  rowSub: {
    fontSize: 11,
    marginTop: 2,
  },
  rowAmount: {
    fontSize: 14,
    fontWeight: '800',
  },
  notesCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
  },
  notesText: {
    fontSize: 13,
    lineHeight: 18,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 20,
    marginBottom: 10,
  },
  deleteBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
  },
  deleteBtnText: {
    color: '#DC2626',
    fontSize: 14,
    fontWeight: '700',
  },
  editBtn: {
    flex: 1.5,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
  },
  editBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});
