import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Alert,
} from 'react-native';
import { AppTheme, ThemeMode } from '../theme/AppTheme';
import { BorrowingModel, BorrowingType, WalletModel } from '../types';
import { SwipeableRow } from './SwipeableRow';
import { DatePickerField } from './DatePickerField';
import { CalendarDatePickerOverlay } from './CalendarDatePickerOverlay';
import { DateUtils } from '../utils/DateUtils';

interface BorrowingsModalProps {
  visible: boolean;
  borrowings: BorrowingModel[];
  wallets: WalletModel[];
  currencySymbol?: string;
  themeMode?: ThemeMode;
  onClose: () => void;
  onAddBorrowing: (item: BorrowingModel) => Promise<void>;
  onUpdateBorrowing: (item: BorrowingModel) => Promise<void>;
  onDeleteBorrowing: (id: string) => Promise<void>;
  onSettleBorrowing: (id: string, walletId: string) => Promise<void>;
}

interface BorrowingsModalState {
  activeTab: 'ALL' | 'BORROWED' | 'LENT';
  isAdding: boolean;
  isSwiping: boolean;
  editingId?: string;
  personName: string;
  amountText: string;
  borrowingType: BorrowingType;
  estimatedDateText: string;
  isDatePickerOpen: boolean;
  notes: string;
  notificationEnabled: boolean;
  errorMessage: string;
  settlingItem: BorrowingModel | null;
  selectedSettlementWalletId: string;
  settleError: string;
}

export class BorrowingsModal extends React.Component<
  BorrowingsModalProps,
  BorrowingsModalState
> {
  constructor(props: BorrowingsModalProps) {
    super(props);
    const defaultDate = DateUtils.getOffsetLocalIsoDate(7);

    this.state = {
      activeTab: 'ALL',
      isAdding: false,
      isSwiping: false,
      editingId: undefined,
      personName: '',
      amountText: '',
      borrowingType: 'BORROWED',
      estimatedDateText: defaultDate,
      isDatePickerOpen: false,
      notes: '',
      notificationEnabled: true,
      errorMessage: '',
      settlingItem: null,
      selectedSettlementWalletId: '',
      settleError: '',
    };
  }

  private sanitizeInput(raw: string): string {
    return raw.replace(/[\u0000-\u001F\u007F<>]/g, '').trim();
  }

  private parseStrictIsoDate(dateText: string): string | null {
    return DateUtils.isoDateToUtcMidnightIso(dateText);
  }

  private handleOpenAdd = (): void => {
    const defaultDate = DateUtils.getOffsetLocalIsoDate(7);
    this.setState({
      isAdding: true,
      isSwiping: false,
      editingId: undefined,
      personName: '',
      amountText: '',
      borrowingType: 'BORROWED',
      estimatedDateText: defaultDate,
      isDatePickerOpen: false,
      notes: '',
      notificationEnabled: true,
      errorMessage: '',
    });
  };

  private handleStartEdit = (item: BorrowingModel): void => {
    const dateFormatted = DateUtils.extractIsoDateFromRecord(item.estimatedPaymentDate);
    this.setState({
      isAdding: true,
      isSwiping: false,
      editingId: item.id,
      personName: item.personName,
      amountText: item.amount.toString(),
      borrowingType: item.type,
      estimatedDateText: dateFormatted,
      isDatePickerOpen: false,
      notes: item.notes || '',
      notificationEnabled: item.notificationEnabled,
      errorMessage: '',
    });
  };

  private handleSave = async (): Promise<void> => {
    const {
      editingId,
      personName,
      amountText,
      borrowingType,
      estimatedDateText,
      notes,
      notificationEnabled,
    } = this.state;

    const cleanName = this.sanitizeInput(personName);
    const cleanNotes = this.sanitizeInput(notes);
    const amountNum = parseFloat(amountText);

    const currency = this.props.currencySymbol || '₹';
    if (!cleanName) {
      this.setState({ errorMessage: 'Please enter a person/party name.' });
      return;
    }
    if (!Number.isFinite(amountNum) || amountNum <= 0 || amountNum > 100000000) {
      this.setState({ errorMessage: `Please enter a valid amount greater than ${currency}0.` });
      return;
    }

    const isoDate = this.parseStrictIsoDate(estimatedDateText);
    if (!isoDate) {
      this.setState({ errorMessage: 'Please select a valid return date.' });
      return;
    }

    if (editingId) {
      const existing = this.props.borrowings.find((b) => b.id === editingId);
      const updated = new BorrowingModel(
        editingId,
        cleanName,
        Math.round(amountNum * 100) / 100,
        borrowingType,
        isoDate,
        cleanNotes || undefined,
        existing ? existing.isSettled : false,
        existing ? existing.settledDate : undefined,
        existing ? existing.createdAt : new Date().toISOString(),
        notificationEnabled,
        existing ? existing.settledWalletId : undefined
      );
      await this.props.onUpdateBorrowing(updated);
    } else {
      const newItem = new BorrowingModel(
        'due-' + Date.now(),
        cleanName,
        Math.round(amountNum * 100) / 100,
        borrowingType,
        isoDate,
        cleanNotes || undefined,
        false,
        undefined,
        new Date().toISOString(),
        notificationEnabled
      );
      await this.props.onAddBorrowing(newItem);
    }

    this.setState({
      isAdding: false,
      isDatePickerOpen: false,
      editingId: undefined,
      personName: '',
      amountText: '',
      notes: '',
      errorMessage: '',
    });
  };

  private getSettlementEligibleWallets(): WalletModel[] {
    return this.props.wallets;
  }

  private getWalletTypeLabel(type: WalletModel['type']): string {
    if (type === 'CASH_ACCOUNT') return 'Cash';
    if (type === 'SAVINGS_ACCOUNT') return 'Bank Account';
    if (type === 'CREDIT_CARD') return 'Credit Card';
    if (type === 'DIGITAL_WALLET') return 'Digital Wallet';
    return 'Account';
  }

  private handleSettleDue = (item: BorrowingModel): void => {
    if (item.isSettled) return;
    const eligibleWallets = this.getSettlementEligibleWallets();
    const defaultWallet =
      eligibleWallets.find((w) => w.isPrimary) || eligibleWallets[0];

    this.setState({
      settlingItem: item,
      selectedSettlementWalletId: defaultWallet ? defaultWallet.id : '',
      settleError: eligibleWallets.length === 0
        ? 'No bank account or cash wallet available.'
        : '',
    });
  };

  private handleConfirmSettle = async (): Promise<void> => {
    const { settlingItem, selectedSettlementWalletId } = this.state;
    if (!settlingItem) return;

    if (!selectedSettlementWalletId) {
      this.setState({ settleError: 'Please select a bank account or cash wallet.' });
      return;
    }

    const eligibleWallets = this.getSettlementEligibleWallets();
    const chosenWallet = eligibleWallets.find((w) => w.id === selectedSettlementWalletId);
    if (!chosenWallet) {
      this.setState({ settleError: 'Selected account is not valid.' });
      return;
    }

    if (settlingItem.type === 'BORROWED' && chosenWallet.balance < settlingItem.amount) {
      const currency = this.props.currencySymbol || '₹';
      this.setState({
        settleError: `Insufficient balance in ${chosenWallet.name} (${currency}${chosenWallet.balance.toLocaleString('en-IN')}).`,
      });
      return;
    }

    try {
      await this.props.onSettleBorrowing(settlingItem.id, selectedSettlementWalletId);
      this.setState({
        settlingItem: null,
        selectedSettlementWalletId: '',
        settleError: '',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to settle due.';
      this.setState({ settleError: message });
    }
  };

  public render(): React.ReactNode {
    const { visible, borrowings, currencySymbol = '₹', themeMode = 'light', onClose, onDeleteBorrowing } = this.props;
    const {
      activeTab,
      isAdding,
      isSwiping,
      editingId,
      personName,
      amountText,
      borrowingType,
      estimatedDateText,
      isDatePickerOpen,
      notes,
      notificationEnabled,
      errorMessage,
      settlingItem,
      selectedSettlementWalletId,
      settleError,
    } = this.state;

    const eligibleWallets = this.getSettlementEligibleWallets();

    const palette = AppTheme.getPalette(themeMode);

    const filtered = borrowings.filter((b) => {
      if (activeTab === 'BORROWED') return b.type === 'BORROWED';
      if (activeTab === 'LENT') return b.type === 'LENT';
      return true;
    });

    const totalToReturn = borrowings
      .filter((b) => b.type === 'BORROWED' && !b.isSettled)
      .reduce((sum, b) => sum + b.amount, 0);

    const totalToReceive = borrowings
      .filter((b) => b.type === 'LENT' && !b.isSettled)
      .reduce((sum, b) => sum + b.amount, 0);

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
        <View style={styles.modalOverlay}>
          <View
            style={[
              styles.modalContent,
              {
                backgroundColor: palette.cardBackgroundElevated,
                borderColor: palette.borderLight,
                borderWidth: 1,
              },
            ]}
          >
            {/* Header */}
            <View style={styles.headerRow}>
              <View>
                <Text style={[styles.headerTitle, { color: palette.textPrimary }]}>
                  Borrowings & Dues Tracker
                </Text>
                <Text style={[styles.headerSubtitle, { color: palette.textSecondary }]}>
                  Swipe right to delete • Swipe left to edit
                </Text>
              </View>
              <TouchableOpacity
                onPress={onClose}
                style={[styles.closeButton, { backgroundColor: palette.pillBackground }]}
              >
                <Text style={[styles.closeText, { color: palette.textSecondary }]}>✕</Text>
              </TouchableOpacity>
            </View>

            {/* Overview Summary Badges */}
            <View style={styles.summaryRow}>
              <View
                style={[
                  styles.summaryBox,
                  {
                    backgroundColor:
                      themeMode === 'dark' ? 'rgba(255, 77, 79, 0.15)' : '#FFF2F0',
                  },
                ]}
              >
                <Text style={[styles.summaryLabel, { color: palette.textSecondary }]}>
                  I Have to Return
                </Text>
                <Text style={[styles.summaryAmount, { color: '#FF4D4F' }]}>
                  {currencySymbol}{totalToReturn.toLocaleString('en-IN')}
                </Text>
              </View>
              <View
                style={[
                  styles.summaryBox,
                  {
                    backgroundColor:
                      themeMode === 'dark' ? 'rgba(82, 196, 26, 0.15)' : '#F6FFED',
                  },
                ]}
              >
                <Text style={[styles.summaryLabel, { color: palette.textSecondary }]}>
                  Owed to Me
                </Text>
                <Text style={[styles.summaryAmount, { color: '#52C41A' }]}>
                  {currencySymbol}{totalToReceive.toLocaleString('en-IN')}
                </Text>
              </View>
            </View>

            {isAdding ? (
              /* Add / Edit Form */
              <ScrollView showsVerticalScrollIndicator={false} style={styles.formScrollView}>
                <Text style={[styles.formHeaderTitle, { color: palette.textPrimary }]}>
                  {editingId ? 'Edit Record' : 'Add Borrowing / Lending Record'}
                </Text>

                {/* Type Selection */}
                <View style={styles.typeToggleRow}>
                  <TouchableOpacity
                    style={[
                      styles.typeToggleBtn,
                      { backgroundColor: palette.pillBackground, borderColor: palette.borderLight },
                      borrowingType === 'BORROWED' && styles.typeToggleBorrowedActive,
                    ]}
                    onPress={() => this.setState({ borrowingType: 'BORROWED' })}
                  >
                    <Text
                      style={[
                        styles.typeToggleText,
                        { color: palette.textSecondary },
                        borrowingType === 'BORROWED' && styles.typeToggleTextActive,
                      ]}
                    >
                      I Borrowed (To Return)
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.typeToggleBtn,
                      { backgroundColor: palette.pillBackground, borderColor: palette.borderLight },
                      borrowingType === 'LENT' && styles.typeToggleLentActive,
                    ]}
                    onPress={() => this.setState({ borrowingType: 'LENT' })}
                  >
                    <Text
                      style={[
                        styles.typeToggleText,
                        { color: palette.textSecondary },
                        borrowingType === 'LENT' && styles.typeToggleTextActive,
                      ]}
                    >
                      I Lent (To Receive)
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Person Name */}
                <Text style={[styles.inputLabel, { color: palette.textMuted }]}>
                  PERSON / CONTACT NAME
                </Text>
                <TextInput
                  style={[
                    styles.textInput,
                    {
                      backgroundColor: palette.inputBackground,
                      color: palette.textPrimary,
                      borderColor: palette.borderLight,
                    },
                  ]}
                  placeholder="e.g. Ramesh, Rahul, Landlord, Store"
                  placeholderTextColor={palette.textMuted}
                  value={personName}
                  maxLength={50}
                  onChangeText={(text) => this.setState({ personName: text, errorMessage: '' })}
                />

                {/* Amount */}
                <Text style={[styles.inputLabel, { color: palette.textMuted }]}>
                  AMOUNT ({currencySymbol})
                </Text>
                <TextInput
                  style={[
                    styles.textInput,
                    {
                      backgroundColor: palette.inputBackground,
                      color: palette.textPrimary,
                      borderColor: palette.borderLight,
                    },
                  ]}
                  placeholder="0"
                  placeholderTextColor={palette.textMuted}
                  keyboardType="numeric"
                  value={amountText}
                  onChangeText={(text) => this.setState({ amountText: text, errorMessage: '' })}
                />

                {/* Estimated Payment Date */}
                <Text style={[styles.inputLabel, { color: palette.textMuted }]}>
                  ESTIMATED RETURN DATE
                </Text>
                <DatePickerField
                  value={estimatedDateText}
                  placeholder="Select return date"
                  themeMode={themeMode}
                  containerStyle={{ marginBottom: 4 }}
                  accessibilityLabel="Select estimated return date"
                  onPress={() => this.setState({ isDatePickerOpen: true })}
                />

                {/* Notes */}
                <Text style={[styles.inputLabel, { color: palette.textMuted }]}>
                  NOTES (OPTIONAL)
                </Text>
                <TextInput
                  style={[
                    styles.textInput,
                    {
                      backgroundColor: palette.inputBackground,
                      color: palette.textPrimary,
                      borderColor: palette.borderLight,
                    },
                  ]}
                  placeholder="e.g. Emergency medical, Split trip bill"
                  placeholderTextColor={palette.textMuted}
                  value={notes}
                  maxLength={70}
                  onChangeText={(text) => this.setState({ notes: text, errorMessage: '' })}
                />

                {/* Notification Checkbox */}
                <TouchableOpacity
                  style={styles.checkboxRow}
                  onPress={() =>
                    this.setState((prev) => ({ notificationEnabled: !prev.notificationEnabled }))
                  }
                  activeOpacity={0.8}
                >
                  <View
                    style={[
                      styles.checkboxBox,
                      { borderColor: palette.borderLight },
                      notificationEnabled && styles.checkboxBoxActive,
                    ]}
                  >
                    {notificationEnabled && <Text style={styles.checkmarkIcon}>✓</Text>}
                  </View>
                  <Text style={[styles.checkboxLabel, { color: palette.textSecondary }]}>
                    Notify me on the estimated due date
                  </Text>
                </TouchableOpacity>

                {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}

                {/* Actions */}
                <View style={styles.formButtonRow}>
                  <TouchableOpacity
                    style={[styles.cancelFormBtn, { backgroundColor: palette.pillBackground }]}
                    onPress={() => this.setState({ isAdding: false, editingId: undefined })}
                  >
                    <Text style={[styles.cancelFormText, { color: palette.textSecondary }]}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.submitFormBtn, { backgroundColor: palette.primaryNavy }]}
                    onPress={this.handleSave}
                  >
                    <Text style={styles.submitFormText}>
                      {editingId ? 'Update Record' : 'Save Record'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            ) : settlingItem ? (
              /* Settlement Account Selection */
              <ScrollView showsVerticalScrollIndicator={false} style={styles.formScrollView}>
                <Text style={[styles.formHeaderTitle, { color: palette.textPrimary }]}>
                  {settlingItem.type === 'BORROWED'
                    ? 'Select Account to Pay From'
                    : 'Select Account to Receive Into'}
                </Text>

                <View
                  style={[
                    styles.settleSummaryBox,
                    {
                      backgroundColor: palette.pillBackground,
                      borderColor: palette.borderLight,
                    },
                  ]}
                >
                  <Text style={[styles.settleSummaryPerson, { color: palette.textPrimary }]}>
                    {settlingItem.personName}
                  </Text>
                  <Text
                    style={[
                      styles.settleSummaryAmount,
                      { color: settlingItem.type === 'BORROWED' ? '#FF4D4F' : '#52C41A' },
                    ]}
                  >
                    {settlingItem.type === 'BORROWED' ? 'To Return: ' : 'To Receive: '}
                    {currencySymbol}{settlingItem.amount.toLocaleString('en-IN')}
                  </Text>
                </View>

                <Text style={[styles.inputLabel, { color: palette.textMuted }]}>
                  BANK ACCOUNT, CARD OR CASH
                </Text>

                {eligibleWallets.map((wallet) => {
                  const isWalletSelected = selectedSettlementWalletId === wallet.id;
                  return (
                    <TouchableOpacity
                      key={wallet.id}
                      style={[
                        styles.walletOptionCard,
                        {
                          backgroundColor: palette.inputBackground,
                          borderColor: isWalletSelected ? palette.primaryNavy : palette.borderLight,
                        },
                        isWalletSelected && styles.walletOptionCardActive,
                      ]}
                      onPress={() =>
                        this.setState({ selectedSettlementWalletId: wallet.id, settleError: '' })
                      }
                      activeOpacity={0.85}
                    >
                      <View>
                        <Text style={[styles.walletOptionName, { color: palette.textPrimary }]}>
                          {wallet.name}
                        </Text>
                        <Text style={[styles.walletOptionType, { color: palette.textSecondary }]}>
                          {this.getWalletTypeLabel(wallet.type)}
                        </Text>
                      </View>
                      <Text style={[styles.walletOptionBalance, { color: palette.textPrimary }]}>
                        {currencySymbol}{wallet.balance.toLocaleString('en-IN')}
                      </Text>
                    </TouchableOpacity>
                  );
                })}

                {settleError ? <Text style={styles.errorText}>{settleError}</Text> : null}

                <View style={styles.formButtonRow}>
                  <TouchableOpacity
                    style={[styles.cancelFormBtn, { backgroundColor: palette.pillBackground }]}
                    onPress={() =>
                      this.setState({
                        settlingItem: null,
                        selectedSettlementWalletId: '',
                        settleError: '',
                      })
                    }
                  >
                    <Text style={[styles.cancelFormText, { color: palette.textSecondary }]}>
                      Cancel
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.submitFormBtn, { backgroundColor: '#16A34A' }]}
                    onPress={this.handleConfirmSettle}
                  >
                    <Text style={styles.submitFormText}>Confirm Settle</Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            ) : (
              /* Records List */
              <View style={styles.listContainer}>
                {/* Filter Tabs */}
                <View style={styles.tabsRow}>
                  {(['ALL', 'BORROWED', 'LENT'] as const).map((tab) => {
                    const isSelected = activeTab === tab;
                    return (
                      <TouchableOpacity
                        key={tab}
                        style={[
                          styles.tabBtn,
                          { backgroundColor: palette.pillBackground, borderColor: palette.borderLight },
                          isSelected && [styles.tabBtnActive, { backgroundColor: palette.primaryNavy }],
                        ]}
                        onPress={() => this.setState({ activeTab: tab })}
                      >
                        <Text
                          style={[
                            styles.tabText,
                            { color: palette.textSecondary },
                            isSelected && styles.tabTextActive,
                          ]}
                        >
                          {tab === 'ALL'
                            ? 'All'
                            : tab === 'BORROWED'
                            ? 'To Return'
                            : 'To Receive'}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                  <TouchableOpacity
                    style={[
                      styles.addRecordHeaderBtn,
                      {
                        backgroundColor:
                          themeMode === 'dark' ? '#1E293B' : '#EBF3FF',
                      },
                    ]}
                    onPress={this.handleOpenAdd}
                  >
                    <Text style={[styles.addRecordHeaderText, { color: palette.vehicleBlue }]}>
                      + Add New
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* List items with SwipeableRow */}
                <ScrollView
                  showsVerticalScrollIndicator={false}
                  scrollEnabled={!isSwiping}
                  keyboardShouldPersistTaps="handled"
                  style={styles.recordsScroll}
                  contentContainerStyle={{ paddingBottom: 20 }}
                >
                  {filtered.length === 0 ? (
                    <View style={styles.emptyStateContainer}>
                      <Text style={styles.emptyStateEmoji}>🤝</Text>
                      <Text style={[styles.emptyStateTitle, { color: palette.textPrimary }]}>
                        No dues recorded
                      </Text>
                      <Text style={[styles.emptyStateSubtitle, { color: palette.textSecondary }]}>
                        Tap &quot;+ Add New&quot; above to track money borrowed or lent.
                      </Text>
                    </View>
                  ) : (
                    filtered.map((item) => {
                      const isBorrowed = item.type === 'BORROWED';
                      const dueDate = DateUtils.extractIsoDateFromRecord(item.estimatedPaymentDate);
                      const todayIso = DateUtils.getTodayLocalIsoDate();
                      const isDueToday = !item.isSettled && dueDate === todayIso;
                      const isOverdue = !item.isSettled && dueDate < todayIso;
                      const dueDateDisplay = DateUtils.formatDisplayDate(dueDate) || dueDate;
                      const settledWallet = item.settledWalletId
                        ? this.props.wallets.find((w) => w.id === item.settledWalletId)
                        : undefined;

                      return (
                        <SwipeableRow
                          key={item.id}
                          onDelete={() => onDeleteBorrowing(item.id)}
                          onEdit={item.isSettled ? undefined : () => this.handleStartEdit(item)}
                          onSwipeStart={() => this.setState({ isSwiping: true })}
                          onSwipeEnd={() => this.setState({ isSwiping: false })}
                          deleteConfirmTitle="Delete Due Record"
                          deleteConfirmMessage={`Are you sure you want to remove the record for ${item.personName}?`}
                          containerStyle={styles.swipeRowContainer}
                        >
                          <TouchableOpacity
                            activeOpacity={0.95}
                            style={[
                              styles.dueCard,
                              { backgroundColor: palette.cardBackground, borderColor: palette.borderLight },
                              item.isSettled && [
                                styles.settledDueCard,
                                { backgroundColor: palette.pillBackground },
                              ],
                            ]}
                          >
                            <View style={styles.dueCardTopRow}>
                              <View style={styles.dueCardLeftHeader}>
                                <Text
                                  style={[
                                    styles.duePersonName,
                                    { color: palette.textPrimary },
                                    item.isSettled && styles.settledText,
                                  ]}
                                >
                                  {item.personName}
                                </Text>
                                <View
                                  style={[
                                    styles.dueTypeTag,
                                    isBorrowed
                                      ? styles.tagBorrowed
                                      : styles.tagLent,
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.dueTypeTagText,
                                      isBorrowed
                                        ? { color: '#FF4D4F' }
                                        : { color: '#52C41A' },
                                    ]}
                                  >
                                    {isBorrowed ? 'I BORROWED' : 'I LENT'}
                                  </Text>
                                </View>
                              </View>

                              <Text
                                style={[
                                  styles.dueAmount,
                                  isBorrowed
                                    ? { color: '#FF4D4F' }
                                    : { color: '#52C41A' },
                                  item.isSettled && styles.settledText,
                                ]}
                              >
                                {currencySymbol}{item.amount.toLocaleString('en-IN')}
                              </Text>
                            </View>

                            {Boolean(item.notes) && (
                              <Text style={[styles.dueNotes, { color: palette.textSecondary }]}>
                                {item.notes}
                              </Text>
                            )}

                            <View style={styles.dueCardFooterRow}>
                              <View style={styles.dueDateRow}>
                                <Text
                                  style={[
                                    styles.dueDateText,
                                    { color: palette.textMuted },
                                    isOverdue && styles.overdueText,
                                  ]}
                                >
                                  {item.isSettled
                                    ? settledWallet
                                      ? `✓ Via ${settledWallet.name}`
                                      : '✓ Completed'
                                    : isOverdue
                                    ? `⚠️ Overdue since ${dueDateDisplay}`
                                    : isDueToday
                                    ? `🔔 Due Today (${dueDateDisplay})`
                                    : `Est. Due: ${dueDateDisplay}`}
                                </Text>
                              </View>

                              {item.isSettled ? (
                                <View style={styles.settledBadge}>
                                  <Text style={styles.settledBadgeText}>Settled</Text>
                                </View>
                              ) : (
                                <TouchableOpacity
                                  style={[
                                    styles.settleButton,
                                    isBorrowed
                                      ? styles.settleReturnBtn
                                      : styles.settleReceiveBtn,
                                  ]}
                                  onPress={() => this.handleSettleDue(item)}
                                >
                                  <Text style={styles.settleButtonText}>
                                    {isBorrowed ? 'Pay / Settle' : 'Mark Received'}
                                  </Text>
                                </TouchableOpacity>
                              )}
                            </View>
                          </TouchableOpacity>
                        </SwipeableRow>
                      );
                    })
                  )}
                </ScrollView>
              </View>
            )}
          </View>

          <CalendarDatePickerOverlay
            visible={isDatePickerOpen}
            value={estimatedDateText}
            title="Estimated Return Date"
            themeMode={themeMode}
            presets={['TODAY', 'PLUS_7_DAYS', 'PLUS_30_DAYS']}
            onSelectDate={(isoDate) =>
              this.setState({ estimatedDateText: isoDate, errorMessage: '' })
            }
            onClose={() => this.setState({ isDatePickerOpen: false })}
          />
        </View>
      </Modal>
    );
  }
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 26, 44, 0.55)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 24,
    height: '86%',
    flexDirection: 'column',
    ...AppTheme.Elevation.floatingBarShadow,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 14,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
  },
  headerSubtitle: {
    fontSize: 11,
    marginTop: 2,
  },
  closeButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    fontSize: 14,
    fontWeight: 'bold',
  },
  summaryRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 16,
  },
  summaryBox: {
    flex: 1,
    padding: 12,
    borderRadius: 14,
  },
  summaryLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  summaryAmount: {
    fontSize: 18,
    fontWeight: '800',
    marginTop: 4,
  },
  listContainer: {
    flex: 1,
    flexDirection: 'column',
  },
  tabsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    gap: 8,
  },
  tabBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
  },
  tabBtnActive: {
    borderColor: 'transparent',
  },
  tabText: {
    fontSize: 12,
    fontWeight: '600',
  },
  tabTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  addRecordHeaderBtn: {
    marginLeft: 'auto',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
  },
  addRecordHeaderText: {
    fontSize: 12,
    fontWeight: '700',
  },
  recordsScroll: {
    flex: 1,
  },
  emptyStateContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
  },
  emptyStateEmoji: {
    fontSize: 40,
    marginBottom: 8,
  },
  emptyStateTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  emptyStateSubtitle: {
    fontSize: 12,
    marginTop: 4,
    textAlign: 'center',
  },
  swipeRowContainer: {
    marginHorizontal: 0,
    marginVertical: 5,
    borderRadius: 16,
  },
  dueCard: {
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    ...AppTheme.Elevation.softShadow,
  },
  settledDueCard: {
    opacity: 1,
  },
  dueCardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  dueCardLeftHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  duePersonName: {
    fontSize: 16,
    fontWeight: '700',
  },
  settledText: {
    textDecorationLine: 'line-through',
  },
  dueTypeTag: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  tagBorrowed: {
    backgroundColor: 'rgba(255, 77, 79, 0.12)',
  },
  tagLent: {
    backgroundColor: 'rgba(82, 196, 26, 0.12)',
  },
  dueTypeTagText: {
    fontSize: 9,
    fontWeight: '800',
  },
  dueAmount: {
    fontSize: 17,
    fontWeight: '800',
  },
  dueNotes: {
    fontSize: 13,
    marginTop: 6,
  },
  dueCardFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(150, 150, 150, 0.2)',
  },
  dueDateRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dueDateText: {
    fontSize: 12,
    fontWeight: '500',
  },
  overdueText: {
    color: '#FF4D4F',
    fontWeight: '700',
  },
  settleButton: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  settleReturnBtn: {
    backgroundColor: 'rgba(255, 77, 79, 0.12)',
  },
  settleReceiveBtn: {
    backgroundColor: 'rgba(82, 196, 26, 0.12)',
  },
  settleButtonText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0F1A2C',
  },
  settledBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: 'rgba(22, 163, 74, 0.16)',
  },
  settledBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#16A34A',
  },
  settleSummaryBox: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
  },
  settleSummaryPerson: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 4,
  },
  settleSummaryAmount: {
    fontSize: 14,
    fontWeight: '700',
  },
  walletOptionCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1.5,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 10,
  },
  walletOptionCardActive: {
    borderWidth: 2,
  },
  walletOptionName: {
    fontSize: 14,
    fontWeight: '700',
  },
  walletOptionType: {
    fontSize: 12,
    marginTop: 2,
  },
  walletOptionBalance: {
    fontSize: 14,
    fontWeight: '700',
  },
  formScrollView: {
    flex: 1,
  },
  formHeaderTitle: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 14,
  },
  typeToggleRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  typeToggleBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    alignItems: 'center',
    borderWidth: 1,
  },
  typeToggleBorrowedActive: {
    backgroundColor: '#FF4D4F',
    borderColor: '#FF4D4F',
  },
  typeToggleLentActive: {
    backgroundColor: '#52C41A',
    borderColor: '#52C41A',
  },
  typeToggleText: {
    fontSize: 12,
    fontWeight: '600',
  },
  typeToggleTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginBottom: 6,
    marginTop: 6,
  },
  textInput: {
    borderWidth: 1.5,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 11,
    fontSize: 14,
    marginBottom: 10,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
    marginBottom: 14,
  },
  checkboxBox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  checkboxBoxActive: {
    backgroundColor: '#2B82F6',
    borderColor: '#2B82F6',
  },
  checkmarkIcon: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: 'bold',
  },
  checkboxLabel: {
    fontSize: 13,
  },
  errorText: {
    color: '#FF4D4F',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 10,
  },
  formButtonRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 10,
    marginBottom: 20,
  },
  cancelFormBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: 14,
    alignItems: 'center',
  },
  cancelFormText: {
    fontSize: 14,
    fontWeight: '600',
  },
  submitFormBtn: {
    flex: 2,
    paddingVertical: 13,
    borderRadius: 14,
    alignItems: 'center',
  },
  submitFormText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});
