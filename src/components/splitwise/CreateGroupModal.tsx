import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Switch,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { AppTheme, ThemeMode } from '../../theme/AppTheme';
import { SplitGroupModel, SplitGroupType, SplitPersonModel } from '../../types/splitwise';
import { DatePickerField } from '../DatePickerField';
import { CalendarDatePickerOverlay } from '../CalendarDatePickerOverlay';
import { DateUtils } from '../../utils/DateUtils';

interface CreateGroupModalProps {
  visible: boolean;
  themeMode?: ThemeMode;
  people: SplitPersonModel[];
  editingGroup?: SplitGroupModel | null;
  onClose: () => void;
  onQuickAddPerson: (name: string) => Promise<SplitPersonModel>;
  onSaveGroup: (params: {
    id?: string;
    name: string;
    type: SplitGroupType;
    emoji: string;
    description?: string;
    memberIds: string[];
    simplifyDebts: boolean;
    startDate?: string;
    endDate?: string;
  }) => Promise<void>;
}

interface CreateGroupModalState {
  name: string;
  type: SplitGroupType;
  emoji: string;
  description: string;
  selectedMemberIds: string[];
  simplifyDebts: boolean;
  startDate: string;
  endDate: string;
  activeDateField: 'START' | 'END' | null;
  quickPersonName: string;
  errorMessage: string;
  isSaving: boolean;
}

export class CreateGroupModal extends React.Component<CreateGroupModalProps, CreateGroupModalState> {
  private static readonly TRIP_EMOJIS = ['✈️', '🏖️', '🏔️', '🚗', '🏕️', '🚢', '🎉', '🌍'];
  private static readonly DAILY_EMOJIS = ['🛒', '🏠', '🍕', '☕', '⚡', '🍽️', '🏢', '🤝'];

  constructor(props: CreateGroupModalProps) {
    super(props);
    this.state = this.buildInitialState(props.editingGroup);
  }

  private buildInitialState(editing?: SplitGroupModel | null): CreateGroupModalState {
    const today = DateUtils.getTodayLocalIsoDate();
    if (editing) {
      return {
        name: editing.name,
        type: editing.type,
        emoji: editing.emoji,
        description: editing.description || '',
        selectedMemberIds: [...editing.memberIds],
        simplifyDebts: editing.simplifyDebts,
        startDate: editing.startDate || '',
        endDate: editing.endDate || '',
        activeDateField: null,
        quickPersonName: '',
        errorMessage: '',
        isSaving: false,
      };
    }
    return {
      name: '',
      type: 'TRIP',
      emoji: '✈️',
      description: '',
      selectedMemberIds: ['me'],
      simplifyDebts: true,
      startDate: today,
      endDate: '',
      activeDateField: null,
      quickPersonName: '',
      errorMessage: '',
      isSaving: false,
    };
  }

  public componentDidUpdate(prevProps: CreateGroupModalProps): void {
    if (
      (this.props.visible && !prevProps.visible) ||
      this.props.editingGroup?.id !== prevProps.editingGroup?.id
    ) {
      this.setState(this.buildInitialState(this.props.editingGroup));
    }
  }

  private handleSelectType = (type: SplitGroupType): void => {
    const defaultEmoji = type === 'TRIP' ? '✈️' : '🛒';
    this.setState({
      type,
      emoji: defaultEmoji,
      startDate: type === 'TRIP' ? this.state.startDate || DateUtils.getTodayLocalIsoDate() : '',
      endDate: type === 'TRIP' ? this.state.endDate : '',
      activeDateField: null,
    });
  };

  private handleSelectCalendarDate = (isoDate: string): void => {
    const { activeDateField, endDate } = this.state;
    if (activeDateField === 'START') {
      const shouldClearEnd =
        Boolean(endDate) &&
        DateUtils.isValidIsoDate(endDate) &&
        DateUtils.compareIsoDates(isoDate, endDate) > 0;
      this.setState({
        startDate: isoDate,
        endDate: shouldClearEnd ? '' : endDate,
        errorMessage: '',
      });
    } else if (activeDateField === 'END') {
      this.setState({ endDate: isoDate, errorMessage: '' });
    }
  };

  private handleClearCalendarDate = (): void => {
    if (this.state.activeDateField === 'START') {
      this.setState({ startDate: '', errorMessage: '' });
    } else if (this.state.activeDateField === 'END') {
      this.setState({ endDate: '', errorMessage: '' });
    }
  };

  private toggleMember = (personId: string): void => {
    if (personId === 'me') return; // Current user is always in the group
    this.setState((prev) => {
      const exists = prev.selectedMemberIds.includes(personId);
      return {
        selectedMemberIds: exists
          ? prev.selectedMemberIds.filter((id) => id !== personId)
          : [...prev.selectedMemberIds, personId],
      };
    });
  };

  private handleQuickAddPerson = async (): Promise<void> => {
    const clean = this.state.quickPersonName.replace(/[\u0000-\u001F\u007F<>]/g, '').trim();
    if (!clean) return;
    try {
      const created = await this.props.onQuickAddPerson(clean);
      this.setState((prev) => ({
        quickPersonName: '',
        selectedMemberIds: Array.from(new Set([...prev.selectedMemberIds, created.id])),
        errorMessage: '',
      }));
    } catch (err) {
      this.setState({
        errorMessage: err instanceof Error ? err.message : 'Unable to add person.',
      });
    }
  };

  private handleSave = async (): Promise<void> => {
    const {
      name,
      type,
      emoji,
      description,
      selectedMemberIds,
      simplifyDebts,
      startDate,
      endDate,
    } = this.state;

    const cleanName = name.replace(/[\u0000-\u001F\u007F<>]/g, '').trim();
    if (!cleanName) {
      this.setState({ errorMessage: 'Please enter a group name (e.g. Goa Trip or Flat Groceries).' });
      return;
    }

    const cleanStart = type === 'TRIP' ? startDate.trim() : '';
    const cleanEnd = type === 'TRIP' ? endDate.trim() : '';
    if (cleanStart && !DateUtils.isValidIsoDate(cleanStart)) {
      this.setState({ errorMessage: 'Please select a valid start date.' });
      return;
    }
    if (cleanEnd && !DateUtils.isValidIsoDate(cleanEnd)) {
      this.setState({ errorMessage: 'Please select a valid end date.' });
      return;
    }
    if (cleanStart && cleanEnd && DateUtils.compareIsoDates(cleanEnd, cleanStart) < 0) {
      this.setState({ errorMessage: 'End date cannot be earlier than start date.' });
      return;
    }

    this.setState({ isSaving: true, errorMessage: '' });
    try {
      await this.props.onSaveGroup({
        id: this.props.editingGroup?.id,
        name: cleanName,
        type,
        emoji,
        description: description.replace(/[\u0000-\u001F\u007F<>]/g, '').trim() || undefined,
        memberIds: Array.from(new Set(['me', ...selectedMemberIds])),
        simplifyDebts,
        startDate: cleanStart || undefined,
        endDate: cleanEnd || undefined,
      });
      this.setState({ isSaving: false });
      this.props.onClose();
    } catch (err) {
      this.setState({
        isSaving: false,
        errorMessage: err instanceof Error ? err.message : 'Unable to save group.',
      });
    }
  };

  public render(): React.ReactNode {
    const { visible, themeMode = 'light', people, editingGroup, onClose } = this.props;
    const {
      name,
      type,
      emoji,
      description,
      selectedMemberIds,
      simplifyDebts,
      startDate,
      endDate,
      activeDateField,
      quickPersonName,
      errorMessage,
      isSaving,
    } = this.state;

    const palette = AppTheme.getPalette(themeMode);
    const emojiOptions = type === 'TRIP' ? CreateGroupModal.TRIP_EMOJIS : CreateGroupModal.DAILY_EMOJIS;
    const otherPeople = people.filter((p) => !p.isCurrentUser);

    return (
      <Modal
        visible={visible}
        animationType="slide"
        transparent
        onRequestClose={() => {
          if (activeDateField !== null) {
            this.setState({ activeDateField: null });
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
                {editingGroup ? 'Edit Group' : 'Create Split Group'}
              </Text>
              <TouchableOpacity
                onPress={onClose}
                style={[styles.closeBtn, { backgroundColor: palette.pillBackground }]}
              >
                <Text style={[styles.closeText, { color: palette.textSecondary }]}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {/* Group Type Switcher */}
              <Text style={[styles.label, { color: palette.textMuted }]}>GROUP TYPE</Text>
              <View style={styles.typeRow}>
                <TouchableOpacity
                  style={[
                    styles.typeCard,
                    {
                      backgroundColor: palette.inputBackground,
                      borderColor: type === 'TRIP' ? palette.vehicleBlue : palette.borderLight,
                    },
                    type === 'TRIP' && styles.typeCardActiveBlue,
                  ]}
                  onPress={() => this.handleSelectType('TRIP')}
                >
                  <Text style={styles.typeEmoji}>✈️</Text>
                  <Text style={[styles.typeTitle, { color: palette.textPrimary }]}>Trip / Event</Text>
                  <Text style={[styles.typeSub, { color: palette.textSecondary }]}>
                    Vacations, outings & occasions
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.typeCard,
                    {
                      backgroundColor: palette.inputBackground,
                      borderColor: type === 'DAILY' ? palette.islamicGreen : palette.borderLight,
                    },
                    type === 'DAILY' && styles.typeCardActiveGreen,
                  ]}
                  onPress={() => this.handleSelectType('DAILY')}
                >
                  <Text style={styles.typeEmoji}>🛒</Text>
                  <Text style={[styles.typeTitle, { color: palette.textPrimary }]}>Daily Shared</Text>
                  <Text style={[styles.typeSub, { color: palette.textSecondary }]}>
                    Groceries, flatmates & routine
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Emoji Picker */}
              <Text style={[styles.label, { color: palette.textMuted }]}>ICON</Text>
              <View style={styles.emojiRow}>
                {emojiOptions.map((item) => {
                  const active = emoji === item;
                  return (
                    <TouchableOpacity
                      key={item}
                      style={[
                        styles.emojiBtn,
                        {
                          backgroundColor: palette.inputBackground,
                          borderColor: active ? palette.islamicGreen : palette.borderLight,
                        },
                      ]}
                      onPress={() => this.setState({ emoji: item })}
                    >
                      <Text style={styles.emojiChar}>{item}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Group Name */}
              <Text style={[styles.label, { color: palette.textMuted }]}>GROUP NAME</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: palette.inputBackground,
                    color: palette.textPrimary,
                    borderColor: palette.borderLight,
                  },
                ]}
                placeholder={type === 'TRIP' ? 'e.g. Goa Trip 2026' : 'e.g. Flat 302 Groceries'}
                placeholderTextColor={palette.textMuted}
                value={name}
                maxLength={60}
                onChangeText={(text) => this.setState({ name: text, errorMessage: '' })}
              />

              {/* Description */}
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
                placeholder="e.g. Shared supermarket & weekend bills"
                placeholderTextColor={palette.textMuted}
                value={description}
                maxLength={120}
                onChangeText={(text) => this.setState({ description: text })}
              />

              {/* Optional Trip Dates */}
              {type === 'TRIP' && (
                <View style={styles.dateRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.label, { color: palette.textMuted }]}>START DATE</Text>
                    <DatePickerField
                      value={startDate}
                      placeholder="Start date"
                      themeMode={themeMode}
                      compact
                      allowClear
                      accessibilityLabel="Select trip start date"
                      onPress={() => this.setState({ activeDateField: 'START' })}
                      onClear={() => this.setState({ startDate: '', errorMessage: '' })}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.label, { color: palette.textMuted }]}>END DATE (OPT)</Text>
                    <DatePickerField
                      value={endDate}
                      placeholder="Optional"
                      themeMode={themeMode}
                      compact
                      allowClear
                      accessibilityLabel="Select trip end date"
                      onPress={() => this.setState({ activeDateField: 'END' })}
                      onClear={() => this.setState({ endDate: '', errorMessage: '' })}
                    />
                  </View>
                </View>
              )}

              {/* Members Picker (only for new group; existing group manages members in Members tab too) */}
              {!editingGroup && (
                <View>
                  <Text style={[styles.label, { color: palette.textMuted }]}>
                    MEMBERS ({selectedMemberIds.length} SELECTED)
                  </Text>

                  {/* Quick Inline Add Person */}
                  <View style={styles.quickAddRow}>
                    <TextInput
                      style={[
                        styles.quickAddInput,
                        {
                          backgroundColor: palette.inputBackground,
                          color: palette.textPrimary,
                          borderColor: palette.borderLight,
                        },
                      ]}
                      placeholder="Quick add friend name..."
                      placeholderTextColor={palette.textMuted}
                      value={quickPersonName}
                      maxLength={50}
                      onChangeText={(text) => this.setState({ quickPersonName: text })}
                      onSubmitEditing={this.handleQuickAddPerson}
                    />
                    <TouchableOpacity
                      style={[styles.quickAddBtn, { backgroundColor: palette.islamicGreen }]}
                      onPress={this.handleQuickAddPerson}
                    >
                      <Text style={styles.quickAddBtnText}>+ Add</Text>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.memberChipsWrap}>
                    {/* Current user always included */}
                    <View
                      style={[
                        styles.memberChip,
                        { backgroundColor: palette.pillBackground, borderColor: palette.islamicGreen },
                      ]}
                    >
                      <Text style={[styles.memberChipText, { color: palette.textPrimary }]}>
                        ✓ You (Owner)
                      </Text>
                    </View>

                    {otherPeople.map((person) => {
                      const isSelected = selectedMemberIds.includes(person.id);
                      return (
                        <TouchableOpacity
                          key={person.id}
                          style={[
                            styles.memberChip,
                            {
                              backgroundColor: isSelected
                                ? themeMode === 'dark'
                                  ? 'rgba(16, 185, 129, 0.22)'
                                  : '#ECFDF5'
                                : palette.inputBackground,
                              borderColor: isSelected ? palette.islamicGreen : palette.borderLight,
                            },
                          ]}
                          onPress={() => this.toggleMember(person.id)}
                        >
                          <Text style={[styles.memberChipText, { color: palette.textPrimary }]}>
                            {isSelected ? '✓ ' : ''}
                            {person.avatarEmoji} {person.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              )}

              {/* Simplify Group Debts Toggle */}
              <View
                style={[
                  styles.switchRow,
                  { backgroundColor: palette.inputBackground, borderColor: palette.borderLight },
                ]}
              >
                <View style={{ flex: 1, paddingRight: 12 }}>
                  <Text style={[styles.switchTitle, { color: palette.textPrimary }]}>
                    Simplify Group Debts
                  </Text>
                  <Text style={[styles.switchSub, { color: palette.textSecondary }]}>
                    Automatically minimize the number of repayments between members.
                  </Text>
                </View>
                <Switch
                  value={simplifyDebts}
                  onValueChange={(val) => this.setState({ simplifyDebts: val })}
                  trackColor={{ false: palette.borderLight, true: palette.islamicGreen }}
                  thumbColor="#FFFFFF"
                />
              </View>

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
                    {isSaving ? 'Saving...' : editingGroup ? 'Update Group' : 'Create Group'}
                  </Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>

          <CalendarDatePickerOverlay
            visible={activeDateField !== null}
            value={activeDateField === 'END' ? endDate : startDate}
            title={activeDateField === 'END' ? 'Trip End Date' : 'Trip Start Date'}
            themeMode={themeMode}
            minDate={activeDateField === 'END' && startDate ? startDate : undefined}
            allowClear
            presets={activeDateField === 'END' ? ['TODAY', 'PLUS_7_DAYS'] : ['TODAY', 'PLUS_7_DAYS']}
            onSelectDate={this.handleSelectCalendarDate}
            onClear={this.handleClearCalendarDate}
            onClose={() => this.setState({ activeDateField: null })}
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
    maxHeight: '90%',
    borderWidth: 1,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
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
  typeRow: {
    flexDirection: 'row',
    gap: 10,
  },
  typeCard: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 12,
  },
  typeCardActiveBlue: {
    borderWidth: 2,
  },
  typeCardActiveGreen: {
    borderWidth: 2,
  },
  typeEmoji: {
    fontSize: 22,
    marginBottom: 4,
  },
  typeTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  typeSub: {
    fontSize: 11,
    marginTop: 2,
  },
  emojiRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  emojiBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiChar: {
    fontSize: 20,
  },
  input: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    fontWeight: '500',
  },
  dateRow: {
    flexDirection: 'row',
    gap: 10,
  },
  quickAddRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  quickAddInput: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
  },
  quickAddBtn: {
    borderRadius: 12,
    paddingHorizontal: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  quickAddBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  memberChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  memberChip: {
    borderRadius: 20,
    borderWidth: 1.2,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  memberChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    marginTop: 14,
  },
  switchTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  switchSub: {
    fontSize: 11,
    marginTop: 2,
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
    flex: 1.4,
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
