import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  Pressable,
} from 'react-native';
import { AppTheme, ThemeMode } from '../theme/AppTheme';

export interface MonthPickerOverlayProps {
  visible: boolean;
  availableMonths: string[];
  selectedMonth: string;
  currentMonthKey: string;
  themeMode?: ThemeMode;
  onSelectMonth: (monthKey: string) => void;
  onClose: () => void;
}

export class MonthPickerOverlay extends React.Component<MonthPickerOverlayProps> {
  private handleSelect = (monthKey: string): void => {
    this.props.onSelectMonth(monthKey);
    this.props.onClose();
  };

  public render(): React.ReactNode {
    const {
      visible,
      availableMonths,
      selectedMonth,
      currentMonthKey,
      themeMode = 'light',
      onClose,
    } = this.props;

    const palette = AppTheme.getPalette(themeMode);
    const isDark = themeMode === 'dark';
    const accentColor = isDark ? '#3B82F6' : palette.primaryNavy;

    return (
      <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
        <View style={styles.overlay}>
          <Pressable style={styles.backdrop} onPress={onClose} />
          <View
            style={[
              styles.card,
              {
                backgroundColor: palette.cardBackgroundElevated,
                borderColor: palette.borderLight,
              },
            ]}
          >
            <View style={styles.headerRow}>
              <Text style={[styles.title, { color: palette.textPrimary }]}>Select Month</Text>
              <TouchableOpacity
                onPress={onClose}
                style={[styles.closeBtn, { backgroundColor: palette.pillBackground }]}
                accessibilityRole="button"
                accessibilityLabel="Close month picker"
              >
                <Text style={[styles.closeText, { color: palette.textSecondary }]}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.listScroll}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.listContent}
            >
              {availableMonths.map((monthKey) => {
                const isSelected = monthKey === selectedMonth;
                const isCurrent = monthKey === currentMonthKey;
                return (
                  <TouchableOpacity
                    key={monthKey}
                    style={[
                      styles.monthOption,
                      {
                        backgroundColor: isSelected ? accentColor : palette.inputBackground,
                        borderColor: isSelected ? accentColor : palette.borderLight,
                      },
                    ]}
                    onPress={() => this.handleSelect(monthKey)}
                    activeOpacity={0.75}
                  >
                    <Text
                      style={[
                        styles.monthOptionText,
                        { color: isSelected ? '#FFFFFF' : palette.textPrimary },
                      ]}
                    >
                      {monthKey}
                    </Text>
                    {isCurrent && (
                      <View
                        style={[
                          styles.currentTag,
                          {
                            backgroundColor: isSelected
                              ? 'rgba(255,255,255,0.22)'
                              : palette.pillBackground,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.currentTagText,
                            { color: isSelected ? '#FFFFFF' : palette.vehicleBlue },
                          ]}
                        >
                          Current
                        </Text>
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {selectedMonth !== currentMonthKey && availableMonths.includes(currentMonthKey) && (
              <TouchableOpacity
                style={[styles.jumpCurrentBtn, { backgroundColor: palette.pillBackground }]}
                onPress={() => this.handleSelect(currentMonthKey)}
                activeOpacity={0.75}
              >
                <Text style={[styles.jumpCurrentText, { color: palette.vehicleBlue }]}>
                  Jump to Current Month ({currentMonthKey})
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </Modal>
    );
  }
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(11, 17, 30, 0.58)',
  },
  card: {
    width: '100%',
    maxWidth: 360,
    maxHeight: '72%',
    borderRadius: 24,
    borderWidth: 1,
    padding: 18,
    ...AppTheme.Elevation.floatingBarShadow,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    fontSize: 14,
    fontWeight: '700',
  },
  listScroll: {
    maxHeight: 320,
  },
  listContent: {
    gap: 8,
  },
  monthOption: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 14,
    borderWidth: 1,
  },
  monthOptionText: {
    fontSize: 14,
    fontWeight: '700',
  },
  currentTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  currentTagText: {
    fontSize: 11,
    fontWeight: '700',
  },
  jumpCurrentBtn: {
    marginTop: 12,
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: 'center',
  },
  jumpCurrentText: {
    fontSize: 13,
    fontWeight: '700',
  },
});
