import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Keyboard,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { AppTheme, ThemeMode } from '../theme/AppTheme';
import { DateUtils } from '../utils/DateUtils';

export interface DatePickerFieldProps {
  value?: string;
  placeholder?: string;
  themeMode?: ThemeMode;
  compact?: boolean;
  allowClear?: boolean;
  disabled?: boolean;
  containerStyle?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  onPress: () => void;
  onClear?: () => void;
}

export class DatePickerField extends React.Component<DatePickerFieldProps> {
  private handlePress = (): void => {
    if (this.props.disabled) return;
    Keyboard.dismiss();
    this.props.onPress();
  };

  private handleClear = (): void => {
    if (this.props.disabled) return;
    Keyboard.dismiss();
    if (this.props.onClear) {
      this.props.onClear();
    }
  };

  public render(): React.ReactNode {
    const {
      value,
      placeholder = 'Select date',
      themeMode = 'light',
      compact = false,
      allowClear = false,
      disabled = false,
      containerStyle,
      accessibilityLabel,
    } = this.props;

    const palette = AppTheme.getPalette(themeMode);
    const formatted = value ? DateUtils.formatDisplayDate(value, compact) : '';
    const hasValue = Boolean(formatted);

    return (
      <View style={[styles.wrapper, containerStyle]}>
        <TouchableOpacity
          activeOpacity={0.75}
          disabled={disabled}
          onPress={this.handlePress}
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel || (hasValue ? `Date: ${formatted}` : placeholder)}
          style={[
            styles.fieldButton,
            compact && styles.fieldButtonCompact,
            {
              backgroundColor: palette.inputBackground,
              borderColor: palette.borderLight,
              opacity: disabled ? 0.55 : 1,
            },
          ]}
        >
          <Text style={[styles.calendarIcon, compact && styles.calendarIconCompact]}>📅</Text>
          <Text
            numberOfLines={1}
            ellipsizeMode="tail"
            style={[
              styles.valueText,
              compact && styles.valueTextCompact,
              { color: hasValue ? palette.textPrimary : palette.textMuted },
            ]}
          >
            {hasValue ? formatted : placeholder}
          </Text>
          {allowClear && hasValue ? (
            <TouchableOpacity
              onPress={this.handleClear}
              hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
              style={[styles.clearBadge, { backgroundColor: palette.pillBackground }]}
              accessibilityRole="button"
              accessibilityLabel="Clear date"
            >
              <Text style={[styles.clearText, { color: palette.textSecondary }]}>✕</Text>
            </TouchableOpacity>
          ) : (
            <Text style={[styles.chevron, { color: palette.textMuted }]}>▾</Text>
          )}
        </TouchableOpacity>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
  },
  fieldButton: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.2,
    borderRadius: 14,
    paddingHorizontal: 14,
    minHeight: 48,
    paddingVertical: 11,
  },
  fieldButtonCompact: {
    paddingHorizontal: 10,
    minHeight: 46,
    paddingVertical: 10,
  },
  calendarIcon: {
    fontSize: 15,
    marginRight: 8,
  },
  calendarIconCompact: {
    fontSize: 13,
    marginRight: 6,
  },
  valueText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
  },
  valueTextCompact: {
    fontSize: 13,
  },
  chevron: {
    fontSize: 13,
    fontWeight: '700',
    marginLeft: 6,
  },
  clearBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 6,
  },
  clearText: {
    fontSize: 11,
    fontWeight: '800',
  },
});
