import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TextInput,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import { AppTheme, ThemeMode } from '../theme/AppTheme';
import { WalletModel, CategoryModel } from '../types';
import { BankSmsParserService, ParsedBankMessageResult } from '../services/BankSmsParserService';
import { BankMessageSyncService, SyncOperationResult } from '../services/BankMessageSyncService';

interface BankSmsImportModalProps {
  visible: boolean;
  wallets: WalletModel[];
  categories: CategoryModel[];
  themeMode?: ThemeMode;
  currencySymbol?: string;
  onClose: () => void;
  onSyncCompleted: () => void;
}

interface BankSmsImportModalState {
  inputText: string;
  parsedResult: ParsedBankMessageResult | null;
  statusMessage: string;
  statusType: 'success' | 'error' | 'info';
  isProcessing: boolean;
}

export class BankSmsImportModal extends React.Component<
  BankSmsImportModalProps,
  BankSmsImportModalState
> {
  private syncService = BankMessageSyncService.getInstance();

  constructor(props: BankSmsImportModalProps) {
    super(props);
    this.state = {
      inputText: '',
      parsedResult: null,
      statusMessage: '',
      statusType: 'info',
      isProcessing: false,
    };
  }

  public componentDidUpdate(prevProps: BankSmsImportModalProps): void {
    if (!prevProps.visible && this.props.visible) {
      this.setState({
        inputText: '',
        parsedResult: null,
        statusMessage: '',
        statusType: 'info',
        isProcessing: false,
      });
    }
  }

  private handleTextChange = (text: string): void => {
    this.setState({ inputText: text, statusMessage: '' }, () => {
      if (text.trim().length >= 15) {
        this.runLiveParse(text);
      } else {
        this.setState({ parsedResult: null });
      }
    });
  };

  private runLiveParse = (text: string): void => {
    const { wallets, categories } = this.props;
    const result = BankSmsParserService.parseMessage(text, wallets, categories);
    this.setState({ parsedResult: result });
  };

  private handleApplyPreset = (sampleText: string): void => {
    this.setState({ inputText: sampleText, statusMessage: '' }, () => {
      this.runLiveParse(sampleText);
    });
  };

  private handleProcessMessage = async (): Promise<void> => {
    const { inputText } = this.state;
    if (!inputText.trim()) {
      this.setState({
        statusMessage: 'Please enter or paste a bank message.',
        statusType: 'error',
      });
      return;
    }

    this.setState({ isProcessing: true });
    try {
      const res: SyncOperationResult = await this.syncService.processSingleMessage(
        inputText,
        Date.now()
      );

      if (res.processed) {
        this.setState({
          statusMessage: res.message,
          statusType: 'success',
          inputText: '',
          parsedResult: null,
          isProcessing: false,
        });
        this.props.onSyncCompleted();
      } else {
        this.setState({
          statusMessage: `Skipped: ${res.message}`,
          statusType: 'error',
          isProcessing: false,
        });
      }
    } catch (err: unknown) {
      const error = err as Error;
      this.setState({
        statusMessage: error.message || 'Failed to process message.',
        statusType: 'error',
        isProcessing: false,
      });
    }
  };

  private handleResetBaseline = (): void => {
    this.syncService.resetSyncBaselineToNow();
    this.setState({
      statusMessage: 'Sync baseline reset to now. Historic messages will be ignored.',
      statusType: 'info',
    });
  };

  public render(): React.ReactNode {
    const { visible, themeMode = 'light', onClose, wallets } = this.props;
    const { inputText, parsedResult, statusMessage, statusType, isProcessing } = this.state;
    const palette = AppTheme.getPalette(themeMode);

    // Find card digits of user's registered cards for sample buttons
    const firstRegistered = wallets.find((w) => w.cardNumberMasked);
    const sampleCardSuffix = firstRegistered?.cardNumberMasked
      ? firstRegistered.cardNumberMasked.replace(/\D/g, '').slice(-4) || '4589'
      : '4589';

    return (
      <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalContent, { backgroundColor: palette.cardBackgroundElevated || palette.cardBackground }]}>
            {/* Header */}
            <View style={styles.headerRow}>
              <View>
                <Text style={[styles.headerTitle, { color: palette.textPrimary }]}>
                  Bank SMS Auto-Sync
                </Text>
                <Text style={[styles.headerSubtitle, { color: palette.textSecondary }]}>
                  Extract expenses & settlements from incoming bank alerts
                </Text>
              </View>
              <TouchableOpacity
                onPress={onClose}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              >
                <Text style={[styles.closeIcon, { color: palette.textSecondary }]}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={styles.scrollArea}>
              {/* Status Banner */}
              {Boolean(statusMessage) && (
                <View
                  style={[
                    styles.statusBanner,
                    statusType === 'success' && styles.successBanner,
                    statusType === 'error' && styles.errorBanner,
                    statusType === 'info' && styles.infoBanner,
                  ]}
                >
                  <Text
                    style={[
                      styles.statusBannerText,
                      statusType === 'success' && { color: '#2E7D32' },
                      statusType === 'error' && { color: '#C62828' },
                      statusType === 'info' && { color: '#1565C0' },
                    ]}
                  >
                    {statusMessage}
                  </Text>
                </View>
              )}

              {/* Message Input Box */}
              <Text style={[styles.inputLabel, { color: palette.textSecondary }]}>
                INCOMING BANK MESSAGE / SMS TEXT
              </Text>
              <TextInput
                style={[
                  styles.messageInput,
                  {
                    backgroundColor: palette.cardBackground,
                    color: palette.textPrimary,
                    borderColor: palette.borderLight,
                  },
                ]}
                placeholder="Paste incoming transaction SMS text here..."
                placeholderTextColor="#A0AAB8"
                multiline
                numberOfLines={4}
                value={inputText}
                onChangeText={this.handleTextChange}
              />

              {/* Quick Preset Samples */}
              <Text style={[styles.subLabel, { color: palette.textSecondary }]}>
                TEST SAMPLE TEMPLATES
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.presetScroll}>
                <TouchableOpacity
                  style={[styles.presetChip, { borderColor: palette.borderLight }]}
                  onPress={() =>
                    this.handleApplyPreset(
                      `Chase: Your card ending in ${sampleCardSuffix} was charged $84.20 at STARBUCKS COFFEE LONDON on Nov 29.`
                    )
                  }
                >
                  <Text style={[styles.presetChipText, { color: palette.textPrimary }]}>
                    ☕ Starbucks ($84.20)
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.presetChip, { borderColor: palette.borderLight }]}
                  onPress={() =>
                    this.handleApplyPreset(
                      `Barclays: Paid £14.50 to TESCO METRO from account ending ${sampleCardSuffix} on 29 Nov 2026.`
                    )
                  }
                >
                  <Text style={[styles.presetChipText, { color: palette.textPrimary }]}>
                    🛒 Tesco (£14.50)
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.presetChip, { borderColor: palette.borderLight }]}
                  onPress={() =>
                    this.handleApplyPreset(
                      `Chase: Payment of $500.00 received for your card ending ${sampleCardSuffix}. Bill settlement credited.`
                    )
                  }
                >
                  <Text style={[styles.presetChipText, { color: palette.textPrimary }]}>
                    💳 Bill Settlement ($500)
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.presetChip, { borderColor: palette.borderLight }]}
                  onPress={() =>
                    this.handleApplyPreset(
                      'Amex: Spent $120.00 on card ending in 9999 at Apple Store.'
                    )
                  }
                >
                  <Text style={[styles.presetChipText, { color: palette.textPrimary }]}>
                    🚫 Unregistered Card
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.presetChip, { borderColor: palette.borderLight }]}
                  onPress={() =>
                    this.handleApplyPreset(
                      'Urgent: Your card is blocked. Click http://bank-kyc.xyz to reactivate.'
                    )
                  }
                >
                  <Text style={[styles.presetChipText, { color: palette.textPrimary }]}>
                    ⚠️ Phishing / Spam
                  </Text>
                </TouchableOpacity>
              </ScrollView>

              {/* Live Parse Preview Card */}
              {parsedResult && (
                <View
                  style={[
                    styles.previewCard,
                    {
                      backgroundColor: palette.cardBackground,
                      borderColor: palette.borderLight,
                    },
                  ]}
                >
                  <Text style={[styles.previewHeading, { color: palette.textSecondary }]}>
                    LIVE PARSER ANALYSIS
                  </Text>

                  {/* Status Indicator */}
                  {parsedResult.status === 'PARSED_EXPENSE' && (
                    <View style={styles.badgeSuccess}>
                      <Text style={styles.badgeTextSuccess}>
                        ✓ Legitimate Expense Detected ({parsedResult.transactionType})
                      </Text>
                    </View>
                  )}

                  {parsedResult.status === 'PARSED_SETTLEMENT' && (
                    <View style={styles.badgeInfo}>
                      <Text style={styles.badgeTextInfo}>
                        💳 Credit Card Settlement Detected (Balance Restored)
                      </Text>
                    </View>
                  )}

                  {parsedResult.status === 'CARD_NOT_REGISTERED' && (
                    <View style={styles.badgeDanger}>
                      <Text style={styles.badgeTextDanger}>
                        ✕ REJECTED: Card ending in {parsedResult.cardSuffix || '??'} is NOT registered. Data will not be used.
                      </Text>
                    </View>
                  )}

                  {parsedResult.status === 'SPAM_OR_PHISHING' && (
                    <View style={styles.badgeDanger}>
                      <Text style={styles.badgeTextDanger}>
                        ⚠️ REJECTED: Phishing or Spam pattern detected.
                      </Text>
                    </View>
                  )}

                  {parsedResult.status === 'OTP_OR_AUTH' && (
                    <View style={styles.badgeDanger}>
                      <Text style={styles.badgeTextDanger}>
                        🔒 REJECTED: One-Time Passcode discarded.
                      </Text>
                    </View>
                  )}

                  {/* Parsed Attributes */}
                  {parsedResult.success && (
                    <View style={styles.previewDetails}>
                      <View style={styles.detailRow}>
                        <Text style={[styles.detailLabel, { color: palette.textSecondary }]}>
                          Merchant (Title Cased):
                        </Text>
                        <Text style={[styles.detailValue, { color: palette.textPrimary }]}>
                          {parsedResult.merchantTitle}
                        </Text>
                      </View>

                      <View style={styles.detailRow}>
                        <Text style={[styles.detailLabel, { color: palette.textSecondary }]}>
                          Amount:
                        </Text>
                        <Text style={[styles.detailValueBold, { color: '#2563EB' }]}>
                          {parsedResult.currencySymbol}
                          {parsedResult.amount?.toFixed(2)}
                        </Text>
                      </View>

                      <View style={styles.detailRow}>
                        <Text style={[styles.detailLabel, { color: palette.textSecondary }]}>
                          Card / Wallet:
                        </Text>
                        <Text style={[styles.detailValue, { color: palette.textPrimary }]}>
                          {parsedResult.matchedWallet?.name} (ending {parsedResult.cardSuffix})
                        </Text>
                      </View>

                      <View style={styles.detailRow}>
                        <Text style={[styles.detailLabel, { color: palette.textSecondary }]}>
                          Bank:
                        </Text>
                        <Text style={[styles.detailValue, { color: palette.textPrimary }]}>
                          {parsedResult.bankName}
                        </Text>
                      </View>

                      <View style={styles.detailRow}>
                        <Text style={[styles.detailLabel, { color: palette.textSecondary }]}>
                          Category:
                        </Text>
                        <Text style={[styles.detailValue, { color: palette.textPrimary }]}>
                          {parsedResult.categoryName}
                        </Text>
                      </View>
                    </View>
                  )}
                </View>
              )}

              {/* Action Buttons */}
              <TouchableOpacity
                style={[
                  styles.actionButton,
                  (!parsedResult || !parsedResult.success || isProcessing) && styles.actionButtonDisabled,
                ]}
                onPress={this.handleProcessMessage}
                disabled={!parsedResult || !parsedResult.success || isProcessing}
                activeOpacity={0.85}
              >
                <Text style={styles.actionButtonText}>
                  {isProcessing
                    ? 'Processing...'
                    : parsedResult?.transactionType === 'SETTLEMENT'
                    ? 'Apply Card Settlement'
                    : 'Add Expense to Ledger'}
                </Text>
              </TouchableOpacity>

              {/* Baseline Reset */}
              <TouchableOpacity
                style={styles.baselineButton}
                onPress={this.handleResetBaseline}
                activeOpacity={0.7}
              >
                <Text style={styles.baselineButtonText}>
                  🛡️ Incoming Only Active (Reset Sync Point to Now)
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    );
  }
}

const styles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 26, 44, 0.65)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: '90%',
    paddingHorizontal: 22,
    paddingTop: 20,
    paddingBottom: 36,
    ...AppTheme.Elevation.cardShadow,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    fontSize: 12,
    marginTop: 2,
    fontWeight: '500',
  },
  closeIcon: {
    fontSize: 20,
    fontWeight: '600',
    padding: 6,
  },
  scrollArea: {
    maxHeight: 520,
  },
  statusBanner: {
    padding: 12,
    borderRadius: 12,
    marginBottom: 14,
  },
  successBanner: {
    backgroundColor: '#E8F5E9',
    borderColor: '#A5D6A7',
    borderWidth: 1,
  },
  errorBanner: {
    backgroundColor: '#FFEBEE',
    borderColor: '#FFCDD2',
    borderWidth: 1,
  },
  infoBanner: {
    backgroundColor: '#E3F2FD',
    borderColor: '#90CAF9',
    borderWidth: 1,
  },
  statusBannerText: {
    fontSize: 13,
    fontWeight: '600',
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  messageInput: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    minHeight: 85,
    textAlignVertical: 'top',
    marginBottom: 14,
  },
  subLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  presetScroll: {
    marginBottom: 16,
  },
  presetChip: {
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginRight: 8,
    backgroundColor: 'rgba(241, 245, 249, 0.6)',
  },
  presetChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  previewCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    marginBottom: 18,
  },
  previewHeading: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
    marginBottom: 10,
  },
  badgeSuccess: {
    backgroundColor: '#E8F5E9',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 10,
  },
  badgeTextSuccess: {
    color: '#2E7D32',
    fontSize: 12,
    fontWeight: '700',
  },
  badgeInfo: {
    backgroundColor: '#E3F2FD',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 10,
  },
  badgeTextInfo: {
    color: '#1565C0',
    fontSize: 12,
    fontWeight: '700',
  },
  badgeDanger: {
    backgroundColor: '#FFEBEE',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 10,
  },
  badgeTextDanger: {
    color: '#C62828',
    fontSize: 12,
    fontWeight: '700',
  },
  previewDetails: {
    gap: 8,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  detailLabel: {
    fontSize: 13,
    fontWeight: '500',
  },
  detailValue: {
    fontSize: 13,
    fontWeight: '700',
  },
  detailValueBold: {
    fontSize: 16,
    fontWeight: '800',
  },
  actionButton: {
    backgroundColor: '#2563EB',
    borderRadius: 16,
    paddingVertical: 15,
    alignItems: 'center',
    marginBottom: 12,
    ...AppTheme.Elevation.softShadow,
  },
  actionButtonDisabled: {
    backgroundColor: '#94A3B8',
    opacity: 0.6,
  },
  actionButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  baselineButton: {
    paddingVertical: 10,
    alignItems: 'center',
  },
  baselineButtonText: {
    color: '#64748B',
    fontSize: 12,
    fontWeight: '600',
  },
});
