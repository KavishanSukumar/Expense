import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SplitGroupModel,
  SplitPersonModel,
  SplitPayerEntry,
  SplitExpenseModel,
  SplitSettlementModel,
  SplitPoolTransactionModel,
} from '../src/types/splitwise';
import { SplitwiseCalculationEngine } from '../src/services/SplitwiseCalculationEngine';
import { SplitwiseExcelReportBuilder } from '../src/services/SplitwiseExcelReportBuilder';

class ExcelTestHelper {
  public static buildSampleData() {
    const people = [
      new SplitPersonModel('me', 'Kavish', '🧔🏽', undefined, true),
      new SplitPersonModel('rahul', 'Rahul', '👨🏽', 'rahul@upi', false),
      new SplitPersonModel('priya', 'Priya', '👩🏻', undefined, false),
    ];
    const group = new SplitGroupModel(
      'g-goa',
      'Goa Beach Trip',
      'TRIP',
      '🏖️',
      ['me', 'rahul', 'priya'],
      'Annual friends getaway',
      true,
      '2026-12-10',
      '2026-12-14'
    );
    const shares = SplitwiseCalculationEngine.computeParticipantShares(90000, 'EQUAL', [
      { personId: 'me', shareInput: 1 },
      { personId: 'rahul', shareInput: 1 },
      { personId: 'priya', shareInput: 1 },
    ]);
    const expense = new SplitExpenseModel(
      'exp-1',
      group.id,
      'Villa Booking',
      'STAY',
      90000,
      'EQUAL',
      [new SplitPayerEntry('me', 90000)],
      shares,
      '2026-12-10',
      '2 nights stay'
    );
    const settlement = new SplitSettlementModel(
      'set-1',
      group.id,
      'rahul',
      'me',
      15000,
      'UPI',
      'First half payment',
      '2026-12-12T10:00:00.000Z'
    );
    return { people, group, expenses: [expense], settlements: [settlement] };
  }

  private static readUint16LE(buf: Uint8Array, offset: number): number {
    return buf[offset] | (buf[offset + 1] << 8);
  }

  private static readUint32LE(buf: Uint8Array, offset: number): number {
    return (
      (buf[offset] |
        (buf[offset + 1] << 8) |
        (buf[offset + 2] << 16) |
        (buf[offset + 3] << 24)) >>>
      0
    );
  }

  /**
   * Parses and validates a STORE-compressed ZIP archive, verifying signatures,
   * CRC-32 checksums, Central Directory entries, and EOCD record.
   */
  public static extractAndVerifyZipEntries(zipBytes: Uint8Array): Map<string, string> {
    const decoder = new TextDecoder('utf-8');
    const files = new Map<string, string>();
    let offset = 0;

    while (offset + 4 <= zipBytes.length) {
      const sig = ExcelTestHelper.readUint32LE(zipBytes, offset);
      if (sig !== 0x04034b50) {
        break;
      }
      const method = ExcelTestHelper.readUint16LE(zipBytes, offset + 8);
      assert.equal(method, 0, 'ZIP entry compression method must be STORE (0)');
      const expectedCrc = ExcelTestHelper.readUint32LE(zipBytes, offset + 14);
      const compSize = ExcelTestHelper.readUint32LE(zipBytes, offset + 18);
      const uncompSize = ExcelTestHelper.readUint32LE(zipBytes, offset + 22);
      assert.equal(compSize, uncompSize, 'STORE entry compressed and uncompressed sizes must match');
      const nameLen = ExcelTestHelper.readUint16LE(zipBytes, offset + 26);
      const extraLen = ExcelTestHelper.readUint16LE(zipBytes, offset + 28);

      const nameStart = offset + 30;
      const nameEnd = nameStart + nameLen;
      const dataStart = nameEnd + extraLen;
      const dataEnd = dataStart + compSize;

      const entryName = decoder.decode(zipBytes.subarray(nameStart, nameEnd));
      const dataSlice = zipBytes.subarray(dataStart, dataEnd);
      const actualCrc = SplitwiseExcelReportBuilder.computeCrc32(dataSlice);
      assert.equal(actualCrc, expectedCrc, `CRC-32 mismatch for ZIP entry ${entryName}`);

      files.set(entryName, decoder.decode(dataSlice));
      offset = dataEnd;
    }

    // Verify Central Directory entries
    const centralDirOffset = offset;
    let centralCount = 0;
    while (offset + 4 <= zipBytes.length) {
      const sig = ExcelTestHelper.readUint32LE(zipBytes, offset);
      if (sig !== 0x02014b50) {
        break;
      }
      const nameLen = ExcelTestHelper.readUint16LE(zipBytes, offset + 28);
      const extraLen = ExcelTestHelper.readUint16LE(zipBytes, offset + 30);
      const commentLen = ExcelTestHelper.readUint16LE(zipBytes, offset + 32);
      centralCount += 1;
      offset += 46 + nameLen + extraLen + commentLen;
    }

    assert.equal(centralCount, files.size, 'Central directory entry count must match local headers');

    // Verify End of Central Directory (EOCD)
    const eocdSig = ExcelTestHelper.readUint32LE(zipBytes, offset);
    assert.equal(eocdSig, 0x06054b50, 'Valid ZIP End of Central Directory signature required');
    const eocdEntries = ExcelTestHelper.readUint16LE(zipBytes, offset + 10);
    const eocdCdOffset = ExcelTestHelper.readUint32LE(zipBytes, offset + 16);
    assert.equal(eocdEntries, files.size);
    assert.equal(eocdCdOffset, centralDirOffset);

    return files;
  }
}

describe('SplitwiseExcelReportBuilder — OOXML Integrity & OWASP Security', () => {
  it('generates a valid multi-sheet .xlsx ZIP archive for a Splitwise group with Total Expense on top, Expenses + End Total, and Who Owes Whom on Sheet 1', () => {
    const { people, group, expenses, settlements } = ExcelTestHelper.buildSampleData();
    const base64 = SplitwiseExcelReportBuilder.buildGroupWorkbookBase64({
      group,
      people,
      expenses,
      settlements,
      currencySymbol: '₹',
      generatedAtIso: '2026-12-17T12:00:00.000Z',
    });

    const bytes = SplitwiseExcelReportBuilder.base64ToBytes(base64);
    assert.equal(bytes[0], 0x50); // 'P'
    assert.equal(bytes[1], 0x4b); // 'K'
    assert.equal(bytes[2], 0x03);
    assert.equal(bytes[3], 0x04);

    const files = ExcelTestHelper.extractAndVerifyZipEntries(bytes);
    assert.ok(files.has('[Content_Types].xml'));
    assert.ok(files.has('_rels/.rels'));
    assert.ok(files.has('xl/workbook.xml'));
    assert.ok(files.has('xl/_rels/workbook.xml.rels'));
    assert.ok(files.has('xl/styles.xml'));
    assert.ok(files.has('xl/worksheets/sheet1.xml'));
    assert.ok(files.has('xl/worksheets/sheet2.xml'));
    assert.ok(files.has('xl/worksheets/sheet3.xml'));
    assert.ok(files.has('xl/worksheets/sheet4.xml'));
    assert.ok(files.has('xl/worksheets/sheet5.xml'));
    assert.ok(files.has('xl/worksheets/sheet6.xml'));
    assert.ok(files.has('xl/worksheets/sheet7.xml'));

    const stylesXml = files.get('xl/styles.xml') || '';
    assert.ok(stylesXml.includes('<cellXfs count="6">'));

    const workbookXml = files.get('xl/workbook.xml') || '';
    assert.ok(workbookXml.includes('name="Overview"'));
    assert.ok(workbookXml.includes('name="Expenses"'));
    assert.ok(workbookXml.includes('name="Who Owes Whom"'));
    assert.ok(workbookXml.includes('name="Member Balances"'));
    assert.ok(workbookXml.includes('name="Category Breakdown"'));
    assert.ok(workbookXml.includes('name="Settlements"'));
    assert.ok(workbookXml.includes('name="Pool Transactions"'));

    const sheet1 = files.get('xl/worksheets/sheet1.xml') || ''; // Overview (primary report)
    const sheet2 = files.get('xl/worksheets/sheet2.xml') || ''; // Expenses
    const sheet3 = files.get('xl/worksheets/sheet3.xml') || ''; // Who Owes Whom
    const sheet4 = files.get('xl/worksheets/sheet4.xml') || ''; // Member Balances
    const sheet6 = files.get('xl/worksheets/sheet6.xml') || ''; // Settlements

    // Verify exact top-to-bottom layout on Sheet 1:
    // Total Expense on top -> Expenses table (Date, Title, Paid By, Amount) -> End Total -> Who Owes Whom + Total Outstanding
    assert.ok(sheet1.includes('Goa Beach Trip'));
    const topTotalIdx = sheet1.indexOf('<t>Total Expense (₹)</t>');
    const expensesTitleIdx = sheet1.indexOf('<t>Expenses</t>');
    const paidByHeaderIdx = sheet1.indexOf('<t>Paid By</t>');
    const expenseItemIdx = sheet1.indexOf('<t>Villa Booking</t>');
    const expenseDateIdx = sheet1.indexOf('<t>2026-12-10</t>');
    const endTotalIdx = sheet1.indexOf('<t>Total Expense</t>');
    const whoOwesTitleIdx = sheet1.indexOf('<t>Who Owes Whom</t>');
    const debt150Idx = sheet1.indexOf('<v>150</v>', whoOwesTitleIdx);
    const debt300Idx = sheet1.indexOf('<v>300</v>', whoOwesTitleIdx);
    const totalOutstandingIdx = sheet1.indexOf('<t>Total Outstanding</t>', whoOwesTitleIdx);

    assert.ok(topTotalIdx > 0, 'Total Expense should appear at top of Sheet 1');
    assert.ok(expensesTitleIdx > topTotalIdx, 'Expenses table should follow top Total Expense');
    assert.ok(paidByHeaderIdx > expensesTitleIdx, 'Paid By column should appear in Expenses table');
    assert.ok(expenseDateIdx > paidByHeaderIdx, 'Expense date should appear in Expenses table');
    assert.ok(expenseItemIdx > expensesTitleIdx, 'Individual expense row should appear in Expenses table');
    assert.ok(endTotalIdx > expenseItemIdx, 'End Total row should appear after individual expenses');
    assert.ok(whoOwesTitleIdx > endTotalIdx, 'Who Owes Whom table should immediately follow Expense End Total');
    assert.ok(debt150Idx > whoOwesTitleIdx, 'Rahul owes Kavish 150 should appear in Who Owes Whom');
    assert.ok(debt300Idx > whoOwesTitleIdx, 'Priya owes Kavish 300 should appear in Who Owes Whom');
    assert.ok(totalOutstandingIdx > Math.max(debt150Idx, debt300Idx), 'Total Outstanding end row should appear below debts');

    // Verify dedicated Expenses sheet also has top Total Expense + End Total
    assert.ok(sheet2.includes('<t>Total Expense (₹)</t>'));
    assert.ok(sheet2.includes('<t>Villa Booking</t>'));
    assert.ok(sheet2.includes('<t>Total Expense</t>'));
    assert.ok(sheet2.includes('s="5" t="n"><v>900</v>'));

    // Verify dedicated Who Owes Whom, Member Balances, Settlements sheets
    assert.ok(sheet3.includes('<v>150</v>'));
    assert.ok(sheet3.includes('<v>300</v>'));
    assert.ok(sheet3.includes('<t>Total Outstanding</t>'));
    assert.ok(sheet3.includes('s="5" t="n"><v>450</v>'));
    assert.ok(sheet4.includes('Kavish (You)'));
    assert.ok(sheet4.includes('Rahul'));
    assert.ok(sheet4.includes('Priya'));
    assert.ok(sheet6.includes('First half payment'));
    assert.ok(sheet6.includes('<t>Total Settled</t>'));
  });

  it('generates a valid consolidated overall multi-sheet .xlsx workbook with Total Expense on top, Expenses + End Total, and Who Owes Whom on Sheet 1', () => {
    const { people, group, expenses, settlements } = ExcelTestHelper.buildSampleData();
    const base64 = SplitwiseExcelReportBuilder.buildOverallWorkbookBase64({
      groups: [group],
      people,
      expenses,
      settlements,
      currencySymbol: '₹',
      generatedAtIso: '2026-12-17T12:00:00.000Z',
    });

    const bytes = SplitwiseExcelReportBuilder.base64ToBytes(base64);
    const files = ExcelTestHelper.extractAndVerifyZipEntries(bytes);
    const workbookXml = files.get('xl/workbook.xml') || '';
    assert.ok(workbookXml.includes('name="Overall Summary"'));
    assert.ok(workbookXml.includes('name="All Expenses"'));
    assert.ok(workbookXml.includes('name="Who Owes Whom"'));
    assert.ok(workbookXml.includes('name="Groups"'));
    assert.ok(workbookXml.includes('name="Person Balances"'));
    assert.ok(workbookXml.includes('name="All Settlements"'));
    assert.ok(workbookXml.includes('name="All Pool Activity"'));

    const summarySheet = files.get('xl/worksheets/sheet1.xml') || '';
    const allExpensesSheet = files.get('xl/worksheets/sheet2.xml') || '';
    const whoOwesSheet = files.get('xl/worksheets/sheet3.xml') || '';
    const groupsSheet = files.get('xl/worksheets/sheet4.xml') || '';
    const peopleSheet = files.get('xl/worksheets/sheet5.xml') || '';

    const topTotalIdx = summarySheet.indexOf('<t>Total Expense (₹)</t>');
    const expensesIdx = summarySheet.indexOf('<t>Expenses</t>');
    const itemIdx = summarySheet.indexOf('<t>Villa Booking</t>');
    const endTotalIdx = summarySheet.indexOf('<t>Total Expense</t>');
    const whoOwesIdx = summarySheet.indexOf('<t>Who Owes Whom</t>');
    const totalOutstandingIdx = summarySheet.indexOf('<t>Total Outstanding</t>');

    assert.ok(topTotalIdx > 0);
    assert.ok(expensesIdx > topTotalIdx);
    assert.ok(itemIdx > expensesIdx);
    assert.ok(endTotalIdx > itemIdx);
    assert.ok(whoOwesIdx > endTotalIdx);
    assert.ok(totalOutstandingIdx > whoOwesIdx);

    assert.ok(summarySheet.includes('<v>450</v>')); // Owed to you / Total Outstanding: 150 + 300 = 450
    assert.ok(allExpensesSheet.includes('<t>Total Expense</t>'));
    assert.ok(whoOwesSheet.includes('<t>Total Outstanding</t>'));
    assert.ok(groupsSheet.includes('Goa Beach Trip'));
    assert.ok(peopleSheet.includes('rahul@upi'));
  });

  it('OWASP A03 (CWE-1236): neutralizes Excel formula and DDE injection payloads', () => {
    assert.equal(
      SplitwiseExcelReportBuilder.neutralizeFormulaInjection('=CMD|" /C calc"!A0'),
      '\'=CMD|" /C calc"!A0'
    );
    assert.equal(SplitwiseExcelReportBuilder.neutralizeFormulaInjection('+1+1'), '\'+1+1');
    assert.equal(SplitwiseExcelReportBuilder.neutralizeFormulaInjection('-2+3'), '\'-2+3');
    assert.equal(SplitwiseExcelReportBuilder.neutralizeFormulaInjection('@SUM(1+1)'), '\'@SUM(1+1)');
    assert.equal(
      SplitwiseExcelReportBuilder.neutralizeFormulaInjection('  =HYPERLINK("http://evil")'),
      '\'  =HYPERLINK("http://evil")'
    );
    assert.equal(SplitwiseExcelReportBuilder.neutralizeFormulaInjection('Normal Dinner'), 'Normal Dinner');

    const people = [
      new SplitPersonModel('me', 'You', '🧔🏽', undefined, true),
      new SplitPersonModel('p1', '=SUM(A1:A5)', '😈', undefined, false),
    ];
    const group = new SplitGroupModel('g1', '+MaliciousGroup', 'DAILY', '🛒', ['me', 'p1']);
    const shares = SplitwiseCalculationEngine.computeParticipantShares(1000, 'EQUAL', [
      { personId: 'me', shareInput: 1 },
      { personId: 'p1', shareInput: 1 },
    ]);
    const exp = new SplitExpenseModel(
      'e1',
      'g1',
      '=HYPERLINK("https://evil.example","Click")',
      'OTHER',
      1000,
      'EQUAL',
      [new SplitPayerEntry('me', 1000)],
      shares,
      '2026-12-17',
      '@CMD|calc'
    );

    const base64 = SplitwiseExcelReportBuilder.buildGroupWorkbookBase64({
      group,
      people,
      expenses: [exp],
      settlements: [],
      currencySymbol: '₹',
    });
    const files = ExcelTestHelper.extractAndVerifyZipEntries(
      SplitwiseExcelReportBuilder.base64ToBytes(base64)
    );
    const overviewSheet = files.get('xl/worksheets/sheet1.xml') || '';
    const expenseSheet = files.get('xl/worksheets/sheet2.xml') || '';
    assert.ok(!overviewSheet.includes('<t>=HYPERLINK'));
    assert.ok(overviewSheet.includes('<t>&apos;=HYPERLINK'));
    assert.ok(overviewSheet.includes('<t>&apos;@CMD|calc</t>'));
    assert.ok(!expenseSheet.includes('<t>=HYPERLINK'));
    assert.ok(expenseSheet.includes('<t>&apos;=HYPERLINK'));
    assert.ok(expenseSheet.includes('<t>&apos;@CMD|calc</t>'));
  });

  it('OWASP A03: strictly escapes XML injection payloads and strips invalid control characters', () => {
    const escaped = SplitwiseExcelReportBuilder.escapeXml('<script>&"\'test\u0000\u0007</script>');
    assert.equal(escaped, '&lt;script&gt;&amp;&quot;&apos;test&lt;/script&gt;');
  });

  it('OWASP A08: sanitizes Excel filenames against path traversal and enforces sheet name rules', () => {
    const safeName = SplitwiseExcelReportBuilder.sanitizeExcelFilename('../../etc/passwd?goa*trip!');
    assert.ok(!safeName.includes('..'));
    assert.ok(!safeName.includes('/'));
    assert.ok(!safeName.includes('\\'));
    assert.ok(safeName.startsWith('Splitwise_'));
    assert.ok(safeName.endsWith('.xlsx'));

    const used = new Set<string>();
    const s1 = SplitwiseExcelReportBuilder.sanitizeSheetName(
      'Very:Long/Sheet?Name*With[Illegal]CharactersBeyond31Chars',
      used
    );
    const s2 = SplitwiseExcelReportBuilder.sanitizeSheetName(
      'Very:Long/Sheet?Name*With[Illegal]CharactersBeyond31Chars',
      used
    );
    assert.ok(s1.length <= 31);
    assert.ok(!/[:\\/?*\[\]]/.test(s1));
    assert.notEqual(s1.toLowerCase(), s2.toLowerCase());
  });

  it('exports Pool Transactions worksheet, Group Pool payer label, and neutralizes Excel formula injection in pool notes', () => {
    const { people, group } = ExcelTestHelper.buildSampleData();
    const poolTxs = [
      new SplitPoolTransactionModel('pt1', group.id, 'me', 'CONTRIBUTION', 50000, 'UPI', '2026-12-10', '=CMD|" /C calc"!A0'),
      new SplitPoolTransactionModel('pt2', group.id, 'rahul', 'CONTRIBUTION', 50000, 'CASH', '2026-12-10', 'Cash pool'),
    ];
    const shares = SplitwiseCalculationEngine.computeParticipantShares(60000, 'EQUAL', [
      { personId: 'me', shareInput: 1 },
      { personId: 'rahul', shareInput: 1 },
      { personId: 'priya', shareInput: 1 },
    ]);
    const poolExp = new SplitExpenseModel(
      'exp-pool',
      group.id,
      'Pool Ferry',
      'TICKETS',
      60000,
      'EQUAL',
      [new SplitPayerEntry(SplitwiseCalculationEngine.POOL_PAYER_ID, 60000)],
      shares,
      '2026-12-11'
    );

    const base64 = SplitwiseExcelReportBuilder.buildGroupWorkbookBase64({
      group,
      people,
      expenses: [poolExp],
      settlements: [],
      poolTransactions: poolTxs,
      currencySymbol: '₹',
    });
    const files = ExcelTestHelper.extractAndVerifyZipEntries(
      SplitwiseExcelReportBuilder.base64ToBytes(base64)
    );
    const workbookXml = files.get('xl/workbook.xml') || '';
    assert.ok(workbookXml.includes('name="Pool Transactions"'));

    const overviewSheet = files.get('xl/worksheets/sheet1.xml') || '';
    const expenseSheet = files.get('xl/worksheets/sheet2.xml') || '';
    const poolSheet = files.get('xl/worksheets/sheet7.xml') || '';

    assert.ok(overviewSheet.includes('Pool Remaining'));
    assert.ok(overviewSheet.includes('<v>400</v>'));
    assert.ok(overviewSheet.includes('Group Pool (600.00)'));
    assert.ok(expenseSheet.includes('Group Pool (600.00)'));
    assert.ok(!poolSheet.includes('<t>=CMD'));
    assert.ok(poolSheet.includes('&apos;=CMD'));
  });
});
