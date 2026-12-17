import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DateUtils } from '../src/utils/DateUtils';

class DateUtilsTestHelper {
  public static simulateHomeScreenIsDueToday(
    estimatedPaymentDate: string,
    referenceNow: Date
  ): boolean {
    if (!estimatedPaymentDate) return false;
    const year = referenceNow.getFullYear();
    const month = String(referenceNow.getMonth() + 1).padStart(2, '0');
    const day = String(referenceNow.getDate()).padStart(2, '0');
    const localToday = `${year}-${month}-${day}`;
    return estimatedPaymentDate.split('T')[0] === localToday;
  }
}

describe('DateUtils — Strict Date-Only Validation & Formatting', () => {
  it('validates real calendar dates including leap years and rejects invalid or injected inputs', () => {
    assert.equal(DateUtils.isValidIsoDate('2026-12-17'), true);
    assert.equal(DateUtils.isValidIsoDate('2024-02-29'), true); // leap year
    assert.equal(DateUtils.isValidIsoDate('2026-02-29'), false); // non-leap year
    assert.equal(DateUtils.isValidIsoDate('2026-04-31'), false); // April has 30 days
    assert.equal(DateUtils.isValidIsoDate('2026-13-01'), false);
    assert.equal(DateUtils.isValidIsoDate('2026-00-10'), false);
    assert.equal(DateUtils.isValidIsoDate('1899-01-01'), false); // below MIN_YEAR
    assert.equal(DateUtils.isValidIsoDate('2101-01-01'), false); // above MAX_YEAR
    assert.equal(DateUtils.isValidIsoDate('2026-12-17T10:30:00Z'), false);
    assert.equal(DateUtils.isValidIsoDate('<script>alert(1)</script>'), false);
    assert.equal(DateUtils.isValidIsoDate('2026-12-17; DROP TABLE'), false);
    assert.equal(DateUtils.isValidIsoDate(''), false);
    assert.equal(DateUtils.isValidIsoDate(undefined), false);
  });

  it('produces strict date-only UTC midnight ISO with zero clock time and preserves HomeScreen.isDueToday notifications', () => {
    const simulatedNow = new Date(2026, 11, 17, 23, 45, 0); // Dec 17, 2026 local 11:45 PM
    const pickedToday = DateUtils.getTodayLocalIsoDate(simulatedNow);
    assert.equal(pickedToday, '2026-12-17');

    const storedIso = DateUtils.isoDateToUtcMidnightIso(pickedToday);
    assert.equal(storedIso, '2026-12-17T00:00:00.000Z');
    assert.equal(DateUtils.isDateOnlyIsoRecord(storedIso as string), true);
    assert.equal(
      DateUtilsTestHelper.simulateHomeScreenIsDueToday(storedIso as string, simulatedNow),
      true
    );

    const tomorrowIso = DateUtils.isoDateToUtcMidnightIso(
      DateUtils.getOffsetLocalIsoDate(1, simulatedNow)
    );
    assert.equal(tomorrowIso, '2026-12-18T00:00:00.000Z');
    assert.equal(
      DateUtilsTestHelper.simulateHomeScreenIsDueToday(tomorrowIso as string, simulatedNow),
      false
    );
  });

  it('resolves month keys without timezone shift for date-only records while remaining compatible with legacy timestamps', () => {
    assert.equal(DateUtils.getMonthKeyFromRecord('2026-12-01T00:00:00.000Z'), 'December 2026');
    assert.equal(DateUtils.getMonthKeyFromRecord('2026-01-01T00:00:00.000Z'), 'January 2026');
    assert.equal(DateUtils.getMonthKeyFromRecord('2026-03-01'), 'March 2026');
    assert.equal(DateUtils.extractIsoDateFromRecord('2026-12-01T00:00:00.000Z'), '2026-12-01');
    assert.equal(DateUtils.getMonthKeyFromRecord('invalid-date'), null);

    // Legacy timestamp with non-midnight time still parses cleanly
    const legacyMonth = DateUtils.getMonthKeyFromRecord('2026-10-23T12:00:00.000Z');
    assert.equal(legacyMonth, 'October 2026');
  });

  it('handles offset dates across month and year boundaries cleanly', () => {
    const dec29 = new Date(2026, 11, 29, 10, 0, 0);
    assert.equal(DateUtils.getOffsetLocalIsoDate(7, dec29), '2027-01-05');
    assert.equal(DateUtils.getOffsetLocalIsoDate(-1, new Date(2026, 0, 1)), '2025-12-31');
  });

  it('formats display dates and transaction subtitles strictly as date-only without clock time', () => {
    assert.equal(DateUtils.formatDisplayDate('2026-12-17'), '17 Dec 2026');
    assert.equal(DateUtils.formatDisplayDate('2026-12-17', true), '17 Dec 26');
    assert.equal(DateUtils.formatDisplayDate('bad'), '');

    const now = new Date(2026, 11, 17, 20, 30, 0);
    assert.equal(DateUtils.formatTransactionSubtitle('Food & Drinks', '2026-12-17', now), 'Food & Drinks · Today');
    assert.equal(DateUtils.formatTransactionSubtitle('Transport', '2026-12-16', now), 'Transport · Yesterday');
    assert.equal(DateUtils.formatTransactionSubtitle('Shopping', '2026-12-05', now), 'Shopping · 05 Dec 2026');
  });

  it('builds a deterministic 42-cell calendar matrix with accurate weekday alignment and today marker', () => {
    // December 2026 starts on Tuesday (weekday index 2) and has 31 days
    const cells = DateUtils.buildCalendarMatrix(2026, 11, '2026-12-17');
    assert.equal(cells.length, 42);
    assert.equal(cells[0].inCurrentMonth, false);
    assert.equal(cells[0].isoDate, '2026-11-29'); // Sunday before Dec 1
    assert.equal(cells[2].inCurrentMonth, true);
    assert.equal(cells[2].isoDate, '2026-12-01');
    assert.equal(cells[2].dayNumber, 1);

    const todayCells = cells.filter((c) => c.isToday);
    assert.equal(todayCells.length, 1);
    assert.equal(todayCells[0].isoDate, '2026-12-17');

    // February 2024 leap year has 29 days
    const feb2024 = DateUtils.buildCalendarMatrix(2024, 1, '2024-02-29');
    assert.equal(feb2024.length, 42);
    const febInMonth = feb2024.filter((c) => c.inCurrentMonth);
    assert.equal(febInMonth.length, 29);
    assert.equal(febInMonth[28].isoDate, '2024-02-29');
  });

  it('compares ISO dates accurately for range constraints (endDate >= startDate) and overdue checks', () => {
    assert.equal(DateUtils.compareIsoDates('2026-12-17', '2026-12-17'), 0);
    assert.equal(DateUtils.compareIsoDates('2026-12-16', '2026-12-17'), -1);
    assert.equal(DateUtils.compareIsoDates('2026-12-18', '2026-12-17'), 1);
  });
});
