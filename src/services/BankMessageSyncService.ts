import * as Crypto from 'expo-crypto';
import { BankSmsParserService, ParsedBankMessageResult } from './BankSmsParserService';
import { FileStoreService } from './FileStoreService';
import { WalletModel, CategoryModel, TransactionModel } from '../types';

export interface SyncOperationResult {
  processed: boolean;
  status:
    | 'SUCCESS_EXPENSE'
    | 'SUCCESS_SETTLEMENT'
    | 'SKIPPED_HISTORIC'
    | 'SKIPPED_DUPLICATE'
    | 'SKIPPED_UNREGISTERED_CARD'
    | 'SKIPPED_SPAM_OR_PHISHING'
    | 'SKIPPED_OTP'
    | 'SKIPPED_UNRECOGNIZED';
  message: string;
  parsedResult?: ParsedBankMessageResult;
  createdTransaction?: TransactionModel;
}

export interface BatchSyncResult {
  totalReceived: number;
  expensesAdded: number;
  settlementsProcessed: number;
  skippedHistoric: number;
  skippedDuplicates: number;
  skippedUnregistered: number;
  skippedSpam: number;
  results: SyncOperationResult[];
}

export class BankMessageSyncService {
  private static instance: BankMessageSyncService;
  private fileStore: FileStoreService = FileStoreService.getInstance();
  private processedMessageHashes: Set<string> = new Set();
  private syncBaselineTimestamp: number = Date.now();

  private constructor() {
    this.syncBaselineTimestamp = Date.now();
  }

  public static getInstance(): BankMessageSyncService {
    if (!BankMessageSyncService.instance) {
      BankMessageSyncService.instance = new BankMessageSyncService();
    }
    return BankMessageSyncService.instance;
  }

  public getSyncBaselineTimestamp(): number {
    return this.syncBaselineTimestamp;
  }

  public resetSyncBaselineToNow(): void {
    this.syncBaselineTimestamp = Date.now();
  }

  private async generateMessageHash(body: string, sender?: string, dateMs?: number): Promise<string> {
    const raw = `${sender || ''}::${body.trim()}::${dateMs || ''}`;
    try {
      return await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, raw);
    } catch {
      return `hash_${Date.now()}_${Math.random()}`;
    }
  }

  public async processSingleMessage(
    rawText: string,
    messageDateMs?: number,
    senderHeader?: string
  ): Promise<SyncOperationResult> {
    const effectiveDate = messageDateMs || Date.now();

    // 1. Strict Current-Incoming-Only Filter: Reject historic messages
    if (messageDateMs && messageDateMs < this.syncBaselineTimestamp) {
      return {
        processed: false,
        status: 'SKIPPED_HISTORIC',
        message: 'Message was received before active sync monitoring started. Historic data ignored.',
      };
    }

    // 2. Anti-Replay / Deduplication Check
    const messageHash = await this.generateMessageHash(rawText, senderHeader, messageDateMs);
    if (this.processedMessageHashes.has(messageHash)) {
      return {
        processed: false,
        status: 'SKIPPED_DUPLICATE',
        message: 'Duplicate alert detected. This message was already processed.',
      };
    }

    // 3. Load user's registered wallets and categories
    const wallets: WalletModel[] = await this.fileStore.getWallets();
    const categories: CategoryModel[] = await this.fileStore.getCategories();

    // 4. Parse SMS using BankSmsParserService
    const parsed = BankSmsParserService.parseMessage(
      rawText,
      wallets,
      categories,
      senderHeader,
      this.syncBaselineTimestamp
    );

    if (parsed.status === 'SPAM_OR_PHISHING') {
      return {
        processed: false,
        status: 'SKIPPED_SPAM_OR_PHISHING',
        message: parsed.rejectionReason || 'Blocked as spam or phishing attempt.',
        parsedResult: parsed,
      };
    }

    if (parsed.status === 'OTP_OR_AUTH') {
      return {
        processed: false,
        status: 'SKIPPED_OTP',
        message: parsed.rejectionReason || 'One-time passcode / login code discarded.',
        parsedResult: parsed,
      };
    }

    if (parsed.status === 'CARD_NOT_REGISTERED' || !parsed.matchedWallet) {
      return {
        processed: false,
        status: 'SKIPPED_UNREGISTERED_CARD',
        message: parsed.rejectionReason || 'Card not registered in your wallets. Data ignored.',
        parsedResult: parsed,
      };
    }

    if (!parsed.success || !parsed.amount || parsed.amount <= 0) {
      return {
        processed: false,
        status: 'SKIPPED_UNRECOGNIZED',
        message: parsed.rejectionReason || 'Could not parse legitimate transaction details.',
        parsedResult: parsed,
      };
    }

    const targetWallet = parsed.matchedWallet;
    const currentMonthKey = FileStoreService.getCurrentMonthKey();

    // 5. Handle Credit Card Settlement (Credit)
    if (parsed.transactionType === 'SETTLEMENT') {
      const settlementTx = new TransactionModel(
        'tx-settle-' + Date.now(),
        targetWallet.id,
        'cat-bills',
        'TRANSFER',
        parsed.merchantTitle || `${targetWallet.name} Settlement`,
        `${targetWallet.name} · Bill payment credited`,
        parsed.amount,
        new Date(effectiveDate).toISOString()
      );

      // Restore available credit balance
      if (targetWallet.type === 'CREDIT_CARD') {
        const newBalance = targetWallet.creditLimit
          ? Math.min(targetWallet.creditLimit, targetWallet.balance + parsed.amount)
          : targetWallet.balance + parsed.amount;
        targetWallet.balance = newBalance;
        targetWallet.updatedAt = new Date().toISOString();
        await this.fileStore.updateWallet(targetWallet);
      } else {
        targetWallet.balance += parsed.amount;
        targetWallet.updatedAt = new Date().toISOString();
        await this.fileStore.updateWallet(targetWallet);
      }

      await this.fileStore.addTransaction(settlementTx, currentMonthKey);
      this.processedMessageHashes.add(messageHash);

      return {
        processed: true,
        status: 'SUCCESS_SETTLEMENT',
        message: `Settlement of ${parsed.currencySymbol || '₹'}${parsed.amount.toFixed(2)} applied to ${targetWallet.name}.`,
        parsedResult: parsed,
        createdTransaction: settlementTx,
      };
    }

    // 6. Handle Expense (Debit)
    const newTx = new TransactionModel(
      'tx-sms-' + Date.now(),
      targetWallet.id,
      parsed.suggestedCategoryId || 'cat-food',
      'EXPENSE',
      parsed.merchantTitle || 'Card Expense',
      `${targetWallet.name} · Auto-detected`,
      parsed.amount,
      new Date(effectiveDate).toISOString()
    );

    await this.fileStore.addTransaction(newTx, currentMonthKey);
    this.processedMessageHashes.add(messageHash);

    return {
      processed: true,
      status: 'SUCCESS_EXPENSE',
      message: `Added expense of ${parsed.currencySymbol || '₹'}${parsed.amount.toFixed(2)} at ${parsed.merchantTitle}.`,
      parsedResult: parsed,
      createdTransaction: newTx,
    };
  }

  public async processBatch(
    messages: Array<{ body: string; date?: number; sender?: string }>
  ): Promise<BatchSyncResult> {
    const summary: BatchSyncResult = {
      totalReceived: messages.length,
      expensesAdded: 0,
      settlementsProcessed: 0,
      skippedHistoric: 0,
      skippedDuplicates: 0,
      skippedUnregistered: 0,
      skippedSpam: 0,
      results: [],
    };

    for (const msg of messages) {
      const result = await this.processSingleMessage(msg.body, msg.date, msg.sender);
      summary.results.push(result);

      if (result.status === 'SUCCESS_EXPENSE') summary.expensesAdded++;
      else if (result.status === 'SUCCESS_SETTLEMENT') summary.settlementsProcessed++;
      else if (result.status === 'SKIPPED_HISTORIC') summary.skippedHistoric++;
      else if (result.status === 'SKIPPED_DUPLICATE') summary.skippedDuplicates++;
      else if (result.status === 'SKIPPED_UNREGISTERED_CARD') summary.skippedUnregistered++;
      else if (result.status === 'SKIPPED_SPAM_OR_PHISHING' || result.status === 'SKIPPED_OTP') summary.skippedSpam++;
    }

    return summary;
  }
}
