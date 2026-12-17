import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Pressable,
  ScrollView,
} from 'react-native';
import { AppTheme, ThemeMode } from '../theme/AppTheme';
import { DateUtils } from '../utils/DateUtils';

export type DateQuickPreset = 'TODAY' | 'YESTERDAY' | 'PLUS_7_DAYS' | 'PLUS_30_DAYS';

export interface CalendarDatePickerOverlayProps {
  visible: boolean;
  value?: string;
  title?: string;
  themeMode?: ThemeMode;
  minDate?: string;
  maxDate?: string;
  allowClear?: boolean;
  presets?: DateQuickPreset[];
  onSelectDate: (isoDate: string) => void;
  onClear?: () => void;
  onClose: () => void;
}

interface CalendarDatePickerOverlayState {
  displayYear: number;
  displayMonth: number; // 0 - 11
  isMonthYearMode: boolean;
}

export class CalendarDatePickerOverlay extends React.Component<
  CalendarDatePickerOverlayProps,
  CalendarDatePickerOverlayState
> {
  constructor(props: CalendarDatePickerOverlayProps) {
    super(props);
    const anchor = CalendarDatePickerOverlay.resolveAnchorParts(props.value, props.minDate);
    this.state = {
      displayYear: anchor.year,
      displayMonth: anchor.month - 1,
      isMonthYearMode: false,
    };
  }

  private static resolveAnchorParts(
    value?: string,
    minDate?: string
  ): { year: number; month: number; day: number } {
    const parsedValue = DateUtils.parseIsoDateParts(value);
    if (parsedValue) {
      return parsedValue;
    }
    const parsedMin = DateUtils.parseIsoDateParts(minDate);
    const todayIso = DateUtils.getTodayLocalIsoDate();
    if (parsedMin && DateUtils.compareIsoDates(todayIso, minDate as string) < 0) {
      return parsedMin;
    }
    return (
      DateUtils.parseIsoDateParts(todayIso) || {
        year: new Date().getFullYear(),
        month: new Date().getMonth() + 1,
        day: new Date().getDate(),
      }
    );
  }

  public componentDidUpdate(prevProps: CalendarDatePickerOverlayProps): void {
    if (!prevProps.visible && this.props.visible) {
      const anchor = CalendarDatePickerOverlay.resolveAnchorParts(
        this.props.value,
        this.props.minDate
      );
      this.setState({
        displayYear: anchor.year,
        displayMonth: anchor.month - 1,
        isMonthYearMode: false,
      });
    }
  }

  private isDateDisabled(isoDate: string): boolean {
    const { minDate, maxDate } = this.props;
    if (minDate && DateUtils.isValidIsoDate(minDate)) {
      if (DateUtils.compareIsoDates(isoDate, minDate) < 0) {
        return true;
      }
    }
    if (maxDate && DateUtils.isValidIsoDate(maxDate)) {
      if (DateUtils.compareIsoDates(isoDate, maxDate) > 0) {
        return true;
      }
    }
    return false;
  }

  private handleShiftMonth = (delta: -1 | 1): void => {
    this.setState((prev) => {
      let nextMonth = prev.displayMonth + delta;
      let nextYear = prev.displayYear;
      if (nextMonth < 0) {
        nextMonth = 11;
        nextYear -= 1;
      } else if (nextMonth > 11) {
        nextMonth = 0;
        nextYear += 1;
      }
      if (nextYear < DateUtils.MIN_YEAR || nextYear > DateUtils.MAX_YEAR) {
        return null;
      }
      return {
        displayYear: nextYear,
        displayMonth: nextMonth,
      };
    });
  };

  private handleShiftYear = (delta: -1 | 1): void => {
    this.setState((prev) => {
      const nextYear = prev.displayYear + delta;
      if (nextYear < DateUtils.MIN_YEAR || nextYear > DateUtils.MAX_YEAR) {
        return null;
      }
      return { displayYear: nextYear };
    });
  };

  private handleSelectMonthFromGrid = (monthIndex0: number): void => {
    this.setState({
      displayMonth: monthIndex0,
      isMonthYearMode: false,
    });
  };

  private handlePickDay = (isoDate: string): void => {
    if (this.isDateDisabled(isoDate) || !DateUtils.isValidIsoDate(isoDate)) {
      return;
    }
    this.props.onSelectDate(isoDate);
    this.props.onClose();
  };

  private resolvePresetDate(preset: DateQuickPreset): { label: string; isoDate: string } {
    switch (preset) {
      case 'YESTERDAY':
        return { label: 'Yesterday', isoDate: DateUtils.getOffsetLocalIsoDate(-1) };
      case 'PLUS_7_DAYS':
        return { label: '+7 Days', isoDate: DateUtils.getOffsetLocalIsoDate(7) };
      case 'PLUS_30_DAYS':
        return { label: '+30 Days', isoDate: DateUtils.getOffsetLocalIsoDate(30) };
      case 'TODAY':
      default:
        return { label: 'Today', isoDate: DateUtils.getTodayLocalIsoDate() };
    }
  }

  private handleClear = (): void => {
    if (this.props.onClear) {
      this.props.onClear();
    }
    this.props.onClose();
  };

  public render(): React.ReactNode {
    const {
      visible,
      value,
      title = 'Select Date',
      themeMode = 'light',
      allowClear = false,
      presets = ['TODAY'],
      onClose,
    } = this.props;

    if (!visible) {
      return null;
    }

    const { displayYear, displayMonth, isMonthYearMode } = this.state;
    const palette = AppTheme.getPalette(themeMode);
    const isDark = themeMode === 'dark';
    const accentColor = isDark ? '#3B82F6' : palette.primaryNavy;
    const todayIso = DateUtils.getTodayLocalIsoDate();
    const selectedIso = DateUtils.isValidIsoDate(value) ? (value as string).trim() : '';
    const matrix = DateUtils.buildCalendarMatrix(displayYear, displayMonth, todayIso);

    const rows: Array<typeof matrix> = [];
    for (let i = 0; i < 42; i += 7) {
      rows.push(matrix.slice(i, i + 7));
    }

    return (
      <View style={styles.rootOverlay} pointerEvents="box-none">
        {/* Dimmed Backdrop */}
        <Pressable style={styles.backdrop} onPress={onClose} />

        {/* Calendar Card */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: palette.cardBackgroundElevated,
              borderColor: palette.borderLight,
            },
          ]}
        >
          {/* Top Header */}
          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.headerTitle, { color: palette.textPrimary }]}>{title}</Text>
              <Text style={[styles.headerSelectedPreview, { color: palette.textSecondary }]}>
                {selectedIso ? DateUtils.formatDisplayDate(selectedIso) : 'No date selected'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: palette.pillBackground }]}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Close date picker"
            >
              <Text style={[styles.closeBtnText, { color: palette.textSecondary }]}>✕</Text>
            </TouchableOpacity>
          </View>

          {/* Month / Year Navigation Bar */}
          <View
            style={[
              styles.monthNavBar,
              {
                backgroundColor: palette.inputBackground,
                borderColor: palette.borderLight,
              },
            ]}
          >
            <TouchableOpacity
              style={[styles.navArrowBtn, { backgroundColor: palette.pillBackground }]}
              onPress={() =>
                isMonthYearMode ? this.handleShiftYear(-1) : this.handleShiftMonth(-1)
              }
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={isMonthYearMode ? 'Previous year' : 'Previous month'}
            >
              <Text style={[styles.navArrowText, { color: palette.textPrimary }]}>‹</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.monthYearTrigger}
              onPress={() => this.setState((prev) => ({ isMonthYearMode: !prev.isMonthYearMode }))}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Toggle month and year selector"
            >
              <Text style={[styles.monthYearText, { color: palette.textPrimary }]}>
                {isMonthYearMode
                  ? `${displayYear}`
                  : DateUtils.getMonthYearLabel(displayYear, displayMonth)}
              </Text>
              <Text style={[styles.monthYearCaret, { color: palette.vehicleBlue }]}>
                {isMonthYearMode ? '▴' : '▾'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.navArrowBtn, { backgroundColor: palette.pillBackground }]}
              onPress={() =>
                isMonthYearMode ? this.handleShiftYear(1) : this.handleShiftMonth(1)
              }
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={isMonthYearMode ? 'Next year' : 'Next month'}
            >
              <Text style={[styles.navArrowText, { color: palette.textPrimary }]}>›</Text>
            </TouchableOpacity>
          </View>

          {isMonthYearMode ? (
            /* Fast Month & Year Grid */
            <View style={styles.monthYearGridContainer}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.yearChipsRow}
              >
                {Array.from({ length: 11 }, (_, idx) => displayYear - 5 + idx)
                  .filter((yr) => yr >= DateUtils.MIN_YEAR && yr <= DateUtils.MAX_YEAR)
                  .map((yr) => {
                    const isCurrentYr = yr === displayYear;
                    return (
                      <TouchableOpacity
                        key={yr}
                        style={[
                          styles.yearChip,
                          {
                            backgroundColor: isCurrentYr ? accentColor : palette.pillBackground,
                            borderColor: isCurrentYr ? accentColor : palette.borderLight,
                          },
                        ]}
                        onPress={() => this.setState({ displayYear: yr })}
                        activeOpacity={0.75}
                      >
                        <Text
                          style={[
                            styles.yearChipText,
                            { color: isCurrentYr ? '#FFFFFF' : palette.textPrimary },
                          ]}
                        >
                          {yr}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
              </ScrollView>

              <View style={styles.monthGrid}>
                {DateUtils.SHORT_MONTH_NAMES.map((label, mIdx) => {
                  const isCurrentM = mIdx === displayMonth;
                  return (
                    <TouchableOpacity
                      key={label}
                      style={[
                        styles.monthGridCell,
                        {
                          backgroundColor: isCurrentM ? accentColor : palette.inputBackground,
                          borderColor: isCurrentM ? accentColor : palette.borderLight,
                        },
                      ]}
                      onPress={() => this.handleSelectMonthFromGrid(mIdx)}
                      activeOpacity={0.75}
                    >
                      <Text
                        style={[
                          styles.monthGridText,
                          { color: isCurrentM ? '#FFFFFF' : palette.textPrimary },
                        ]}
                      >
                        {label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          ) : (
            /* 7-Column Fixed 6-Row Calendar Grid */
            <View>
              <View style={styles.weekdayRow}>
                {DateUtils.WEEKDAY_LABELS.map((dayLabel) => (
                  <View key={dayLabel} style={styles.weekdayCell}>
                    <Text style={[styles.weekdayText, { color: palette.textMuted }]}>
                      {dayLabel}
                    </Text>
                  </View>
                ))}
              </View>

              {rows.map((week, rowIdx) => (
                <View key={`wk-${rowIdx}`} style={styles.weekRow}>
                  {week.map((cell) => {
                    const isSelected = selectedIso === cell.isoDate;
                    const isDisabled = this.isDateDisabled(cell.isoDate);

                    return (
                      <TouchableOpacity
                        key={cell.isoDate}
                        disabled={isDisabled}
                        onPress={() => this.handlePickDay(cell.isoDate)}
                        activeOpacity={0.7}
                        style={styles.dayCellOuter}
                        accessibilityRole="button"
                        accessibilityLabel={DateUtils.formatDisplayDate(cell.isoDate)}
                        accessibilityState={{ selected: isSelected, disabled: isDisabled }}
                      >
                        <View
                          style={[
                            styles.dayCellInner,
                            cell.isToday &&
                              !isSelected && {
                                borderWidth: 1.5,
                                borderColor: palette.vehicleBlue,
                              },
                            isSelected && {
                              backgroundColor: accentColor,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.dayNumberText,
                              {
                                color: isSelected
                                  ? '#FFFFFF'
                                  : isDisabled
                                  ? palette.borderLight
                                  : cell.inCurrentMonth
                                  ? palette.textPrimary
                                  : palette.textMuted,
                                opacity: isDisabled ? 0.35 : cell.inCurrentMonth || isSelected ? 1 : 0.45,
                                fontWeight: isSelected || cell.isToday ? '800' : '600',
                              },
                            ]}
                          >
                            {cell.dayNumber}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ))}
            </View>
          )}

          {/* Quick Presets & Clear Footer */}
          <View style={[styles.footerRow, { borderTopColor: palette.borderLight }]}>
            <View style={styles.presetsWrap}>
              {presets.map((preset) => {
                const { label, isoDate } = this.resolvePresetDate(preset);
                const disabled = this.isDateDisabled(isoDate);
                const isSelected = selectedIso === isoDate;
                return (
                  <TouchableOpacity
                    key={preset}
                    disabled={disabled}
                    onPress={() => this.handlePickDay(isoDate)}
                    activeOpacity={0.75}
                    style={[
                      styles.presetChip,
                      {
                        backgroundColor: isSelected ? accentColor : palette.pillBackground,
                        borderColor: isSelected ? accentColor : palette.borderLight,
                        opacity: disabled ? 0.4 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.presetChipText,
                        { color: isSelected ? '#FFFFFF' : palette.textPrimary },
                      ]}
                    >
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {allowClear && selectedIso ? (
              <TouchableOpacity
                style={[styles.clearActionBtn, { backgroundColor: palette.pillBackground }]}
                onPress={this.handleClear}
                activeOpacity={0.75}
              >
                <Text style={[styles.clearActionText, { color: '#FF4D4F' }]}>Clear</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  rootOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 999,
    elevation: 24,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 18,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(11, 17, 30, 0.62)',
  },
  card: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 24,
    borderWidth: 1,
    padding: 18,
    ...AppTheme.Elevation.floatingBarShadow,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  headerSelectedPreview: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  monthNavBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 6,
    paddingHorizontal: 8,
    marginBottom: 12,
  },
  navArrowBtn: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navArrowText: {
    fontSize: 20,
    fontWeight: '700',
    marginTop: -2,
  },
  monthYearTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  monthYearText: {
    fontSize: 15,
    fontWeight: '700',
  },
  monthYearCaret: {
    fontSize: 13,
    fontWeight: '800',
    marginLeft: 6,
  },
  weekdayRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  weekdayCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 4,
  },
  weekdayText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  weekRow: {
    flexDirection: 'row',
    marginBottom: 4,
  },
  dayCellOuter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    height: 38,
  },
  dayCellInner: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayNumberText: {
    fontSize: 13,
  },
  monthYearGridContainer: {
    paddingVertical: 6,
  },
  yearChipsRow: {
    gap: 8,
    paddingBottom: 12,
  },
  yearChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
  },
  yearChipText: {
    fontSize: 13,
    fontWeight: '700',
  },
  monthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'space-between',
  },
  monthGridCell: {
    width: '30.5%',
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
  monthGridText: {
    fontSize: 13,
    fontWeight: '700',
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingTop: 12,
    borderTopWidth: 1,
    gap: 8,
  },
  presetsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  presetChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  presetChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  clearActionBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  clearActionText: {
    fontSize: 12,
    fontWeight: '700',
  },
});
