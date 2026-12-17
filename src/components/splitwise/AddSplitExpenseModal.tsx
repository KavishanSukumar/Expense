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
  SplitMode,
  SplitExpenseCategory,
  SplitCategoryRegistry,
  SplitGroupModel,
  SplitPersonModel,
  SplitExpenseModel,
  SplitPayerEntry,
  SplitParticipantEntry,
  GroupLedgerResult,
} from '../../types/splitwise';
import { SplitwiseCalculationEngine } from '../../services/SplitwiseCalculationEngine';
import { DatePickerField } from '../DatePickerField';
import { CalendarDatePickerOverlay } from '../CalendarDatePickerOverlay';
import { DateUtils } from '../../utils/DateUtils';

type PayerSourceMode = 'SINGLE' | 'POOL' | 'MULTI';

interface AddSplitExpenseModalProps {
  visible: boolean;
  themeMode?: ThemeMode;
  currencySymbol: string;
  groups: SplitGroupModel[];
  people: SplitPersonModel[];
  groupLedgers?: Map<string, GroupLedgerResult>;
  defaultGroupId?: string | null;
  defaultPayFromPool?: boolean;
  editingExpense?: SplitExpenseModel | null;
  onClose: () => void;
  onSaveExpense: (expense: SplitExpenseModel, isEdit: boolean) => Promise<void>;
}

interface AddSplitExpenseModalState {
  selectedGroupId: string;
  title: string;
  amountText: string;
  category: SplitExpenseCategory;
  dateText: string;
  isDatePickerOpen: boolean;
  notes: string;
  payerSourceMode: PayerSourceMode;
  singlePayerId: string;
  multiPayerAmounts: Record<string, string>;
  splitMode: SplitMode;
  involvedIds: string[];
  shareInputs: Record<string, string>;
  errorMessage: string;
  isSaving: boolean;
}

export class AddSplitExpenseModal extends React.Component<
  AddSplitExpenseModalProps,
  AddSplitExpenseModalState
> {
  private static readonly SPLIT_MODES: Array<{ key: SplitMode; label: string }> = [
    { key: 'EQUAL', label: 'Equal' },
    { key: 'EXACT', label: 'Exact' },
    { key: 'PERCENTAGE', label: '%' },
    { key: 'SHARES', label: 'Shares' },
  ];

  constructor(props: AddSplitExpenseModalProps) {
    super(props);
    this.state = this.buildInitialState();
  }

  private getGroupById(groupId: string): SplitGroupModel | undefined {
    return this.props.groups.find((g) => g.id === groupId);
  }

  private getAvailablePoolMinorForGroup(groupId: string): number {
    const ledger = this.props.groupLedgers?.get(groupId);
    const currentRemaining = ledger ? ledger.poolSummary.remainingMinor : 0;
    const editing = this.props.editingExpense;
    if (editing && editing.groupId === groupId) {
      return currentRemaining + SplitwiseCalculationEngine.getExpensePoolAmountMinor(editing);
    }
    return currentRemaining;
  }

  private buildInitialState(): AddSplitExpenseModalState {
    const { editingExpense, defaultGroupId, defaultPayFromPool, groups } = this.props;
    const activeGroups = groups.filter((g) => !g.isArchived);
    const fallbackGroup = activeGroups[0] || groups[0];
    const targetGroupId =
      editingExpense?.groupId ||
      (defaultGroupId && groups.some((g) => g.id === defaultGroupId) ? defaultGroupId : fallbackGroup?.id || '');
    const targetGroup = this.getGroupById(targetGroupId);
    const memberIds = targetGroup ? [...targetGroup.memberIds] : ['me'];

    if (editingExpense) {
      const isMulti = editingExpense.payers.length > 1;
      const isSinglePool =
        editingExpense.payers.length === 1 &&
        SplitwiseCalculationEngine.isPoolPayer(editingExpense.payers[0].personId);
      const payerSourceMode: PayerSourceMode = isMulti ? 'MULTI' : isSinglePool ? 'POOL' : 'SINGLE';
      const multiMap: Record<string, string> = {};
      editingExpense.payers.forEach((p) => {
        const major = SplitwiseCalculationEngine.fromMinorUnits(p.amountMinor);
        multiMap[p.personId] = major.toFixed(p.amountMinor % 100 === 0 ? 0 : 2);
      });

      const shareMap: Record<string, string> = {};
      editingExpense.participants.forEach((p) => {
        if (editingExpense.splitMode === 'EXACT') {
          const major = SplitwiseCalculationEngine.fromMinorUnits(p.owedMinor);
          shareMap[p.personId] = major.toFixed(p.owedMinor % 100 === 0 ? 0 : 2);
        } else {
          shareMap[p.personId] = String(p.shareInput);
        }
      });

      const amtMajor = SplitwiseCalculationEngine.fromMinorUnits(editingExpense.totalAmountMinor);
      const firstPersonalPayer = editingExpense.payers.find(
        (p) => !SplitwiseCalculationEngine.isPoolPayer(p.personId)
      );
      return {
        selectedGroupId: editingExpense.groupId,
        title: editingExpense.title,
        amountText: amtMajor.toFixed(editingExpense.totalAmountMinor % 100 === 0 ? 0 : 2),
        category: editingExpense.category,
        dateText: editingExpense.date,
        isDatePickerOpen: false,
        notes: editingExpense.notes || '',
        payerSourceMode,
        singlePayerId: firstPersonalPayer?.personId || 'me',
        multiPayerAmounts: multiMap,
        splitMode: editingExpense.splitMode,
        involvedIds: editingExpense.participants.map((p) => p.personId),
        shareInputs: shareMap,
        errorMessage: '',
        isSaving: false,
      };
    }

    const defaultShares: Record<string, string> = {};
    memberIds.forEach((id) => {
      defaultShares[id] = '1';
    });

    const poolAvail = this.getAvailablePoolMinorForGroup(targetGroupId);
    const initialPayerMode: PayerSourceMode =
      defaultPayFromPool && poolAvail > 0 ? 'POOL' : 'SINGLE';

    return {
      selectedGroupId: targetGroupId,
      title: '',
      amountText: '',
      category: targetGroup?.type === 'DAILY' ? 'GROCERIES' : 'FOOD',
      dateText: DateUtils.getTodayLocalIsoDate(),
      isDatePickerOpen: false,
      notes: '',
      payerSourceMode: initialPayerMode,
      singlePayerId: 'me',
      multiPayerAmounts: {},
      splitMode: 'EQUAL',
      involvedIds: memberIds,
      shareInputs: defaultShares,
      errorMessage: '',
      isSaving: false,
    };
  }

  public componentDidUpdate(prevProps: AddSplitExpenseModalProps): void {
    if (
      (this.props.visible && !prevProps.visible) ||
      this.props.editingExpense?.id !== prevProps.editingExpense?.id ||
      this.props.defaultGroupId !== prevProps.defaultGroupId ||
      this.props.defaultPayFromPool !== prevProps.defaultPayFromPool
    ) {
      this.setState(this.buildInitialState());
    }
  }

  private handleSelectGroup = (groupId: string): void => {
    const group = this.getGroupById(groupId);
    const memberIds = group ? [...group.memberIds] : ['me'];
    const defaultShares: Record<string, string> = {};
    memberIds.forEach((id) => {
      defaultShares[id] = '1';
    });
    const poolAvail = this.getAvailablePoolMinorForGroup(groupId);
    this.setState({
      selectedGroupId: groupId,
      singlePayerId: memberIds.includes('me') ? 'me' : memberIds[0] || 'me',
      payerSourceMode: this.props.defaultPayFromPool && poolAvail > 0 ? 'POOL' : 'SINGLE',
      multiPayerAmounts: {},
      involvedIds: memberIds,
      splitMode: 'EQUAL',
      shareInputs: defaultShares,
      category: group?.type === 'DAILY' ? 'GROCERIES' : 'FOOD',
      errorMessage: '',
    });
  };

  private handleToggleInvolved = (personId: string): void => {
    this.setState((prev) => {
      const exists = prev.involvedIds.includes(personId);
      const nextIds = exists
        ? prev.involvedIds.filter((id) => id !== personId)
        : [...prev.involvedIds, personId];
      const nextShares = { ...prev.shareInputs };
      if (!exists && !nextShares[personId]) {
        nextShares[personId] = prev.splitMode === 'SHARES' ? '1' : '';
      }
      return { involvedIds: nextIds, shareInputs: nextShares, errorMessage: '' };
    });
  };

  private handleSelectAllInvolved = (selectAll: boolean): void => {
    const group = this.getGroupById(this.state.selectedGroupId);
    if (!group) return;
    this.setState({
      involvedIds: selectAll ? [...group.memberIds] : [],
      errorMessage: '',
    });
  };

  private handleChangeSplitMode = (mode: SplitMode): void => {
    const { involvedIds, amountText } = this.state;
    const nextShares: Record<string, string> = {};
    const count = Math.max(1, involvedIds.length);

    if (mode === 'SHARES') {
      involvedIds.forEach((id) => {
        nextShares[id] = '1';
      });
    } else if (mode === 'PERCENTAGE') {
      const baseBp = Math.floor(10000 / count);
      let rem = 10000 - baseBp * count;
      involvedIds.forEach((id) => {
        const bp = baseBp + (rem > 0 ? 1 : 0);
        if (rem > 0) rem -= 1;
        nextShares[id] = (bp / 100).toFixed(bp % 100 === 0 ? 0 : 2);
      });
    } else if (mode === 'EXACT') {
      try {
        const totalMinor = SplitwiseCalculationEngine.parseAmountStringToMinor(amountText);
        if (totalMinor > 0 && involvedIds.length > 0) {
          const equalEntries = SplitwiseCalculationEngine.computeParticipantShares(
            totalMinor,
            'EQUAL',
            involvedIds.map((personId) => ({ personId, shareInput: 1 }))
          );
          equalEntries.forEach((entry) => {
            const major = SplitwiseCalculationEngine.fromMinorUnits(entry.owedMinor);
            nextShares[entry.personId] = major.toFixed(entry.owedMinor % 100 === 0 ? 0 : 2);
          });
        }
      } catch {
        involvedIds.forEach((id) => {
          nextShares[id] = '';
        });
      }
    }

    this.setState({ splitMode: mode, shareInputs: nextShares, errorMessage: '' });
  };

  private getPersonName(personId: string): string {
    const found = this.props.people.find((p) => p.id === personId);
    if (!found) return 'Member';
    return found.isCurrentUser ? `${found.name} (You)` : found.name;
  }

  private getPersonEmoji(personId: string): string {
    return this.props.people.find((p) => p.id === personId)?.avatarEmoji || '🙂';
  }

  private computeLivePreview(): {
    totalMinor: number;
    previewEntries: SplitParticipantEntry[];
    previewError: string;
  } {
    const { amountText, splitMode, involvedIds, shareInputs } = this.state;
    if (!amountText.trim() || involvedIds.length === 0) {
      return { totalMinor: 0, previewEntries: [], previewError: '' };
    }
    try {
      const totalMinor = SplitwiseCalculationEngine.parseAmountStringToMinor(amountText);
      if (totalMinor <= 0) {
        return { totalMinor: 0, previewEntries: [], previewError: '' };
      }

      const inputs = involvedIds.map((personId) => {
        const raw = (shareInputs[personId] || '').trim();
        if (splitMode === 'EQUAL') {
          return { personId, shareInput: 1 };
        }
        if (splitMode === 'EXACT') {
          const minor = raw ? SplitwiseCalculationEngine.parseAmountStringToMinor(raw) : 0;
          return { personId, shareInput: minor };
        }
        const parsed = parseFloat(raw || '0');
        return { personId, shareInput: Number.isFinite(parsed) ? parsed : 0 };
      });

      const entries = SplitwiseCalculationEngine.computeParticipantShares(
        totalMinor,
        splitMode,
        inputs
      );
      return { totalMinor, previewEntries: entries, previewError: '' };
    } catch (err) {
      return {
        totalMinor: 0,
        previewEntries: [],
        previewError: err instanceof Error ? err.message : 'Check split values.',
      };
    }
  }

  private handleUseFullPoolAndPersonal = (): void => {
    const { selectedGroupId, amountText, singlePayerId } = this.state;
    const poolAvail = this.getAvailablePoolMinorForGroup(selectedGroupId);
    if (poolAvail <= 0) return;

    const poolMajor = SplitwiseCalculationEngine.fromMinorUnits(poolAvail);
    const nextMulti: Record<string, string> = {
      [SplitwiseCalculationEngine.POOL_PAYER_ID]: poolMajor.toFixed(poolAvail % 100 === 0 ? 0 : 2),
    };

    try {
      const totalMinor = SplitwiseCalculationEngine.parseAmountStringToMinor(amountText);
      const remainder = totalMinor - poolAvail;
      if (remainder > 0) {
        const remMajor = SplitwiseCalculationEngine.fromMinorUnits(remainder);
        nextMulti[singlePayerId || 'me'] = remMajor.toFixed(remainder % 100 === 0 ? 0 : 2);
      }
    } catch {
      // Leave personal remainder blank if total isn't entered yet
    }

    this.setState({
      payerSourceMode: 'MULTI',
      multiPayerAmounts: nextMulti,
      errorMessage: '',
    });
  };

  private handleSave = async (): Promise<void> => {
    const {
      selectedGroupId,
      title,
      amountText,
      category,
      dateText,
      notes,
      payerSourceMode,
      singlePayerId,
      multiPayerAmounts,
      splitMode,
      involvedIds,
      shareInputs,
    } = this.state;

    if (!selectedGroupId) {
      this.setState({ errorMessage: 'Please create or select a group first.' });
      return;
    }

    const cleanTitle = title.replace(/[\u0000-\u001F\u007F<>]/g, '').trim();
    if (!cleanTitle) {
      this.setState({ errorMessage: 'Please enter a title (e.g. Groceries, Dinner, Petrol).' });
      return;
    }

    let totalMinor = 0;
    try {
      totalMinor = SplitwiseCalculationEngine.parseAmountStringToMinor(amountText);
      SplitwiseCalculationEngine.assertValidPositiveMinor(totalMinor, 'Expense amount');
    } catch (err) {
      this.setState({ errorMessage: err instanceof Error ? err.message : 'Invalid amount.' });
      return;
    }

    if (involvedIds.length === 0) {
      this.setState({ errorMessage: 'Select at least one person involved in this expense.' });
      return;
    }

    // Validate Payers (Single Person, Group Pool, or Hybrid Multi-Payer)
    const availablePoolMinor = this.getAvailablePoolMinorForGroup(selectedGroupId);
    let payers: SplitPayerEntry[] = [];
    try {
      if (payerSourceMode === 'POOL') {
        SplitwiseCalculationEngine.validatePoolSpendCapacity(totalMinor, availablePoolMinor);
        payers = SplitwiseCalculationEngine.validatePayers(totalMinor, [
          new SplitPayerEntry(SplitwiseCalculationEngine.POOL_PAYER_ID, totalMinor),
        ]);
      } else if (payerSourceMode === 'SINGLE') {
        payers = SplitwiseCalculationEngine.validatePayers(totalMinor, [
          new SplitPayerEntry(singlePayerId, totalMinor),
        ]);
      } else {
        const group = this.getGroupById(selectedGroupId);
        const memberIds = group ? group.memberIds : ['me'];
        const rawPayers: SplitPayerEntry[] = [];

        const poolValStr = (multiPayerAmounts[SplitwiseCalculationEngine.POOL_PAYER_ID] || '').trim();
        if (poolValStr) {
          const poolMinor = SplitwiseCalculationEngine.parseAmountStringToMinor(poolValStr);
          if (poolMinor > 0) {
            SplitwiseCalculationEngine.validatePoolSpendCapacity(poolMinor, availablePoolMinor);
            rawPayers.push(
              new SplitPayerEntry(SplitwiseCalculationEngine.POOL_PAYER_ID, poolMinor)
            );
          }
        }

        for (const memberId of memberIds) {
          const valStr = (multiPayerAmounts[memberId] || '').trim();
          if (valStr) {
            const minor = SplitwiseCalculationEngine.parseAmountStringToMinor(valStr);
            if (minor > 0) {
              rawPayers.push(new SplitPayerEntry(memberId, minor));
            }
          }
        }
        payers = SplitwiseCalculationEngine.validatePayers(totalMinor, rawPayers);
      }
    } catch (err) {
      this.setState({ errorMessage: err instanceof Error ? err.message : 'Check payer amounts.' });
      return;
    }

    // Validate & Compute Participant Shares
    let participants: SplitParticipantEntry[] = [];
    try {
      const inputs = involvedIds.map((personId) => {
        const raw = (shareInputs[personId] || '').trim();
        if (splitMode === 'EQUAL') {
          return { personId, shareInput: 1 };
        }
        if (splitMode === 'EXACT') {
          const minor = raw ? SplitwiseCalculationEngine.parseAmountStringToMinor(raw) : 0;
          return { personId, shareInput: minor };
        }
        const parsed = parseFloat(raw || '0');
        return { personId, shareInput: Number.isFinite(parsed) ? parsed : 0 };
      });
      participants = SplitwiseCalculationEngine.computeParticipantShares(
        totalMinor,
        splitMode,
        inputs
      );
    } catch (err) {
      this.setState({ errorMessage: err instanceof Error ? err.message : 'Check split shares.' });
      return;
    }

    const trimmedDate = dateText.trim();
    if (!DateUtils.isValidIsoDate(trimmedDate)) {
      this.setState({ errorMessage: 'Please select a valid calendar date.' });
      return;
    }

    const editing = this.props.editingExpense;
    const expense = new SplitExpenseModel(
      editing ? editing.id : `sp-exp-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      selectedGroupId,
      cleanTitle,
      category,
      totalMinor,
      splitMode,
      payers,
      participants,
      trimmedDate,
      notes.replace(/[\u0000-\u001F\u007F<>]/g, '').trim() || undefined,
      editing ? editing.createdAt : new Date().toISOString(),
      new Date().toISOString()
    );

    this.setState({ isSaving: true, errorMessage: '' });
    try {
      await this.props.onSaveExpense(expense, Boolean(editing));
      this.setState({ isSaving: false });
      this.props.onClose();
    } catch (err) {
      this.setState({
        isSaving: false,
        errorMessage: err instanceof Error ? err.message : 'Unable to save expense.',
      });
    }
  };

  public render(): React.ReactNode {
    const { visible, themeMode = 'light', currencySymbol, groups, editingExpense, onClose } =
      this.props;
    const {
      selectedGroupId,
      title,
      amountText,
      category,
      dateText,
      isDatePickerOpen,
      notes,
      payerSourceMode,
      singlePayerId,
      multiPayerAmounts,
      splitMode,
      involvedIds,
      shareInputs,
      errorMessage,
      isSaving,
    } = this.state;

    const palette = AppTheme.getPalette(themeMode);
    const activeGroup = this.getGroupById(selectedGroupId);
    const memberIds = activeGroup ? activeGroup.memberIds : ['me'];
    const availablePoolMinor = this.getAvailablePoolMinorForGroup(selectedGroupId);
    const { totalMinor: previewTotalMinor, previewEntries, previewError } = this.computeLivePreview();
    const previewMap = new Map<string, number>();
    previewEntries.forEach((e) => previewMap.set(e.personId, e.owedMinor));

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
              <Text style={[styles.title, { color: palette.textPrimary }]}>
                {editingExpense ? 'Edit Split Expense' : 'Add Split Expense'}
              </Text>
              <TouchableOpacity
                onPress={onClose}
                style={[styles.closeBtn, { backgroundColor: palette.pillBackground }]}
              >
                <Text style={[styles.closeText, { color: palette.textSecondary }]}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {/* Group Selector */}
              {groups.length > 0 && !editingExpense && (
                <View>
                  <Text style={[styles.label, { color: palette.textMuted }]}>GROUP</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.horizontalPills}
                  >
                    {groups
                      .filter((g) => !g.isArchived || g.id === selectedGroupId)
                      .map((g) => {
                        const selected = g.id === selectedGroupId;
                        return (
                          <TouchableOpacity
                            key={g.id}
                            style={[
                              styles.groupPill,
                              {
                                backgroundColor: selected
                                  ? themeMode === 'dark'
                                    ? '#10B981'
                                    : palette.primaryNavy
                                  : palette.inputBackground,
                                borderColor: selected ? 'transparent' : palette.borderLight,
                              },
                            ]}
                            onPress={() => this.handleSelectGroup(g.id)}
                          >
                            <Text
                              style={[
                                styles.groupPillText,
                                { color: selected ? '#FFFFFF' : palette.textPrimary },
                              ]}
                            >
                              {g.emoji} {g.name}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                  </ScrollView>
                </View>
              )}

              {/* Title */}
              <Text style={[styles.label, { color: palette.textMuted }]}>DESCRIPTION</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: palette.inputBackground,
                    color: palette.textPrimary,
                    borderColor: palette.borderLight,
                  },
                ]}
                placeholder="e.g. Supermarket Groceries, Hotel Stay, Petrol"
                placeholderTextColor={palette.textMuted}
                value={title}
                maxLength={80}
                onChangeText={(text) => this.setState({ title: text, errorMessage: '' })}
              />

              {/* Amount + Date Row */}
              <View style={styles.twoColRow}>
                <View style={{ flex: 1.2 }}>
                  <Text style={[styles.label, { color: palette.textMuted }]}>
                    AMOUNT ({currencySymbol})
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
                    value={amountText}
                    onChangeText={(text) => this.setState({ amountText: text, errorMessage: '' })}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.label, { color: palette.textMuted }]}>DATE</Text>
                  <DatePickerField
                    value={dateText}
                    placeholder="Select date"
                    themeMode={themeMode}
                    compact
                    accessibilityLabel="Select split expense date"
                    onPress={() => this.setState({ isDatePickerOpen: true })}
                  />
                </View>
              </View>

              {/* Category Picker */}
              <Text style={[styles.label, { color: palette.textMuted }]}>CATEGORY</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.horizontalPills}
              >
                {SplitCategoryRegistry.CATEGORIES.map((cat) => {
                  const selected = category === cat.key;
                  return (
                    <TouchableOpacity
                      key={cat.key}
                      style={[
                        styles.catPill,
                        {
                          backgroundColor: selected ? `${cat.colorHex}22` : palette.inputBackground,
                          borderColor: selected ? cat.colorHex : palette.borderLight,
                        },
                      ]}
                      onPress={() => this.setState({ category: cat.key })}
                    >
                      <Text style={styles.catEmoji}>{cat.emoji}</Text>
                      <Text
                        style={[
                          styles.catText,
                          { color: selected ? cat.colorHex : palette.textSecondary },
                        ]}
                      >
                        {cat.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {/* Paid By Section (Single Person, Group Pool, or Hybrid Multi-Payer) */}
              <Text style={[styles.label, { color: palette.textMuted }]}>PAID BY</Text>
              <View style={[styles.modeTabBar, { backgroundColor: palette.pillBackground, marginBottom: 8 }]}>
                {(
                  [
                    { key: 'SINGLE', label: 'Person' },
                    { key: 'POOL', label: '🏦 Group Pool' },
                    { key: 'MULTI', label: 'Multi / Hybrid' },
                  ] as const
                ).map((tab) => {
                  const active = payerSourceMode === tab.key;
                  return (
                    <TouchableOpacity
                      key={tab.key}
                      style={[
                        styles.modeTabBtn,
                        active && {
                          backgroundColor:
                            tab.key === 'POOL'
                              ? palette.islamicGreen
                              : themeMode === 'dark'
                              ? '#10B981'
                              : palette.primaryNavy,
                        },
                      ]}
                      onPress={() => this.setState({ payerSourceMode: tab.key, errorMessage: '' })}
                    >
                      <Text
                        style={[
                          styles.modeTabText,
                          { color: active ? '#FFFFFF' : palette.textSecondary },
                        ]}
                      >
                        {tab.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {payerSourceMode === 'POOL' && (
                <View
                  style={[
                    styles.poolStatusBox,
                    {
                      backgroundColor:
                        availablePoolMinor > 0
                          ? themeMode === 'dark'
                            ? 'rgba(16, 185, 129, 0.16)'
                            : '#ECFDF5'
                          : themeMode === 'dark'
                          ? 'rgba(245, 158, 11, 0.16)'
                          : '#FFFBEB',
                      borderColor: availablePoolMinor > 0 ? '#10B981' : '#F59E0B',
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.poolStatusTitle,
                      { color: availablePoolMinor > 0 ? '#15803D' : '#B45309' },
                    ]}
                  >
                    🏦 Available Pool Balance:{' '}
                    {SplitwiseCalculationEngine.formatMinorAmount(
                      availablePoolMinor,
                      currencySymbol,
                      { forceDecimals: true }
                    )}
                  </Text>
                  <Text style={[styles.poolStatusSub, { color: palette.textSecondary }]}>
                    {availablePoolMinor <= 0
                      ? 'Collect money into the Group Pool first from the group\'s Pool tab.'
                      : previewTotalMinor > availablePoolMinor
                      ? 'Bill exceeds pool balance! Tap below to pay the rest personally.'
                      : 'This expense will be deducted directly from the collected Group Pool.'}
                  </Text>
                  {availablePoolMinor > 0 && previewTotalMinor > availablePoolMinor && (
                    <TouchableOpacity
                      style={[styles.hybridQuickBtn, { backgroundColor: palette.primaryNavy }]}
                      onPress={this.handleUseFullPoolAndPersonal}
                    >
                      <Text style={styles.hybridQuickBtnText}>
                        Use Full Pool (
                        {SplitwiseCalculationEngine.formatMinorAmount(
                          availablePoolMinor,
                          currencySymbol
                        )}
                        ) + Personal Remainder
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}

              {payerSourceMode === 'SINGLE' && (
                <View style={styles.wrapChips}>
                  {memberIds.map((memberId) => {
                    const selected = singlePayerId === memberId;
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
                        onPress={() => this.setState({ singlePayerId: memberId, errorMessage: '' })}
                      >
                        <Text style={[styles.personChipText, { color: palette.textPrimary }]}>
                          {this.getPersonEmoji(memberId)} {this.getPersonName(memberId)}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {payerSourceMode === 'MULTI' && (
                <View
                  style={[
                    styles.cardBox,
                    { backgroundColor: palette.inputBackground, borderColor: palette.borderLight },
                  ]}
                >
                  {/* Group Pool row inside Multi/Hybrid payer box */}
                  {availablePoolMinor > 0 && (
                    <View style={styles.inlineInputRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.inlinePersonName, { color: palette.islamicGreen }]}>
                          🏦 Group Pool
                        </Text>
                        <Text style={[styles.previewShareText, { color: palette.textMuted }]}>
                          Max available:{' '}
                          {SplitwiseCalculationEngine.formatMinorAmount(
                            availablePoolMinor,
                            currencySymbol
                          )}
                        </Text>
                      </View>
                      <TextInput
                        style={[
                          styles.smallNumInput,
                          {
                            backgroundColor: palette.cardBackground,
                            color: palette.textPrimary,
                            borderColor: palette.islamicGreen,
                          },
                        ]}
                        placeholder="0"
                        placeholderTextColor={palette.textMuted}
                        keyboardType="decimal-pad"
                        value={multiPayerAmounts[SplitwiseCalculationEngine.POOL_PAYER_ID] || ''}
                        onChangeText={(val) =>
                          this.setState((prev) => ({
                            multiPayerAmounts: {
                              ...prev.multiPayerAmounts,
                              [SplitwiseCalculationEngine.POOL_PAYER_ID]: val,
                            },
                            errorMessage: '',
                          }))
                        }
                      />
                    </View>
                  )}

                  {memberIds.map((memberId, idx) => (
                    <View
                      key={memberId}
                      style={[
                        styles.inlineInputRow,
                        (idx > 0 || availablePoolMinor > 0) && {
                          borderTopWidth: 1,
                          borderTopColor: palette.borderLight,
                        },
                      ]}
                    >
                      <Text style={[styles.inlinePersonName, { color: palette.textPrimary }]}>
                        {this.getPersonEmoji(memberId)} {this.getPersonName(memberId)}
                      </Text>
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
                        value={multiPayerAmounts[memberId] || ''}
                        onChangeText={(val) =>
                          this.setState((prev) => ({
                            multiPayerAmounts: { ...prev.multiPayerAmounts, [memberId]: val },
                            errorMessage: '',
                          }))
                        }
                      />
                    </View>
                  ))}
                </View>
              )}

              {/* Split Mode Tabs */}
              <Text style={[styles.label, { color: palette.textMuted }]}>SPLIT MODE</Text>
              <View style={[styles.modeTabBar, { backgroundColor: palette.pillBackground }]}>
                {AddSplitExpenseModal.SPLIT_MODES.map((m) => {
                  const active = splitMode === m.key;
                  return (
                    <TouchableOpacity
                      key={m.key}
                      style={[
                        styles.modeTabBtn,
                        active && {
                          backgroundColor: themeMode === 'dark' ? '#10B981' : palette.primaryNavy,
                        },
                      ]}
                      onPress={() => this.handleChangeSplitMode(m.key)}
                    >
                      <Text
                        style={[
                          styles.modeTabText,
                          { color: active ? '#FFFFFF' : palette.textSecondary },
                        ]}
                      >
                        {m.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Involved People Selection & Individual Split Inputs */}
              <View style={styles.sectionHeaderRow}>
                <Text style={[styles.label, { color: palette.textMuted }]}>
                  INVOLVED PEOPLE ({involvedIds.length}/{memberIds.length})
                </Text>
                <TouchableOpacity
                  onPress={() => this.handleSelectAllInvolved(involvedIds.length < memberIds.length)}
                >
                  <Text style={[styles.toggleLink, { color: palette.islamicGreen }]}>
                    {involvedIds.length < memberIds.length ? 'Select All' : 'Clear All'}
                  </Text>
                </TouchableOpacity>
              </View>

              <View
                style={[
                  styles.cardBox,
                  { backgroundColor: palette.inputBackground, borderColor: palette.borderLight },
                ]}
              >
                {memberIds.map((memberId, idx) => {
                  const isChecked = involvedIds.includes(memberId);
                  const calculatedMinor = previewMap.get(memberId);
                  return (
                    <View
                      key={memberId}
                      style={[
                        styles.inlineInputRow,
                        idx > 0 && { borderTopWidth: 1, borderTopColor: palette.borderLight },
                      ]}
                    >
                      <TouchableOpacity
                        style={styles.checkboxLeft}
                        onPress={() => this.handleToggleInvolved(memberId)}
                        activeOpacity={0.7}
                      >
                        <View
                          style={[
                            styles.checkbox,
                            {
                              borderColor: isChecked ? palette.islamicGreen : palette.textMuted,
                              backgroundColor: isChecked ? palette.islamicGreen : 'transparent',
                            },
                          ]}
                        >
                          {isChecked && <Text style={styles.checkTick}>✓</Text>}
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.inlinePersonName, { color: palette.textPrimary }]}>
                            {this.getPersonEmoji(memberId)} {this.getPersonName(memberId)}
                          </Text>
                          {isChecked && calculatedMinor !== undefined && (
                            <Text style={[styles.previewShareText, { color: palette.islamicGreen }]}>
                              Share:{' '}
                              {SplitwiseCalculationEngine.formatMinorAmount(
                                calculatedMinor,
                                currencySymbol,
                                { forceDecimals: true }
                              )}
                            </Text>
                          )}
                        </View>
                      </TouchableOpacity>

                      {isChecked && splitMode !== 'EQUAL' && (
                        <View style={styles.shareInputWrap}>
                          <TextInput
                            style={[
                              styles.smallNumInput,
                              {
                                backgroundColor: palette.cardBackground,
                                color: palette.textPrimary,
                                borderColor: palette.borderLight,
                              },
                            ]}
                            placeholder={
                              splitMode === 'PERCENTAGE'
                                ? '%'
                                : splitMode === 'SHARES'
                                ? '1'
                                : '0.00'
                            }
                            placeholderTextColor={palette.textMuted}
                            keyboardType="decimal-pad"
                            value={shareInputs[memberId] || ''}
                            onChangeText={(val) =>
                              this.setState((prev) => ({
                                shareInputs: { ...prev.shareInputs, [memberId]: val },
                                errorMessage: '',
                              }))
                            }
                          />
                          <Text style={[styles.unitSuffix, { color: palette.textMuted }]}>
                            {splitMode === 'PERCENTAGE'
                              ? '%'
                              : splitMode === 'SHARES'
                              ? 'x'
                              : currencySymbol}
                          </Text>
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>

              {previewError ? <Text style={styles.warningText}>{previewError}</Text> : null}

              {/* Notes */}
              <Text style={[styles.label, { color: palette.textMuted }]}>NOTES (OPTIONAL)</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: palette.inputBackground,
                    color: palette.textPrimary,
                    borderColor: palette.borderLight,
                  },
                ]}
                placeholder="e.g. Excluded Priya because she didn't eat pizza"
                placeholderTextColor={palette.textMuted}
                value={notes}
                maxLength={160}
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
                  style={[
                    styles.saveBtn,
                    { backgroundColor: themeMode === 'dark' ? '#10B981' : palette.primaryNavy },
                  ]}
                  onPress={this.handleSave}
                  disabled={isSaving}
                >
                  <Text style={styles.saveText}>
                    {isSaving ? 'Saving...' : editingExpense ? 'Update Expense' : 'Save Split'}
                  </Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>

          <CalendarDatePickerOverlay
            visible={isDatePickerOpen}
            value={dateText}
            title="Expense Date"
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
    marginBottom: 8,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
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
  label: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginTop: 12,
    marginBottom: 6,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    marginBottom: 6,
  },
  toggleLink: {
    fontSize: 12,
    fontWeight: '700',
  },
  horizontalPills: {
    gap: 8,
    paddingVertical: 2,
  },
  groupPill: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1,
  },
  groupPillText: {
    fontSize: 13,
    fontWeight: '700',
  },
  catPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1.2,
  },
  catEmoji: {
    fontSize: 14,
  },
  catText: {
    fontSize: 12,
    fontWeight: '700',
  },
  input: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    fontWeight: '500',
  },
  amountInput: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 19,
    fontWeight: '800',
    height: 48,
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 10,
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
  modeTabBar: {
    flexDirection: 'row',
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  modeTabBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 11,
    alignItems: 'center',
  },
  modeTabText: {
    fontSize: 12,
    fontWeight: '700',
  },
  cardBox: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  inlineInputRow: {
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
  inlinePersonName: {
    fontSize: 13,
    fontWeight: '600',
  },
  previewShareText: {
    fontSize: 11,
    fontWeight: '700',
    marginTop: 2,
  },
  shareInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  smallNumInput: {
    width: 78,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'right',
  },
  unitSuffix: {
    fontSize: 12,
    fontWeight: '700',
    minWidth: 16,
  },
  warningText: {
    color: '#D97706',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 8,
  },
  poolStatusBox: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
  },
  poolStatusTitle: {
    fontSize: 13,
    fontWeight: '800',
  },
  poolStatusSub: {
    fontSize: 11,
    marginTop: 3,
    lineHeight: 16,
  },
  hybridQuickBtn: {
    marginTop: 10,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  hybridQuickBtnText: {
    color: '#FFFFFF',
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
    marginBottom: 14,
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
