import { Platform } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import {
  SplitGroupModel,
  SplitPersonModel,
  SplitExpenseModel,
  SplitSettlementModel,
  SplitPoolTransactionModel,
} from '../types/splitwise';
import { SplitwisePdfReportBuilder } from './SplitwisePdfReportBuilder';

export class SplitwisePdfReportService {
  private static getScopedExportDirectory(): string {
    const rawDir = FileSystem.cacheDirectory || FileSystem.documentDirectory || '';
    if (!rawDir) {
      throw new Error('App cache directory is unavailable for PDF export.');
    }
    return rawDir.endsWith('/') ? rawDir : `${rawDir}/`;
  }

  private static async renderAndShareHtml(html: string, rawFileTitle: string): Promise<string> {
    if (Platform.OS === 'web') {
      await Print.printAsync({ html });
      return 'web-print';
    }

    const { uri, base64 } = await Print.printToFileAsync({ html, base64: true });
    const safeFilename = SplitwisePdfReportBuilder.sanitizePdfFilename(rawFileTitle);
    const scopedDir = SplitwisePdfReportService.getScopedExportDirectory();
    const targetUri = `${scopedDir}${safeFilename}`;

    if (base64) {
      await FileSystem.writeAsStringAsync(targetUri, base64, {
        encoding: FileSystem.EncodingType.Base64,
      });
      if (uri && uri !== targetUri) {
        try {
          await FileSystem.deleteAsync(uri, { idempotent: true });
        } catch {
          // Best-effort cleanup; ignore when raw temp path is outside Expo Go sandbox scope.
        }
      }
    } else if (uri) {
      try {
        await FileSystem.copyAsync({ from: uri, to: targetUri });
      } catch {
        throw new Error(
          'Unable to stage PDF into the app export directory for sharing. Please try again.'
        );
      }
    } else {
      throw new Error('PDF generation did not produce a readable file.');
    }

    const fileInfo = await FileSystem.getInfoAsync(targetUri);
    if (!fileInfo.exists) {
      throw new Error('Generated PDF report could not be verified before sharing.');
    }

    const canShare = await Sharing.isAvailableAsync();
    if (!canShare) {
      throw new Error('Sharing is not available on this device.');
    }

    await Sharing.shareAsync(targetUri, {
      mimeType: 'application/pdf',
      dialogTitle: `Share ${safeFilename}`,
      UTI: 'com.adobe.pdf',
    });

    return targetUri;
  }

  public static async exportGroupReportPdf(params: {
    group: SplitGroupModel;
    people: SplitPersonModel[];
    expenses: SplitExpenseModel[];
    settlements: SplitSettlementModel[];
    poolTransactions?: SplitPoolTransactionModel[];
    currencySymbol: string;
  }): Promise<string> {
    const html = SplitwisePdfReportBuilder.buildGroupReportHtml(params);
    return await SplitwisePdfReportService.renderAndShareHtml(html, params.group.name);
  }

  public static async exportOverallOverviewPdf(params: {
    groups: SplitGroupModel[];
    people: SplitPersonModel[];
    expenses: SplitExpenseModel[];
    settlements: SplitSettlementModel[];
    poolTransactions?: SplitPoolTransactionModel[];
    currencySymbol: string;
  }): Promise<string> {
    const html = SplitwisePdfReportBuilder.buildOverallOverviewReportHtml(params);
    return await SplitwisePdfReportService.renderAndShareHtml(html, 'Overall_Summary');
  }
}
