import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TextInput,
  TouchableOpacity,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { AppTheme, ThemeMode } from '../../theme/AppTheme';
import {
  SettlementMethod,
  SplitGroupModel,
  SplitPersonModel,
  GroupPoolSummary,
  PoolRefundSuggestion,
} from '../../types/splitwise';
import { SplitwiseCalculationEngine } from '../../services/SplitwiseCalculationEngine';
import { DatePickerField } from '../DatePickerField';
import { CalendarDatePickerOverlay } from '../CalendarDatePickerOverlay';
import { DateUtils } from '../../utils/DateUtils';

export type PoolModalMode = 'COLLECT' | 'REFUND' | 'DISTRIBUTE';

interface PoolTransactionModalProps {
  visible: boolean;
  mode: PoolModalMode;
  themeMode?: ThemeMode;
  currencySymbol: string;
  group: SplitGroupModel | null;
  people: SplitPersonModel[];
  poolSummary: GroupPoolSummary | null;
  distributionPlan: PoolRefundSuggestion[];
  onClose: () => void;
  onSaveContributions: (params: {
    groupId: string;
    contributions: Array<{ personId: string; amountMinor: number }>;
    method: SettlementMethod;
    date: string;
    notes?: string;
  }) => Promise<void>;
  onSaveRefund: (params: {
    groupId: string;
    personId: string;
    amountMinor: number;
    method: SettlementMethod;
    date: string;
    notes?: string;
  }) => Promise<void>;
  onConfirmDistribute: (params: {
    groupId: string;
    method: SettlementMethod;
    date: string;
    notes?: string;
  }) => Promise<void>;
}

interface PoolTransactionModalState {
  isBulkCollect: boolean;
  selectedMemberIds: string[];
  perPersonAmountText: string;
  customMemberAmounts: Record<string, string>;
  singlePersonId: string;
  singleAmountText: string;
  method: SettlementMethod;
  dateText: string;
  isDatePickerOpen: boolean;
  notes: string;
  errorMessage: string;
  isSaving: boolean;
}

export class PoolTransactionModal extends React.Component<
  PoolTransactionModalProps,
  PoolTransactionModalState
> {
  private static readonly METHODS: Array<{ key: SettlementMethod; label: string; emoji: string }> = [
    { key: 'UPI', label: 'UPI', emoji: '⚡' },
    { key: 'CASH', label: 'Cash', emoji: '💵' },
    { key: 'BANK', label: 'Bank', emoji: '🏦' },
    { key: 'CARD', label: 'Card', emoji: '💳' },
    { key: 'OTHER', label: 'Other', emoji: '🧾' },
  ];

  constructor(props: PoolTransactionModalProps) {
    super(props);
    this.state = this.buildInitialState();
  }

  private buildInitialState(): PoolTransactionModalState {
    const { group, mode } = this.props;
    const memberIds = group ? [...group.memberIds] : ['me'];
    const today = DateUtils.getTodayLocalIsoDate();

    return {
      isBulkCollect: mode === 'COLLECT' && memberIds.length > 1,
      selectedMemberIds: memberIds,
      perPersonAmountText: '',
      customMemberAmounts: {},
      singlePersonId: memberIds.includes('me') ? 'me' : memberIds[0] || 'me',
      singleAmountText: '',
      method: 'UPI',
      dateText: today,
      isDatePickerOpen: false,
      notes: '',
      errorMessage: '',
      isSaving: false,
    };
  }

  public componentDidUpdate(prevProps: PoolTransactionModalProps): void {
    if (
      (this.props.visible && !prevProps.visible) ||
      this.props.mode !== prevProps.mode ||
      this.props.group?.id !== prevProps.group?.id
    ) {
      this.setState(this.buildInitialState());
    }
  }

  private getPersonLabel(personId: string): string {
    const found = this.props.people.find((p) => p.id === personId);
    if (!found) return 'Member';
    return found.isCurrentUser ? `${found.avatarEmoji} ${found.name} (You)` : `${found.avatarEmoji} ${found.name}`;
  }

  private handlePerPersonChange = (val: string): void => {
    this.setState((prev) => {
      const updatedAmounts: Record<string, string> = { ...prev.customMemberAmounts };
      prev.selectedMemberIds.forEach((id) => {
        updatedAmounts[id] = val;
      });
      return {
        perPersonAmountText: val,
        customMemberAmounts: updatedAmounts,
        errorMessage: '',
      };
    });
  };

  private handleToggleMember = (personId: string): void => {
    this.setState((prev) => {
      const exists = prev.selectedMemberIds.includes(personId);
      const nextIds = exists
        ? prev.selectedMemberIds.filter((id) => id !== personId)
        : [...prev.selectedMemberIds, personId];
      const nextAmounts = { ...prev.customMemberAmounts };
      if (!exists && !nextAmounts[personId] && prev.perPersonAmountText.trim()) {
        nextAmounts[personId] = prev.perPersonAmountText.trim();
      }
      return {
        selectedMemberIds: nextIds,
        customMemberAmounts: nextAmounts,
        errorMessage: '',
      };
    });
  };

  private computeBulkTotalMinor(): number {
    const { selectedMemberIds, customMemberAmounts } = this.state;
    let total = 0;
    for (const id of selectedMemberIds) {
      const raw = (customMemberAmounts[id] || '').trim();
      if (!raw) continue;
      try {
        total += SplitwiseCalculationEngine.parseAmountStringToMinor(raw);
      } catch {
        // Ignore incomplete input during typing
      }
    }
    return total;
  }

  private handleSubmit = async (): Promise<void> => {
    const { group, mode, poolSummary, distributionPlan } = this.props;
    if (!group) return;

    const {
      isBulkCollect,
      selectedMemberIds,
      customMemberAmounts,
      singlePersonId,
      singleAmountText,
      method,
      dateText,
      notes,
    } = this.state;

    const trimmedDate = dateText.trim();
    if (!DateUtils.isValidIsoDate(trimmedDate)) {
      this.setState({ errorMessage: 'Please select a valid calendar date.' });
      return;
    }

    const cleanNotes = notes.replace(/[\u0000-\u001F\u007F<>]/g, '').trim() || undefined;

    if (mode === 'COLLECT') {
      const entries: Array<{ personId: string; amountMinor: number }> = [];
      try {
        if (isBulkCollect) {
          if (selectedMemberIds.length === 0) {
            throw new Error('Select at least one member to collect money from.');
          }
          for (const memberId of selectedMemberIds) {
            const raw = (customMemberAmounts[memberId] || '').trim();
            if (!raw) {
              throw new Error('Enter an amount for every selected member (or uncheck them).');
            }
            const minor = SplitwiseCalculationEngine.parseAmountStringToMinor(raw);
            SplitwiseCalculationEngine.assertValidPositiveMinor(minor, 'Contribution amount');
            entries.push({ personId: memberId, amountMinor: minor });
          }
        } else {
          const minor = SplitwiseCalculationEngine.parseAmountStringToMinor(singleAmountText);
          SplitwiseCalculationEngine.assertValidPositiveMinor(minor, 'Contribution amount');
          entries.push({ personId: singlePersonId, amountMinor: minor });
        }
      } catch (err) {
        this.setState({
          errorMessage: err instanceof Error ? err.message : 'Check contribution amounts.',
        });
        return;
      }

      this.setState({ isSaving: true, errorMessage: '' });
      try {
        await this.props.onSaveContributions({
          groupId: group.id,
          contributions: entries,
          method,
          date: trimmedDate,
          notes: cleanNotes,
        });
        this.setState({ isSaving: false });
        this.props.onClose();
      } catch (err) {
        this.setState({
          isSaving: false,
          errorMessage: err instanceof Error ? err.message : 'Unable to save pool contribution.',
        });
      }
      return;
    }

    if (mode === 'REFUND') {
      const availableMinor = poolSummary ? poolSummary.remainingMinor : 0;
      let amountMinor = 0;
      try {
        amountMinor = SplitwiseCalculationEngine.parseAmountStringToMinor(singleAmountText);
        SplitwiseCalculationEngine.assertValidPositiveMinor(amountMinor, 'Refund amount');
        if (amountMinor > availableMinor) {
          throw new Error(
            `Refund cannot exceed available pool balance (${SplitwiseCalculationEngine.formatMinorAmount(availableMinor, this.props.currencySymbol)}).`
          );
        }
      } catch (err) {
        this.setState({
          errorMessage: err instanceof Error ? err.message : 'Enter a valid refund amount.',
        });
        return;
      }

      this.setState({ isSaving: true, errorMessage: '' });
      try {
        await this.props.onSaveRefund({
          groupId: group.id,
          personId: singlePersonId,
          amountMinor,
          method,
          date: trimmedDate,
          notes: cleanNotes,
        });
        this.setState({ isSaving: false });
        this.props.onClose();
      } catch (err) {
        this.setState({
          isSaving: false,
          errorMessage: err instanceof Error ? err.message : 'Unable to record pool refund.',
        });
      }
      return;
    }

    if (mode === 'DISTRIBUTE') {
      if (distributionPlan.length === 0) {
        this.setState({ errorMessage: 'No remaining pool cash to distribute.' });
        return;
      }

      this.setState({ isSaving: true, errorMessage: '' });
      try {
        await this.props.onConfirmDistribute({
          groupId: group.id,
          method,
          date: trimmedDate,
          notes: cleanNotes,
        });
        this.setState({ isSaving: false });
        this.props.onClose();
      } catch (err) {
        this.setState({
          isSaving: false,
          errorMessage: err instanceof Error ? err.message : 'Unable to distribute pool funds.',
        });
      }
    }
  };

  public render(): React.ReactNode {
    const {
      visible,
      mode,
      themeMode = 'light',
      currencySymbol,
      group,
      poolSummary,
      distributionPlan,
      onClose,
    } = this.props;
    const {
      isBulkCollect,
      selectedMemberIds,
      perPersonAmountText,
      customMemberAmounts,
      singlePersonId,
      singleAmountText,
      method,
      dateText,
      isDatePickerOpen,
      notes,
      errorMessage,
      isSaving,
    } = this.state;

    if (!group) return null;

    const palette = AppTheme.getPalette(themeMode);
    const memberIds = group.memberIds;
    const availableMinor = poolSummary ? poolSummary.remainingMinor : 0;
    const custodianId = poolSummary ? poolSummary.custodianId : group.poolCustodianId || 'me';
    const bulkTotalMinor = this.computeBulkTotalMinor();

    const modalTitle =
      mode === 'COLLECT'
        ? 'Collect to Group Pool'
        : mode === 'REFUND'
        ? 'Refund from Group Pool'
        : 'Close & Refund Leftover Pool';

    const primaryBtnText =
      isSaving
        ? 'Saving...'
        : mode === 'COLLECT'
        ? '✓ Add to Pool'
        : mode === 'REFUND'
        ? '✓ Record Refund'
        : '✓ Confirm Pool Payouts';

    return (
      <Modal
        visible={visible}
        animationType="slide"
        transparent
        onRequestClose={() => {
          if (isDatePickerOpen) {
            this.setState({ isDatePickerOpen: false });
          } else {
            onClose();
          }
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.overlay}
        >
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
              <View style={{ flex: 1 }}>
                <Text style={[styles.title, { color: palette.textPrimary }]}>{modalTitle}</Text>
                <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
                  {group.emoji} {group.name} • Held by {this.getPersonLabel(custodianId)}
                </Text>
              </View>
              <TouchableOpacity
                onPress={onClose}
                style={[styles.closeBtn, { backgroundColor: palette.pillBackground }]}
              >
                <Text style={[styles.closeText, { color: palette.textSecondary }]}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {/* COLLECT MODE */}
              {mode === 'COLLECT' && (
                <View>
                  {memberIds.length > 1 && (
                    <View style={[styles.modeToggleBar, { backgroundColor: palette.pillBackground }]}>
                      <TouchableOpacity
                        style={[
                          styles.modeToggleBtn,
                          isBulkCollect && {
                            backgroundColor: themeMode === 'dark' ? '#10B981' : palette.primaryNavy,
                          },
                        ]}
                        onPress={() => this.setState({ isBulkCollect: true, errorMessage: '' })}
                      >
                        <Text
                          style={[
                            styles.modeToggleText,
                            { color: isBulkCollect ? '#FFFFFF' : palette.textSecondary },
                          ]}
                        >
                          Collect from Multiple
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[
                          styles.modeToggleBtn,
                          !isBulkCollect && {
                            backgroundColor: themeMode === 'dark' ? '#10B981' : palette.primaryNavy,
                          },
                        ]}
                        onPress={() => this.setState({ isBulkCollect: false, errorMessage: '' })}
                      >
                        <Text
                          style={[
                            styles.modeToggleText,
                            { color: !isBulkCollect ? '#FFFFFF' : palette.textSecondary },
                          ]}
                        >
                          Single Top-Up
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {isBulkCollect ? (
                    <View>
                      <Text style={[styles.label, { color: palette.textMuted }]}>
                        QUICK FILL PER PERSON ({currencySymbol})
                      </Text>
                      <TextInput
                        style={[
                          styles.amountInput,
                          {
                            backgroundColor: palette.inputBackground,
                            color: palette.textPrimary,
                            borderColor: palette.borderLight,
                          },
                        ]}
                        placeholder="e.g. 5000 (fills all checked members)"
                        placeholderTextColor={palette.textMuted}
                        keyboardType="decimal-pad"
                        value={perPersonAmountText}
                        onChangeText={this.handlePerPersonChange}
                      />

                      <Text style={[styles.label, { color: palette.textMuted }]}>
                        CONTRIBUTING MEMBERS ({selectedMemberIds.length}/{memberIds.length})
                      </Text>
                      <View
                        style={[
                          styles.cardBox,
                          { backgroundColor: palette.inputBackground, borderColor: palette.borderLight },
                        ]}
                      >
                        {memberIds.map((memberId, idx) => {
                          const checked = selectedMemberIds.includes(memberId);
                          return (
                            <View
                              key={memberId}
                              style={[
                                styles.memberRow,
                                idx > 0 && { borderTopWidth: 1, borderTopColor: palette.borderLight },
                              ]}
                            >
                              <TouchableOpacity
                                style={styles.checkboxLeft}
                                onPress={() => this.handleToggleMember(memberId)}
                                activeOpacity={0.7}
                              >
                                <View
                                  style={[
                                    styles.checkbox,
                                    {
                                      borderColor: checked ? palette.islamicGreen : palette.textMuted,
                                      backgroundColor: checked ? palette.islamicGreen : 'transparent',
                                    },
                                  ]}
                                >
                                  {checked && <Text style={styles.checkTick}>✓</Text>}
                                </View>
                                <Text
                                  style={[styles.memberNameText, { color: palette.textPrimary }]}
                                  numberOfLines={1}
                                >
                                  {this.getPersonLabel(memberId)}
                                </Text>
                              </TouchableOpacity>

                              {checked && (
                                <TextInput
                                  style={[
                                    styles.smallNumInput,
                                    {
                                      backgroundColor: palette.cardBackground,
                                      color: palette.textPrimary,
                                      borderColor: palette.borderLight,
                                    },
                                  ]}
                                  placeholder="0"
                                  placeholderTextColor={palette.textMuted}
                                  keyboardType="decimal-pad"
                                  value={customMemberAmounts[memberId] || ''}
                                  onChangeText={(val) =>
                                    this.setState((prev) => ({
                                      customMemberAmounts: {
                                        ...prev.customMemberAmounts,
                                        [memberId]: val,
                                      },
                                      errorMessage: '',
                                    }))
                                  }
                                />
                              )}
                            </View>
                          );
                        })}
                      </View>

                      {bulkTotalMinor > 0 && (
                        <View
                          style={[
                            styles.summaryPill,
                            {
                              backgroundColor:
                                themeMode === 'dark' ? 'rgba(16, 185, 129, 0.16)' : '#ECFDF5',
                              borderColor: '#10B981',
                            },
                          ]}
                        >
                          <Text style={styles.summaryPillText}>
                            💰 Collecting{' '}
                            {SplitwiseCalculationEngine.formatMinorAmount(
                              bulkTotalMinor,
                              currencySymbol
                            )}{' '}
                            into Group Pool from {selectedMemberIds.length} member
                            {selectedMemberIds.length === 1 ? '' : 's'}
                          </Text>
                        </View>
                      )}
                    </View>
                  ) : (
                    <View>
                      <Text style={[styles.label, { color: palette.textMuted }]}>CONTRIBUTOR</Text>
                      <View style={styles.wrapChips}>
                        {memberIds.map((memberId) => {
                          const selected = singlePersonId === memberId;
                          return (
                            <TouchableOpacity
                              key={memberId}
                              style={[
                                styles.personChip,
                                {
                                  backgroundColor: selected
                                    ? themeMode === 'dark'
                                      ? 'rgba(16, 185, 129, 0.25)'
                                      : '#ECFDF5'
                                    : palette.inputBackground,
                                  borderColor: selected ? palette.islamicGreen : palette.borderLight,
                                },
                              ]}
                              onPress={() => this.setState({ singlePersonId: memberId, errorMessage: '' })}
                            >
                              <Text style={[styles.personChipText, { color: palette.textPrimary }]}>
                                {this.getPersonLabel(memberId)}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>

                      <Text style={[styles.label, { color: palette.textMuted }]}>
                        CONTRIBUTION AMOUNT ({currencySymbol})
                      </Text>
                      <TextInput
                        style={[
                          styles.amountInput,
                          {
                            backgroundColor: palette.inputBackground,
                            color: palette.textPrimary,
                            borderColor: palette.borderLight,
                          },
                        ]}
                        placeholder="0.00"
                        placeholderTextColor={palette.textMuted}
                        keyboardType="decimal-pad"
                        value={singleAmountText}
                        onChangeText={(val) =>
                          this.setState({ singleAmountText: val, errorMessage: '' })
                        }
                      />
                    </View>
                  )}
                </View>
              )}

              {/* REFUND MODE */}
              {mode === 'REFUND' && (
                <View>
                  <View
                    style={[
                      styles.infoBanner,
                      {
                        backgroundColor:
                          themeMode === 'dark' ? 'rgba(59, 130, 246, 0.16)' : '#EFF6FF',
                        borderColor: '#3B82F6',
                      },
                    ]}
                  >
                    <Text style={[styles.infoBannerText, { color: palette.vehicleBlue }]}>
                      🏦 Available in Group Pool:{' '}
                      {SplitwiseCalculationEngine.formatMinorAmount(
                        availableMinor,
                        currencySymbol,
                        { forceDecimals: true }
                      )}
                    </Text>
                  </View>

                  <Text style={[styles.label, { color: palette.textMuted }]}>REFUND TO MEMBER</Text>
                  <View style={styles.wrapChips}>
                    {memberIds.map((memberId) => {
                      const selected = singlePersonId === memberId;
                      return (
                        <TouchableOpacity
                          key={memberId}
                          style={[
                            styles.personChip,
                            {
                              backgroundColor: selected
                                ? themeMode === 'dark'
                                  ? 'rgba(59, 130, 246, 0.25)'
                                  : '#EFF6FF'
                                : palette.inputBackground,
                              borderColor: selected ? palette.vehicleBlue : palette.borderLight,
                            },
                          ]}
                          onPress={() => this.setState({ singlePersonId: memberId, errorMessage: '' })}
                        >
                          <Text style={[styles.personChipText, { color: palette.textPrimary }]}>
                            {this.getPersonLabel(memberId)}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  <View style={styles.amountHeaderRow}>
                    <Text style={[styles.label, { color: palette.textMuted, marginTop: 0, marginBottom: 0 }]}>
                      REFUND AMOUNT ({currencySymbol})
                    </Text>
                    {availableMinor > 0 && (
                      <TouchableOpacity
                        onPress={() => {
                          const major = SplitwiseCalculationEngine.fromMinorUnits(availableMinor);
                          this.setState({
                            singleAmountText: major.toFixed(availableMinor % 100 === 0 ? 0 : 2),
                            errorMessage: '',
                          });
                        }}
                      >
                        <Text style={[styles.maxLink, { color: palette.islamicGreen }]}>
                          Max:{' '}
                          {SplitwiseCalculationEngine.formatMinorAmount(
                            availableMinor,
                            currencySymbol
                          )}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                  <TextInput
                    style={[
                      styles.amountInput,
                      {
                        backgroundColor: palette.inputBackground,
                        color: palette.textPrimary,
                        borderColor: palette.borderLight,
                      },
                    ]}
                    placeholder="0.00"
                    placeholderTextColor={palette.textMuted}
                    keyboardType="decimal-pad"
                    value={singleAmountText}
                    onChangeText={(val) =>
                      this.setState({ singleAmountText: val, errorMessage: '' })
                    }
                  />
                </View>
              )}

              {/* DISTRIBUTE LEFTOVER POOL MODE */}
              {mode === 'DISTRIBUTE' && (
                <View>
                  <View
                    style={[
                      styles.summaryPill,
                      {
                        backgroundColor:
                          themeMode === 'dark' ? 'rgba(16, 185, 129, 0.16)' : '#ECFDF5',
                        borderColor: '#10B981',
                      },
                    ]}
                  >
                    <Text style={styles.summaryPillText}>
                      🏦 Distributing{' '}
                      {SplitwiseCalculationEngine.formatMinorAmount(
                        availableMinor,
                        currencySymbol,
                        { forceDecimals: true }
                      )}{' '}
                      remaining pool cash cleanly to bring Pool Balance to{' '}
                      {SplitwiseCalculationEngine.formatMinorAmount(0, currencySymbol)}.
                    </Text>
                  </View>

                  <Text style={[styles.label, { color: palette.textMuted }]}>
                    EXACT PAYOUT BREAKDOWN
                  </Text>
                  <View
                    style={[
                      styles.cardBox,
                      { backgroundColor: palette.inputBackground, borderColor: palette.borderLight },
                    ]}
                  >
                    {distributionPlan.map((item, idx) => (
                      <View
                        key={item.personId}
                        style={[
                          styles.memberRow,
                          idx > 0 && { borderTopWidth: 1, borderTopColor: palette.borderLight },
                        ]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.memberNameText, { color: palette.textPrimary }]}>
                            {this.getPersonLabel(item.personId)}
                          </Text>
                          {item.personId === custodianId && (
                            <Text style={[styles.subHint, { color: palette.textSecondary }]}>
                              Custodian retains own surplus
                            </Text>
                          )}
                        </View>
                        <Text style={[styles.payoutAmt, { color: '#16A34A' }]}>
                          {SplitwiseCalculationEngine.formatMinorAmount(
                            item.amountMinor,
                            currencySymbol,
                            { forceDecimals: true }
                          )}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              )}

              {/* Payment Method */}
              <Text style={[styles.label, { color: palette.textMuted }]}>PAYMENT METHOD</Text>
              <View style={styles.methodRow}>
                {PoolTransactionModal.METHODS.map((m) => {
                  const selected = method === m.key;
                  return (
                    <TouchableOpacity
                      key={m.key}
                      style={[
                        styles.methodPill,
                        {
                          backgroundColor: selected
                            ? themeMode === 'dark'
                              ? 'rgba(16, 185, 129, 0.2)'
                              : '#ECFDF5'
                            : palette.inputBackground,
                          borderColor: selected ? palette.islamicGreen : palette.borderLight,
                        },
                      ]}
                      onPress={() => this.setState({ method: m.key })}
                    >
                      <Text style={styles.methodEmoji}>{m.emoji}</Text>
                      <Text
                        style={[
                          styles.methodLabel,
                          { color: selected ? palette.islamicGreen : palette.textSecondary },
                        ]}
                      >
                        {m.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Date & Notes */}
              <Text style={[styles.label, { color: palette.textMuted }]}>DATE</Text>
              <DatePickerField
                value={dateText}
                placeholder="Select date"
                themeMode={themeMode}
                accessibilityLabel="Select pool transaction date"
                onPress={() => this.setState({ isDatePickerOpen: true })}
              />

              <Text style={[styles.label, { color: palette.textMuted }]}>NOTE (OPTIONAL)</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: palette.inputBackground,
                    color: palette.textPrimary,
                    borderColor: palette.borderLight,
                  },
                ]}
                placeholder={
                  mode === 'COLLECT'
                    ? 'e.g. Initial trip pool collection'
                    : 'e.g. Unused cash returned after trip'
                }
                placeholderTextColor={palette.textMuted}
                value={notes}
                maxLength={120}
                onChangeText={(val) => this.setState({ notes: val })}
              />

              {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}

              <View style={styles.buttonRow}>
                <TouchableOpacity
                  style={[styles.cancelBtn, { backgroundColor: palette.pillBackground }]}
                  onPress={onClose}
                  disabled={isSaving}
                >
                  <Text style={[styles.cancelText, { color: palette.textSecondary }]}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.saveBtn,
                    {
                      backgroundColor:
                        mode === 'COLLECT'
                          ? palette.islamicGreen
                          : themeMode === 'dark'
                          ? '#2563EB'
                          : palette.primaryNavy,
                    },
                  ]}
                  onPress={this.handleSubmit}
                  disabled={isSaving}
                >
                  <Text style={styles.saveText}>{primaryBtnText}</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>

          <CalendarDatePickerOverlay
            visible={isDatePickerOpen}
            value={dateText}
            title="Pool Transaction Date"
            themeMode={themeMode}
            presets={['TODAY', 'YESTERDAY']}
            onSelectDate={(isoDate) => this.setState({ dateText: isoDate, errorMessage: '' })}
            onClose={() => this.setState({ isDatePickerOpen: false })}
          />
        </KeyboardAvoidingView>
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
    padding: 20,
    maxHeight: '92%',
    borderWidth: 1,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 12,
    fontWeight: '600',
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
  modeToggleBar: {
    flexDirection: 'row',
    borderRadius: 14,
    padding: 4,
    gap: 4,
    marginBottom: 4,
  },
  modeToggleBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 11,
    alignItems: 'center',
  },
  modeToggleText: {
    fontSize: 12,
    fontWeight: '700',
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginTop: 12,
    marginBottom: 6,
  },
  amountHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    marginBottom: 6,
  },
  maxLink: {
    fontSize: 12,
    fontWeight: '700',
  },
  amountInput: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 18,
    fontWeight: '800',
  },
  input: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
  },
  cardBox: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  checkboxLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 10,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1.8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkTick: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  memberNameText: {
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
  },
  subHint: {
    fontSize: 11,
    marginTop: 2,
  },
  payoutAmt: {
    fontSize: 14,
    fontWeight: '800',
  },
  smallNumInput: {
    width: 86,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'right',
  },
  summaryPill: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    marginTop: 10,
  },
  summaryPillText: {
    color: '#15803D',
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 18,
  },
  infoBanner: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    marginBottom: 4,
  },
  infoBannerText: {
    fontSize: 13,
    fontWeight: '700',
  },
  wrapChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  personChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1.3,
  },
  personChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  methodRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  methodPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1.2,
  },
  methodEmoji: {
    fontSize: 14,
  },
  methodLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  errorText: {
    color: '#FF4D4F',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 10,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 18,
    marginBottom: 12,
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
  },
  cancelText: {
    fontSize: 14,
    fontWeight: '700',
  },
  saveBtn: {
    flex: 1.6,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
  },
  saveText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});
