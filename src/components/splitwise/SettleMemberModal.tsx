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
import { SettlementMethod, SplitGroupModel, SplitPersonModel } from '../../types/splitwise';
import { SplitwiseCalculationEngine } from '../../services/SplitwiseCalculationEngine';
import { DatePickerField } from '../DatePickerField';
import { CalendarDatePickerOverlay } from '../CalendarDatePickerOverlay';
import { DateUtils } from '../../utils/DateUtils';

export interface SettlementDraft {
  groupId: string;
  fromPersonId: string;
  toPersonId: string;
  suggestedAmountMinor: number;
}

interface SettleMemberModalProps {
  visible: boolean;
  themeMode?: ThemeMode;
  currencySymbol: string;
  draft: SettlementDraft | null;
  group: SplitGroupModel | null;
  people: SplitPersonModel[];
  onClose: () => void;
  onConfirmSettle: (params: {
    groupId: string;
    fromPersonId: string;
    toPersonId: string;
    amountMinor: number;
    method: SettlementMethod;
    date?: string;
    notes?: string;
  }) => Promise<void>;
}

interface SettleMemberModalState {
  fromPersonId: string;
  toPersonId: string;
  amountText: string;
  method: SettlementMethod;
  dateText: string;
  isDatePickerOpen: boolean;
  notes: string;
  errorMessage: string;
  isSaving: boolean;
}

export class SettleMemberModal extends React.Component<
  SettleMemberModalProps,
  SettleMemberModalState
> {
  private static readonly METHODS: Array<{ key: SettlementMethod; label: string; emoji: string }> = [
    { key: 'UPI', label: 'UPI', emoji: '⚡' },
    { key: 'CASH', label: 'Cash', emoji: '💵' },
    { key: 'BANK', label: 'Bank', emoji: '🏦' },
    { key: 'CARD', label: 'Card', emoji: '💳' },
    { key: 'OTHER', label: 'Other', emoji: '🧾' },
  ];

  constructor(props: SettleMemberModalProps) {
    super(props);
    this.state = this.buildInitialState(props.draft);
  }

  private buildInitialState(draft: SettlementDraft | null): SettleMemberModalState {
    const today = DateUtils.getTodayLocalIsoDate();
    if (!draft) {
      return {
        fromPersonId: '',
        toPersonId: '',
        amountText: '',
        method: 'UPI',
        dateText: today,
        isDatePickerOpen: false,
        notes: '',
        errorMessage: '',
        isSaving: false,
      };
    }
    const amtMajor = SplitwiseCalculationEngine.fromMinorUnits(draft.suggestedAmountMinor);
    return {
      fromPersonId: draft.fromPersonId,
      toPersonId: draft.toPersonId,
      amountText: amtMajor > 0 ? amtMajor.toFixed(draft.suggestedAmountMinor % 100 === 0 ? 0 : 2) : '',
      method: 'UPI',
      dateText: today,
      isDatePickerOpen: false,
      notes: '',
      errorMessage: '',
      isSaving: false,
    };
  }

  public componentDidUpdate(prevProps: SettleMemberModalProps): void {
    if (
      (this.props.visible && !prevProps.visible) ||
      this.props.draft?.fromPersonId !== prevProps.draft?.fromPersonId ||
      this.props.draft?.toPersonId !== prevProps.draft?.toPersonId ||
      this.props.draft?.suggestedAmountMinor !== prevProps.draft?.suggestedAmountMinor ||
      this.props.draft?.groupId !== prevProps.draft?.groupId
    ) {
      this.setState(this.buildInitialState(this.props.draft));
    }
  }

  private getPersonLabel(personId: string): string {
    const found = this.props.people.find((p) => p.id === personId);
    if (!found) return 'Member';
    return found.isCurrentUser ? `${found.avatarEmoji} ${found.name} (You)` : `${found.avatarEmoji} ${found.name}`;
  }

  private handleSwapDirection = (): void => {
    this.setState((prev) => ({
      fromPersonId: prev.toPersonId,
      toPersonId: prev.fromPersonId,
      errorMessage: '',
    }));
  };

  private handleSubmit = async (): Promise<void> => {
    const { draft } = this.props;
    if (!draft) return;
    const { fromPersonId, toPersonId, amountText, method, dateText, notes } = this.state;

    if (!fromPersonId || !toPersonId || fromPersonId === toPersonId) {
      this.setState({ errorMessage: 'Select two different people to record a settlement.' });
      return;
    }

    const trimmedDate = dateText.trim();
    if (!DateUtils.isValidIsoDate(trimmedDate)) {
      this.setState({ errorMessage: 'Please select a valid settlement date.' });
      return;
    }

    let amountMinor = 0;
    try {
      amountMinor = SplitwiseCalculationEngine.parseAmountStringToMinor(amountText);
      SplitwiseCalculationEngine.assertValidPositiveMinor(amountMinor, 'Settlement amount');
    } catch (err) {
      this.setState({
        errorMessage: err instanceof Error ? err.message : 'Enter a valid settlement amount.',
      });
      return;
    }

    this.setState({ isSaving: true, errorMessage: '' });
    try {
      await this.props.onConfirmSettle({
        groupId: draft.groupId,
        fromPersonId,
        toPersonId,
        amountMinor,
        method,
        date: trimmedDate,
        notes: notes.replace(/[\u0000-\u001F\u007F<>]/g, '').trim() || undefined,
      });
      this.setState({ isSaving: false });
      this.props.onClose();
    } catch (err) {
      this.setState({
        isSaving: false,
        errorMessage: err instanceof Error ? err.message : 'Unable to record settlement.',
      });
    }
  };

  public render(): React.ReactNode {
    const { visible, themeMode = 'light', currencySymbol, draft, group, onClose } = this.props;
    const {
      fromPersonId,
      toPersonId,
      amountText,
      method,
      dateText,
      isDatePickerOpen,
      notes,
      errorMessage,
      isSaving,
    } = this.state;
    const palette = AppTheme.getPalette(themeMode);

    if (!draft) return null;

    const fullAmountStr = SplitwiseCalculationEngine.formatMinorAmount(
      draft.suggestedAmountMinor,
      currencySymbol
    );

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
              <View>
                <Text style={[styles.title, { color: palette.textPrimary }]}>Record Settlement</Text>
                {group && (
                  <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
                    {group.emoji} {group.name}
                  </Text>
                )}
              </View>
              <TouchableOpacity
                onPress={onClose}
                style={[styles.closeBtn, { backgroundColor: palette.pillBackground }]}
              >
                <Text style={[styles.closeText, { color: palette.textSecondary }]}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {/* Transfer Flow Box */}
              <View
                style={[
                  styles.flowCard,
                  { backgroundColor: palette.inputBackground, borderColor: palette.borderLight },
                ]}
              >
                <View style={styles.flowPersonCol}>
                  <Text style={[styles.flowCaption, { color: palette.textMuted }]}>PAYER</Text>
                  <Text style={[styles.flowName, { color: palette.textPrimary }]} numberOfLines={1}>
                    {this.getPersonLabel(fromPersonId)}
                  </Text>
                </View>

                <TouchableOpacity
                  style={[styles.swapBtn, { backgroundColor: palette.pillBackground }]}
                  onPress={this.handleSwapDirection}
                >
                  <Text style={[styles.swapIcon, { color: palette.vehicleBlue }]}>⇄</Text>
                </TouchableOpacity>

                <View style={[styles.flowPersonCol, { alignItems: 'flex-end' }]}>
                  <Text style={[styles.flowCaption, { color: palette.textMuted }]}>RECEIVER</Text>
                  <Text style={[styles.flowName, { color: palette.textPrimary }]} numberOfLines={1}>
                    {this.getPersonLabel(toPersonId)}
                  </Text>
                </View>
              </View>

              {/* Amount Input */}
              <View style={styles.amountHeaderRow}>
                <Text style={[styles.label, { color: palette.textMuted }]}>
                  SETTLEMENT AMOUNT ({currencySymbol})
                </Text>
                {draft.suggestedAmountMinor > 0 && (
                  <TouchableOpacity
                    onPress={() => {
                      const amt = SplitwiseCalculationEngine.fromMinorUnits(draft.suggestedAmountMinor);
                      this.setState({
                        amountText: amt.toFixed(draft.suggestedAmountMinor % 100 === 0 ? 0 : 2),
                        errorMessage: '',
                      });
                    }}
                  >
                    <Text style={[styles.fullAmtLink, { color: palette.islamicGreen }]}>
                      Full: {fullAmountStr}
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
                value={amountText}
                onChangeText={(text) => this.setState({ amountText: text, errorMessage: '' })}
              />
              <Text style={[styles.helperText, { color: palette.textSecondary }]}>
                Edit the amount above to record a partial settlement, or keep full balance.
              </Text>

              {/* Method */}
              <Text style={[styles.label, { color: palette.textMuted }]}>PAYMENT METHOD</Text>
              <View style={styles.methodRow}>
                {SettleMemberModal.METHODS.map((m) => {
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

              {/* Settlement Date (Date-Only) */}
              <Text style={[styles.label, { color: palette.textMuted }]}>SETTLEMENT DATE</Text>
              <DatePickerField
                value={dateText}
                placeholder="Select settlement date"
                themeMode={themeMode}
                accessibilityLabel="Select settlement date"
                onPress={() => this.setState({ isDatePickerOpen: true })}
              />

              {/* Notes */}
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
                placeholder="e.g. Paid via GPay / Cash handed over"
                placeholderTextColor={palette.textMuted}
                value={notes}
                maxLength={120}
                onChangeText={(text) => this.setState({ notes: text })}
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
                  style={[styles.saveBtn, { backgroundColor: '#16A34A' }]}
                  onPress={this.handleSubmit}
                  disabled={isSaving}
                >
                  <Text style={styles.saveText}>
                    {isSaving ? 'Settling...' : '✓ Confirm Settle'}
                  </Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>

          <CalendarDatePickerOverlay
            visible={isDatePickerOpen}
            value={dateText}
            title="Settlement Date"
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
    padding: 22,
    maxHeight: '88%',
    borderWidth: 1,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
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
  flowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
  },
  flowPersonCol: {
    flex: 1,
  },
  flowCaption: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  flowName: {
    fontSize: 14,
    fontWeight: '700',
    marginTop: 3,
  },
  swapBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 10,
  },
  swapIcon: {
    fontSize: 18,
    fontWeight: '800',
  },
  amountHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 14,
    marginBottom: 6,
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginTop: 12,
    marginBottom: 6,
  },
  fullAmtLink: {
    fontSize: 12,
    fontWeight: '700',
  },
  amountInput: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 22,
    fontWeight: '800',
  },
  helperText: {
    fontSize: 11,
    marginTop: 5,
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
  input: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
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
    marginTop: 20,
    marginBottom: 10,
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
    flex: 1.5,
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
