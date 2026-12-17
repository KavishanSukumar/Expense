import { WalletModel, CategoryModel, TransactionModel, TransactionType } from '../types';

export type BankParseStatus =
  | 'PARSED_EXPENSE'
  | 'PARSED_SETTLEMENT'
  | 'CARD_NOT_REGISTERED'
  | 'SPAM_OR_PHISHING'
  | 'OTP_OR_AUTH'
  | 'UNRECOGNIZED_FORMAT';

export interface ParsedBankMessageResult {
  success: boolean;
  status: BankParseStatus;
  rejectionReason?: string;
  bankName?: string;
  cardSuffix?: string;
  matchedWallet?: WalletModel;
  transactionType?: 'EXPENSE' | 'SETTLEMENT';
  amount?: number;
  currencySymbol?: string;
  merchantTitle?: string;
  suggestedCategoryId?: string;
  categoryName?: string;
  rawMessage: string;
  timestamp?: string;
}

export class BankSmsParserService {
  private static readonly SPAM_URL_PATTERN =
    /(?:https?:\/\/|www\.|bit\.ly|tinyurl\.com|t\.co|goo\.gl|[\w-]+\.(?:xyz|top|club|loan|click|stream|download|biz|ru|cc))\b/i;

  private static readonly SPAM_KEYWORDS = [
    'congratulations',
    'you won',
    'lottery',
    'pre-approved loan',
    'instant loan',
    'exclusive bonus',
    'claim your prize',
    'claim prize',
    'claim reward',
    'cashback voucher',
    'earn daily',
    'crypto bonus',
    'casino',
    'urgent kyc required',
    'kyc suspended',
    'pan expired',
    'account blocked click',
    'click to reactivate',
    'investment scheme',
    'guaranteed returns',
  ];

  private static readonly OTP_KEYWORDS = [
    'otp',
    'verification code',
    'one time password',
    'security code',
    'auth code',
    'secret code',
    'do not share',
    'never share',
    'login code',
    'passcode',
  ];

  private static readonly GLOBAL_KNOWN_BANKS: Array<{ keywords: string[]; name: string }> = [
    { keywords: ['chase', 'jpmorgan'], name: 'Chase Bank' },
    { keywords: ['bofa', 'bank of america'], name: 'Bank of America' },
    { keywords: ['wells fargo', 'wellsfargo'], name: 'Wells Fargo' },
    { keywords: ['citi', 'citibank'], name: 'Citibank' },
    { keywords: ['capital one', 'capitalone'], name: 'Capital One' },
    { keywords: ['amex', 'american express'], name: 'American Express (Amex)' },
    { keywords: ['discover'], name: 'Discover Card' },
    { keywords: ['barclays', 'barclaycard'], name: 'Barclays' },
    { keywords: ['hsbc'], name: 'HSBC' },
    { keywords: ['lloyds'], name: 'Lloyds Bank' },
    { keywords: ['natwest'], name: 'NatWest' },
    { keywords: ['santander'], name: 'Santander' },
    { keywords: ['revolut'], name: 'Revolut' },
    { keywords: ['monzo'], name: 'Monzo' },
    { keywords: ['n26'], name: 'N26' },
    { keywords: ['bnp paribas', 'bnp'], name: 'BNP Paribas' },
    { keywords: ['deutsche bank'], name: 'Deutsche Bank' },
    { keywords: ['ubs', 'credit suisse'], name: 'UBS' },
    { keywords: ['rbc', 'royal bank of canada'], name: 'Royal Bank of Canada (RBC)' },
    { keywords: ['td bank', 'toronto-dominion'], name: 'TD Bank' },
    { keywords: ['scotiabank'], name: 'Scotiabank' },
    { keywords: ['bmo', 'bank of montreal'], name: 'BMO' },
    { keywords: ['dbs'], name: 'DBS Bank' },
    { keywords: ['ocbc'], name: 'OCBC Bank' },
    { keywords: ['uob'], name: 'UOB Bank' },
    { keywords: ['commbank', 'commonwealth bank'], name: 'Commonwealth Bank' },
    { keywords: ['westpac'], name: 'Westpac' },
    { keywords: ['anz'], name: 'ANZ Bank' },
    { keywords: ['nab'], name: 'National Australia Bank' },
    { keywords: ['emirates nbd', 'enbd'], name: 'Emirates NBD' },
    { keywords: ['hdfc', 'hdfcbk'], name: 'HDFC Bank' },
    { keywords: ['icici', 'icicib'], name: 'ICICI Bank' },
    { keywords: ['sbi', 'sbiinb', 'state bank of india'], name: 'State Bank of India (SBI)' },
    { keywords: ['axis', 'axisbk'], name: 'Axis Bank' },
    { keywords: ['kotak', 'kotakb'], name: 'Kotak Mahindra Bank' },
    { keywords: ['paypal'], name: 'PayPal' },
    { keywords: ['apple pay', 'applepay'], name: 'Apple Pay' },
    { keywords: ['google pay', 'gpay'], name: 'Google Pay' },
  ];

  private static readonly LOCATION_WORDS = [
    'london',
    'paris',
    'new york',
    'san francisco',
    'los angeles',
    'chicago',
    'toronto',
    'vancouver',
    'sydney',
    'melbourne',
    'singapore',
    'dubai',
    'tokyo',
    'bangalore',
    'mumbai',
    'delhi',
    'berlin',
    'madrid',
    'rome',
    'amsterdam',
  ];

  public static isSpamOrPhishing(text: string): { isSpam: boolean; reason?: string } {
    const lower = text.toLowerCase();

    if (BankSmsParserService.SPAM_URL_PATTERN.test(text)) {
      return {
        isSpam: true,
        reason: 'Suspicious URL or link detected in message. Blocked for phishing protection.',
      };
    }

    for (const keyword of BankSmsParserService.SPAM_KEYWORDS) {
      if (lower.includes(keyword)) {
        return {
          isSpam: true,
          reason: `Marketing / Scam keyword detected ("${keyword}").`,
        };
      }
    }

    return { isSpam: false };
  }

  public static isOtpOrAuth(text: string): boolean {
    const lower = text.toLowerCase();
    return BankSmsParserService.OTP_KEYWORDS.some((kw) => lower.includes(kw));
  }

  public static detectBank(text: string, senderHeader?: string): { bankName: string; confidence: number } {
    const combined = `${senderHeader || ''} ${text}`.toLowerCase();

    for (const bank of BankSmsParserService.GLOBAL_KNOWN_BANKS) {
      for (const kw of bank.keywords) {
        if (combined.includes(kw)) {
          return { bankName: bank.name, confidence: 0.95 };
        }
      }
    }

    if (senderHeader && senderHeader.trim().length >= 3) {
      const cleanHeader = senderHeader.replace(/[^A-Za-z0-9]/g, ' ').trim();
      const firstWord = cleanHeader.split(/\s+/)[0];
      if (firstWord && firstWord.length >= 3) {
        return { bankName: BankSmsParserService.formatToSpacedUpperCamelCase(firstWord), confidence: 0.7 };
      }
    }

    const prefixMatch = text.match(/^\s*([A-Za-z0-9\s]{3,20}?)\s*(?:alert|bank|notice)?\s*:/i);
    if (prefixMatch && prefixMatch[1]) {
      return {
        bankName: BankSmsParserService.formatToSpacedUpperCamelCase(prefixMatch[1].trim()),
        confidence: 0.75,
      };
    }

    return { bankName: 'Bank Account', confidence: 0.4 };
  }

  public static extractCardSuffix(text: string): string | null {
    const patterns = [
      /(?:ending\s+(?:in\s+)?|ending\s*[:\s])\s*([0-9]{4})\b/i,
      /(?:card|acct?|account|a\/c)\s*(?:no\.?|num\.?)?\s*[:\s]*[*xX\.-]*([0-9]{4})\b/i,
      /[*xX\.-]{1,6}([0-9]{4})\b/,
      /\b([0-9]{4})\s*(?:is\s+debited|debited|spent|charged)/i,
    ];

    for (const pat of patterns) {
      const match = text.match(pat);
      if (match && match[1]) {
        return match[1];
      }
    }
    return null;
  }

  public static matchRegisteredWallet(
    cardSuffix: string | null,
    wallets: WalletModel[]
  ): WalletModel | null {
    if (!cardSuffix || !wallets || wallets.length === 0) {
      return null;
    }

    const cleanSuffix = cardSuffix.trim();

    for (const wallet of wallets) {
      const masked = wallet.cardNumberMasked || '';
      const digitsOnly = masked.replace(/\D/g, '');
      if (digitsOnly.endsWith(cleanSuffix) || masked.endsWith(cleanSuffix)) {
        return wallet;
      }
    }

    return null;
  }

  public static detectTransactionNature(text: string): 'EXPENSE' | 'SETTLEMENT' | null {
    const lower = text.toLowerCase();

    const settlementPatterns = [
      /payment\s+(?:of\s+)?(?:[\$\€\£\₹\¥]?\s*[\d,\.]+|\w+)?\s*(?:has\s+been\s+)?received/i,
      /payment\s+received\s+for/i,
      /(?:credited\s+towards|credited\s+to\s+your\s+credit\s+card|bill\s+payment\s+received)/i,
      /settlement\s+(?:of|processed)/i,
      /thank\s+you\s+for\s+(?:your\s+)?payment/i,
    ];

    for (const pat of settlementPatterns) {
      if (pat.test(lower)) {
        return 'SETTLEMENT';
      }
    }

    const expensePatterns = [
      /\b(?:debited|charged|spent|purchase|withdrawn|paid|sent)\b/i,
      /\b(?:transaction\s+of|used\s+for|payment\s+to)\b/i,
    ];

    for (const pat of expensePatterns) {
      if (pat.test(lower)) {
        return 'EXPENSE';
      }
    }

    return null;
  }

  public static extractAmount(
    text: string,
    cardSuffix?: string | null
  ): { amount: number; currencySymbol: string } | null {
    const currencyMap: Record<string, string> = {
      '$': '$',
      'usd': '$',
      'cad': 'C$',
      'aud': 'A$',
      'sgd': 'S$',
      '€': '€',
      'eur': '€',
      '£': '£',
      'gbp': '£',
      '₹': '₹',
      'rs': '₹',
      'rs.': '₹',
      'inr': '₹',
      '¥': '¥',
      'jpy': '¥',
      'cny': '¥',
      'chf': 'CHF',
      'aed': 'AED',
      'sar': 'SAR',
      'zł': 'zł',
      'kr': 'kr',
      'r$': 'R$',
    };

    const regex =
      /(?:(\$|€|£|¥|₹|C\$|A\$|R\$|zł|kr|CHF|AED|SAR|USD|EUR|GBP|INR|CAD|AUD|SGD|Rs\.?)\s*)?([0-9]{1,3}(?:[,\.][0-9]{3})*(?:[,\.][0-9]{1,2})|[0-9]+(?:[,\.][0-9]{1,2})?)\s*(?:(\$|€|£|¥|₹|EUR|USD|GBP|INR|CAD|AUD|CHF|AED)\b)?/i;

    const lower = text.toLowerCase();
    const actionIndex = lower.search(/\b(?:debited|credited|spent|charged|purchase|payment|sent|of|for|paid)\b/);
    const searchTarget = actionIndex >= 0 ? text.substring(actionIndex) : text;

    const matches = Array.from(searchTarget.matchAll(new RegExp(regex, 'gi')));
    
    // First pass: prefer numbers with explicit currency symbols and not equal to card suffix
    for (const m of matches) {
      const rawPrefix = (m[1] || '').trim().toLowerCase();
      const rawNumStr = (m[2] || '').trim();
      const rawSuffix = (m[3] || '').trim().toLowerCase();

      if (cardSuffix && rawNumStr === cardSuffix) {
        continue;
      }

      if (rawPrefix || rawSuffix) {
        const normalized = BankSmsParserService.normalizeNumericString(rawNumStr);
        if (normalized !== null && normalized > 0 && normalized <= 10000000) {
          let symbol = '₹';
          if (rawPrefix && currencyMap[rawPrefix]) {
            symbol = currencyMap[rawPrefix];
          } else if (rawSuffix && currencyMap[rawSuffix]) {
            symbol = currencyMap[rawSuffix];
          } else if (text.includes('$')) {
            symbol = '$';
          } else if (text.includes('€')) {
            symbol = '€';
          } else if (text.includes('£')) {
            symbol = '£';
          }
          return { amount: normalized, currencySymbol: symbol };
        }
      }
    }

    // Second pass: general valid number not equal to card suffix
    for (const m of matches) {
      const rawPrefix = (m[1] || '').trim().toLowerCase();
      const rawNumStr = (m[2] || '').trim();
      const rawSuffix = (m[3] || '').trim().toLowerCase();

      if (cardSuffix && rawNumStr === cardSuffix) {
        continue;
      }

      const normalized = BankSmsParserService.normalizeNumericString(rawNumStr);
      if (normalized !== null && normalized > 0 && normalized <= 10000000) {
        let symbol = '₹';
        if (rawPrefix && currencyMap[rawPrefix]) {
          symbol = currencyMap[rawPrefix];
        } else if (rawSuffix && currencyMap[rawSuffix]) {
          symbol = currencyMap[rawSuffix];
        } else if (text.includes('$')) {
          symbol = '$';
        } else if (text.includes('€')) {
          symbol = '€';
        } else if (text.includes('£')) {
          symbol = '£';
        }

        return { amount: normalized, currencySymbol: symbol };
      }
    }

    return null;
  }

  private static normalizeNumericString(raw: string): number | null {
    if (!raw) return null;

    if (raw.includes(',') && raw.includes('.')) {
      const lastComma = raw.lastIndexOf(',');
      const lastDot = raw.lastIndexOf('.');
      if (lastDot > lastComma) {
        // Anglo-American: 1,250.50
        const clean = raw.replace(/,/g, '');
        const val = parseFloat(clean);
        return isFinite(val) ? Math.round(val * 100) / 100 : null;
      } else {
        // European: 1.250,50
        const clean = raw.replace(/\./g, '').replace(',', '.');
        const val = parseFloat(clean);
        return isFinite(val) ? Math.round(val * 100) / 100 : null;
      }
    }

    if (raw.includes(',')) {
      const parts = raw.split(',');
      if (parts[parts.length - 1].length <= 2) {
        // European comma decimal e.g. 24,50
        const clean = raw.replace(',', '.');
        const val = parseFloat(clean);
        return isFinite(val) ? Math.round(val * 100) / 100 : null;
      } else {
        // Thousand separator e.g. 1,000
        const clean = raw.replace(/,/g, '');
        const val = parseFloat(clean);
        return isFinite(val) ? Math.round(val * 100) / 100 : null;
      }
    }

    const val = parseFloat(raw);
    return isFinite(val) ? Math.round(val * 100) / 100 : null;
  }

  public static formatToSpacedUpperCamelCase(text: string): string {
    if (!text) return '';

    let cleaned = text.replace(/[\u0000-\u001F\u007F<>\#\*\_]/g, ' ').trim();

    cleaned = cleaned.replace(/\b(ltd|pvt|inc|llc|corp|co|pos|e-?com|txn|ref|vpa|terminal|store|shop)\b/gi, '');

    for (const loc of BankSmsParserService.LOCATION_WORDS) {
      const locRegex = new RegExp(`\\b${loc}\\b`, 'gi');
      cleaned = cleaned.replace(locRegex, '');
    }

    cleaned = cleaned.replace(/starbucks/gi, 'Star bucks');

    const words = cleaned.split(/[\s\-_\/]+/).filter((w) => w.length > 0);
    if (words.length === 0) {
      return 'Expense';
    }

    const formattedWords = words.map((w) => {
      const lower = w.toLowerCase();
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    });

    return formattedWords.join(' ').trim();
  }

  public static extractMerchant(text: string): string {
    const merchantPatterns = [
      /(?:at|to|towards|for)\s+([A-Za-z0-9\s\.\&\-]{3,35}?)(?:\s+(?:with|on|from|ref|avl|avbl|bal|ending|via)\b|[,\.]|$)/i,
      /(?:info\s*[:\-]|vpa\s*[:\-])\s*([A-Za-z0-9\s\.\&\-]{3,30}?)(?:\s+(?:on|ref|avl|bal)\b|[,\.]|$)/i,
      /(?:paid\s+to|charged\s+by|spent\s+at)\s+([A-Za-z0-9\s\.\&\-]{3,35}?)(?:\s+(?:on|with|from|ending)\b|[,\.]|$)/i,
    ];

    for (const pat of merchantPatterns) {
      const match = text.match(pat);
      if (match && match[1]) {
        const rawCandidate = match[1].trim();
        if (
          !rawCandidate.toLowerCase().includes('card') &&
          !rawCandidate.toLowerCase().includes('account') &&
          !rawCandidate.toLowerCase().includes('bank') &&
          rawCandidate.length >= 2
        ) {
          return BankSmsParserService.formatToSpacedUpperCamelCase(rawCandidate);
        }
      }
    }

    return 'Card Expense';
  }

  public static inferCategory(
    merchantTitle: string,
    categories: CategoryModel[]
  ): { categoryId: string; categoryName: string } {
    const lower = merchantTitle.toLowerCase();

    const categoryKeywords: Record<string, string[]> = {
      'cat-food': ['star', 'bucks', 'coffee', 'swiggy', 'zomato', 'uber eats', 'doordash', 'mcdonald', 'burger', 'cafe', 'restaurant', 'pizza', 'diner'],
      'cat-shopping': ['amazon', 'walmart', 'target', 'flipkart', 'ebay', 'apple', 'store', 'mall', 'clothing', 'zara', 'croma', 'ikea', 'carrefour', 'tesco', 'coles'],
      'cat-transport': ['uber', 'lyft', 'ola', 'grab', 'metro', 'train', 'rail', 'transit', 'flight', 'airline', 'fuel', 'petrol', 'shell', 'bp', 'chevron', 'gas'],
      'cat-entertainment': ['netflix', 'spotify', 'disney', 'hulu', 'cinema', 'theatre', 'prime', 'steam', 'playstation', 'ticket'],
      'cat-health': ['pharmacy', 'hospital', 'clinic', 'medical', 'cvs', 'walgreens', 'boots', 'doctor', 'apollo'],
      'cat-bills': ['electric', 'water', 'internet', 'broadband', 'telecom', 'verizon', 'at&t', 'vodafone', 'airtel', 'utility'],
    };

    for (const [catId, kws] of Object.entries(categoryKeywords)) {
      if (kws.some((kw) => lower.includes(kw))) {
        const found = categories.find((c) => c.id === catId);
        if (found) {
          return { categoryId: found.id, categoryName: found.name };
        }
      }
    }

    const defaultCat =
      categories.find((c) => c.type === 'EXPENSE' || c.type === 'BOTH') || categories[0];
    return {
      categoryId: defaultCat?.id || 'cat-food',
      categoryName: defaultCat?.name || 'General Expense',
    };
  }

  public static parseMessage(
    rawText: string,
    registeredWallets: WalletModel[],
    categories: CategoryModel[] = [],
    senderHeader?: string,
    currentIncomingOnlyTimestamp?: number
  ): ParsedBankMessageResult {
    const cleanText = rawText.replace(/[\u0000-\u001F\u007F]/g, '').trim();

    if (!cleanText) {
      return {
        success: false,
        status: 'UNRECOGNIZED_FORMAT',
        rejectionReason: 'Empty message content.',
        rawMessage: rawText,
      };
    }

    const spamCheck = BankSmsParserService.isSpamOrPhishing(cleanText);
    if (spamCheck.isSpam) {
      return {
        success: false,
        status: 'SPAM_OR_PHISHING',
        rejectionReason: spamCheck.reason,
        rawMessage: cleanText,
      };
    }

    if (BankSmsParserService.isOtpOrAuth(cleanText)) {
      return {
        success: false,
        status: 'OTP_OR_AUTH',
        rejectionReason: 'One-Time Password (OTP) or authentication message. Discarded immediately.',
        rawMessage: cleanText,
      };
    }

    const nature = BankSmsParserService.detectTransactionNature(cleanText);
    if (!nature) {
      return {
        success: false,
        status: 'UNRECOGNIZED_FORMAT',
        rejectionReason: 'No debit, expense, or card settlement activity detected in message.',
        rawMessage: cleanText,
      };
    }

    const cardSuffix = BankSmsParserService.extractCardSuffix(cleanText);
    const matchedWallet = BankSmsParserService.matchRegisteredWallet(cardSuffix, registeredWallets);

    if (!matchedWallet) {
      const suffixText = cardSuffix ? `ending in ${cardSuffix}` : 'with unknown card number';
      return {
        success: false,
        status: 'CARD_NOT_REGISTERED',
        cardSuffix: cardSuffix || undefined,
        rejectionReason: `Card ${suffixText} is not registered in your wallets. Message discarded per security whitelist.`,
        rawMessage: cleanText,
      };
    }

    const amountObj = BankSmsParserService.extractAmount(cleanText, cardSuffix);
    if (!amountObj) {
      return {
        success: false,
        status: 'UNRECOGNIZED_FORMAT',
        rejectionReason: 'Could not extract valid transaction amount from message.',
        rawMessage: cleanText,
      };
    }

    const bankInfo = BankSmsParserService.detectBank(cleanText, senderHeader);

    if (nature === 'SETTLEMENT') {
      const merchantTitle = `${bankInfo.bankName} Bill Settlement`;
      return {
        success: true,
        status: 'PARSED_SETTLEMENT',
        bankName: bankInfo.bankName,
        cardSuffix: cardSuffix || undefined,
        matchedWallet,
        transactionType: 'SETTLEMENT',
        amount: amountObj.amount,
        currencySymbol: amountObj.currencySymbol,
        merchantTitle,
        categoryName: 'Card Settlement',
        rawMessage: cleanText,
        timestamp: new Date().toISOString(),
      };
    }

    const merchantTitle = BankSmsParserService.extractMerchant(cleanText);
    const catInfo = BankSmsParserService.inferCategory(merchantTitle, categories);

    return {
      success: true,
      status: 'PARSED_EXPENSE',
      bankName: bankInfo.bankName,
      cardSuffix: cardSuffix || undefined,
      matchedWallet,
      transactionType: 'EXPENSE',
      amount: amountObj.amount,
      currencySymbol: amountObj.currencySymbol,
      merchantTitle,
      suggestedCategoryId: catInfo.categoryId,
      categoryName: catInfo.categoryName,
      rawMessage: cleanText,
      timestamp: new Date().toISOString(),
    };
  }
}
