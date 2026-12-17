export interface IsoDateParts {
  year: number;
  month: number;
  day: number;
}

export interface CalendarDayCell {
  isoDate: string;
  dayNumber: number;
  inCurrentMonth: boolean;
  isToday: boolean;
}

export class DateUtils {
  public static readonly MIN_YEAR = 1970;
  public static readonly MAX_YEAR = 2100;

  public static readonly FULL_MONTH_NAMES: readonly string[] = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];

  public static readonly SHORT_MONTH_NAMES: readonly string[] = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];

  public static readonly WEEKDAY_LABELS: readonly string[] = [
    'Su',
    'Mo',
    'Tu',
    'We',
    'Th',
    'Fr',
    'Sa',
  ];

  private static pad2(value: number): string {
    return String(value).padStart(2, '0');
  }

  public static formatIsoFromParts(year: number, month: number, day: number): string {
    return `${String(year).padStart(4, '0')}-${DateUtils.pad2(month)}-${DateUtils.pad2(day)}`;
  }

  public static getTodayLocalIsoDate(now: Date = new Date()): string {
    return DateUtils.formatIsoFromParts(
      now.getFullYear(),
      now.getMonth() + 1,
      now.getDate()
    );
  }

  public static getOffsetLocalIsoDate(daysOffset: number, baseDate: Date = new Date()): string {
    const safeOffset = Number.isFinite(daysOffset) ? Math.trunc(daysOffset) : 0;
    const shifted = new Date(
      baseDate.getFullYear(),
      baseDate.getMonth(),
      baseDate.getDate() + safeOffset
    );
    return DateUtils.getTodayLocalIsoDate(shifted);
  }

  public static parseIsoDateParts(dateStr?: string): IsoDateParts | null {
    if (typeof dateStr !== 'string') {
      return null;
    }
    const trimmed = dateStr.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return null;
    }

    const parts = trimmed.split('-');
    const year = Number(parts[0]);
    const month = Number(parts[1]);
    const day = Number(parts[2]);

    if (
      !Number.isInteger(year) ||
      !Number.isInteger(month) ||
      !Number.isInteger(day) ||
      year < DateUtils.MIN_YEAR ||
      year > DateUtils.MAX_YEAR ||
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > 31
    ) {
      return null;
    }

    const utcDate = new Date(Date.UTC(year, month - 1, day));
    if (
      isNaN(utcDate.getTime()) ||
      utcDate.getUTCFullYear() !== year ||
      utcDate.getUTCMonth() !== month - 1 ||
      utcDate.getUTCDate() !== day
    ) {
      return null;
    }

    return { year, month, day };
  }

  public static isValidIsoDate(dateStr?: string): boolean {
    return DateUtils.parseIsoDateParts(dateStr) !== null;
  }

  public static compareIsoDates(a: string, b: string): number {
    if (a === b) return 0;
    return a < b ? -1 : 1;
  }

  /**
   * Converts strict YYYY-MM-DD into date-only UTC midnight ISO (YYYY-MM-DDT00:00:00.000Z).
   * Guarantees `.split('T')[0]` always equals the exact selected calendar date in every timezone,
   * keeping HomeScreen.isDueToday() notifications and Splitwise exports 100% accurate.
   */
  public static isoDateToUtcMidnightIso(dateStr: string): string | null {
    const parts = DateUtils.parseIsoDateParts(dateStr);
    if (!parts) {
      return null;
    }
    const utc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 0, 0, 0, 0));
    return utc.toISOString();
  }

  /**
   * Detects pure date-only strings: either "YYYY-MM-DD" or "YYYY-MM-DDT00:00:00.000Z".
   */
  public static isDateOnlyIsoRecord(isoTimestamp?: string): boolean {
    if (typeof isoTimestamp !== 'string') {
      return false;
    }
    const trimmed = isoTimestamp.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return DateUtils.isValidIsoDate(trimmed);
    }
    if (/^\d{4}-\d{2}-\d{2}T00:00:00(\.000)?Z$/.test(trimmed)) {
      return DateUtils.isValidIsoDate(trimmed.slice(0, 10));
    }
    return false;
  }

  /**
   * Extracts YYYY-MM-DD from either a date-only ISO record (without timezone shift)
   * or a legacy timestamped ISO record (in local device calendar date).
   */
  public static extractIsoDateFromRecord(isoTimestamp?: string): string {
    if (typeof isoTimestamp !== 'string' || !isoTimestamp.trim()) {
      return DateUtils.getTodayLocalIsoDate();
    }
    const trimmed = isoTimestamp.trim();
    if (DateUtils.isDateOnlyIsoRecord(trimmed)) {
      return trimmed.slice(0, 10);
    }
    const parsed = new Date(trimmed);
    if (isNaN(parsed.getTime())) {
      return DateUtils.getTodayLocalIsoDate();
    }
    return DateUtils.getTodayLocalIsoDate(parsed);
  }

  /**
   * Returns "Month YYYY" (e.g. "December 2026") for FileStoreService monthly grouping.
   * For date-only records, parses the YYYY-MM-DD prefix directly so negative UTC offsets never shift months.
   * For legacy records with clock times, preserves existing local Date parsing.
   */
  public static getMonthKeyFromRecord(isoTimestamp?: string): string | null {
    if (typeof isoTimestamp !== 'string' || !isoTimestamp.trim()) {
      return null;
    }
    const trimmed = isoTimestamp.trim();
    if (DateUtils.isDateOnlyIsoRecord(trimmed)) {
      const parts = DateUtils.parseIsoDateParts(trimmed.slice(0, 10));
      if (parts) {
        return `${DateUtils.FULL_MONTH_NAMES[parts.month - 1]} ${parts.year}`;
      }
    }
    const parsed = new Date(trimmed);
    if (isNaN(parsed.getTime())) {
      return null;
    }
    return `${DateUtils.FULL_MONTH_NAMES[parsed.getMonth()]} ${parsed.getFullYear()}`;
  }

  public static formatDisplayDate(dateStr?: string, compact: boolean = false): string {
    const parts = DateUtils.parseIsoDateParts(dateStr);
    if (!parts) {
      return '';
    }
    const shortMonth = DateUtils.SHORT_MONTH_NAMES[parts.month - 1];
    if (compact) {
      const shortYear = String(parts.year).slice(-2);
      return `${DateUtils.pad2(parts.day)} ${shortMonth} ${shortYear}`;
    }
    return `${DateUtils.pad2(parts.day)} ${shortMonth} ${parts.year}`;
  }

  public static formatTransactionSubtitle(
    categoryName: string,
    dateStr: string,
    now: Date = new Date()
  ): string {
    const todayIso = DateUtils.getTodayLocalIsoDate(now);
    const yesterdayIso = DateUtils.getOffsetLocalIsoDate(-1, now);

    if (dateStr === todayIso) {
      return `${categoryName} · Today`;
    }
    if (dateStr === yesterdayIso) {
      return `${categoryName} · Yesterday`;
    }
    const formatted = DateUtils.formatDisplayDate(dateStr) || dateStr;
    return `${categoryName} · ${formatted}`;
  }

  public static getMonthYearLabel(year: number, monthIndex0: number): string {
    const safeMonth = Math.max(0, Math.min(11, monthIndex0));
    return `${DateUtils.FULL_MONTH_NAMES[safeMonth]} ${year}`;
  }

  /**
   * Builds a deterministic 42-cell (6 weeks x 7 days, Sunday-Saturday) calendar grid
   * so calendar overlay height never jumps between months.
   */
  public static buildCalendarMatrix(
    year: number,
    monthIndex0: number,
    todayIso: string = DateUtils.getTodayLocalIsoDate()
  ): CalendarDayCell[] {
    const safeYear = Math.max(DateUtils.MIN_YEAR, Math.min(DateUtils.MAX_YEAR, year));
    const safeMonth = Math.max(0, Math.min(11, monthIndex0));

    const firstDayOfWeek = new Date(Date.UTC(safeYear, safeMonth, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(safeYear, safeMonth + 1, 0)).getUTCDate();
    const daysInPrevMonth = new Date(Date.UTC(safeYear, safeMonth, 0)).getUTCDate();

    const prevYear = safeMonth === 0 ? safeYear - 1 : safeYear;
    const prevMonthNum = safeMonth === 0 ? 12 : safeMonth;
    const nextYear = safeMonth === 11 ? safeYear + 1 : safeYear;
    const nextMonthNum = safeMonth === 11 ? 1 : safeMonth + 2;

    const cells: CalendarDayCell[] = [];

    // Leading days from previous month
    for (let i = firstDayOfWeek - 1; i >= 0; i--) {
      const dayNum = daysInPrevMonth - i;
      const iso = DateUtils.formatIsoFromParts(prevYear, prevMonthNum, dayNum);
      cells.push({
        isoDate: iso,
        dayNumber: dayNum,
        inCurrentMonth: false,
        isToday: iso === todayIso,
      });
    }

    // Current month days
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = DateUtils.formatIsoFromParts(safeYear, safeMonth + 1, d);
      cells.push({
        isoDate: iso,
        dayNumber: d,
        inCurrentMonth: true,
        isToday: iso === todayIso,
      });
    }

    // Trailing days from next month to always reach 42 cells
    let nextDay = 1;
    while (cells.length < 42) {
      const iso = DateUtils.formatIsoFromParts(nextYear, nextMonthNum, nextDay);
      cells.push({
        isoDate: iso,
        dayNumber: nextDay,
        inCurrentMonth: false,
        isToday: iso === todayIso,
      });
      nextDay += 1;
    }

    return cells;
  }
}
