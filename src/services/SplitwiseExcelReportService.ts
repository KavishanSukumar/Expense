import { Platform } from 'react-native';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import {
  SplitGroupModel,
  SplitPersonModel,
  SplitExpenseModel,
  SplitSettlementModel,
  SplitPoolTransactionModel,
} from '../types/splitwise';
import { SplitwiseExcelReportBuilder } from './SplitwiseExcelReportBuilder';

export class SplitwiseExcelReportService {
  private static readonly XLSX_MIME_TYPE =
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  private static readonly XLSX_UTI = 'org.openxmlformats.spreadsheetml.sheet';

  private static getScopedExportDirectory(): string {
    const rawDir = FileSystem.cacheDirectory || FileSystem.documentDirectory || '';
    if (!rawDir) {
      throw new Error('App cache directory is unavailable for Excel export.');
    }
    return rawDir.endsWith('/') ? rawDir : `${rawDir}/`;
  }

  private static triggerWebDownload(base64Workbook: string, safeFilename: string): string {
    const bytes = SplitwiseExcelReportBuilder.base64ToBytes(base64Workbook);
    const webGlobal = globalThis as unknown as {
      Blob?: new (parts: Uint8Array[], options: { type: string }) => unknown;
      URL?: {
        createObjectURL?: (blob: unknown) => string;
        revokeObjectURL?: (url: string) => void;
      };
      document?: {
        createElement?: (tag: string) => {
          href: string;
          download: string;
          click: () => void;
        };
      };
    };

    if (
      !webGlobal.Blob ||
      !webGlobal.URL?.createObjectURL ||
      !webGlobal.document?.createElement
    ) {
      throw new Error('Browser file download APIs are unavailable.');
    }

    const blob = new webGlobal.Blob([bytes], {
      type: SplitwiseExcelReportService.XLSX_MIME_TYPE,
    });
    const objectUrl = webGlobal.URL.createObjectURL(blob);
    try {
      const anchor = webGlobal.document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = safeFilename;
      anchor.click();
    } finally {
      if (webGlobal.URL.revokeObjectURL) {
        webGlobal.URL.revokeObjectURL(objectUrl);
      }
    }
    return `web-download:${safeFilename}`;
  }

  private static async writeAndShareWorkbook(
    base64Workbook: string,
    rawFileTitle: string
  ): Promise<string> {
    const safeFilename = SplitwiseExcelReportBuilder.sanitizeExcelFilename(rawFileTitle);

    if (Platform.OS === 'web') {
      return SplitwiseExcelReportService.triggerWebDownload(base64Workbook, safeFilename);
    }

    const scopedDir = SplitwiseExcelReportService.getScopedExportDirectory();
    const targetUri = `${scopedDir}${safeFilename}`;

    await FileSystem.writeAsStringAsync(targetUri, base64Workbook, {
      encoding: FileSystem.EncodingType.Base64,
    });

    const fileInfo = await FileSystem.getInfoAsync(targetUri);
    if (!fileInfo.exists) {
      throw new Error('Generated Excel workbook could not be verified before sharing.');
    }

    const canShare = await Sharing.isAvailableAsync();
    if (!canShare) {
      throw new Error('Sharing is not available on this device.');
    }

    await Sharing.shareAsync(targetUri, {
      mimeType: SplitwiseExcelReportService.XLSX_MIME_TYPE,
      dialogTitle: `Share ${safeFilename}`,
      UTI: SplitwiseExcelReportService.XLSX_UTI,
    });

    return targetUri;
  }

  public static async exportGroupReportExcel(params: {
    group: SplitGroupModel;
    people: SplitPersonModel[];
    expenses: SplitExpenseModel[];
    settlements: SplitSettlementModel[];
    poolTransactions?: SplitPoolTransactionModel[];
    currencySymbol: string;
  }): Promise<string> {
    const base64Workbook = SplitwiseExcelReportBuilder.buildGroupWorkbookBase64(params);
    return await SplitwiseExcelReportService.writeAndShareWorkbook(
      base64Workbook,
      params.group.name
    );
  }

  public static async exportOverallOverviewExcel(params: {
    groups: SplitGroupModel[];
    people: SplitPersonModel[];
    expenses: SplitExpenseModel[];
    settlements: SplitSettlementModel[];
    poolTransactions?: SplitPoolTransactionModel[];
    currencySymbol: string;
  }): Promise<string> {
    const base64Workbook = SplitwiseExcelReportBuilder.buildOverallWorkbookBase64(params);
    return await SplitwiseExcelReportService.writeAndShareWorkbook(
      base64Workbook,
      'Overall_Summary'
    );
  }
}
