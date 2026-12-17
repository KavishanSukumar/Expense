import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { AppTheme, ThemeMode } from '../../theme/AppTheme';

export type SplitwiseTabKey = 'OVERVIEW' | 'GROUPS' | 'PEOPLE' | 'ACTIVITY';

interface SplitwiseBottomNavProps {
  activeTab: SplitwiseTabKey;
  themeMode?: ThemeMode;
  onSelectTab: (tab: SplitwiseTabKey) => void;
  onPressAddExpense: () => void;
}

export class SplitwiseBottomNav extends React.Component<SplitwiseBottomNavProps> {
  public render(): React.ReactNode {
    const { activeTab, themeMode = 'light', onSelectTab, onPressAddExpense } = this.props;
    const palette = AppTheme.getPalette(themeMode);

    return (
      <View style={styles.floatingWrapper}>
        <View
          style={[
            styles.barContainer,
            {
              backgroundColor: palette.cardBackgroundElevated,
              borderColor: palette.borderLight,
            },
          ]}
        >
          {/* Overview Tab */}
          <TouchableOpacity
            style={styles.tabButton}
            onPress={() => onSelectTab('OVERVIEW')}
            activeOpacity={0.7}
          >
            <Text style={[styles.tabIcon, activeTab === 'OVERVIEW' && styles.activeIcon]}>📊</Text>
            <Text
              style={[
                styles.tabLabel,
                { color: palette.textMuted },
                activeTab === 'OVERVIEW' && { color: palette.textPrimary, fontWeight: '700' },
              ]}
            >
              Overview
            </Text>
          </TouchableOpacity>

          {/* Groups Tab */}
          <TouchableOpacity
            style={styles.tabButton}
            onPress={() => onSelectTab('GROUPS')}
            activeOpacity={0.7}
          >
            <Text style={[styles.tabIcon, activeTab === 'GROUPS' && styles.activeIcon]}>👥</Text>
            <Text
              style={[
                styles.tabLabel,
                { color: palette.textMuted },
                activeTab === 'GROUPS' && { color: palette.textPrimary, fontWeight: '700' },
              ]}
            >
              Groups
            </Text>
          </TouchableOpacity>

          {/* Center Elevated Action Button (+) */}
          <View style={styles.centerFabAnchor}>
            <TouchableOpacity
              style={[
                styles.centerFab,
                {
                  backgroundColor: themeMode === 'dark' ? '#10B981' : palette.islamicGreen,
                  borderColor: palette.cardBackgroundElevated,
                },
              ]}
              onPress={onPressAddExpense}
              activeOpacity={0.85}
            >
              <Text style={styles.centerFabPlus}>+</Text>
            </TouchableOpacity>
          </View>

          {/* People Tab */}
          <TouchableOpacity
            style={styles.tabButton}
            onPress={() => onSelectTab('PEOPLE')}
            activeOpacity={0.7}
          >
            <Text style={[styles.tabIcon, activeTab === 'PEOPLE' && styles.activeIcon]}>🤝</Text>
            <Text
              style={[
                styles.tabLabel,
                { color: palette.textMuted },
                activeTab === 'PEOPLE' && { color: palette.textPrimary, fontWeight: '700' },
              ]}
            >
              People
            </Text>
          </TouchableOpacity>

          {/* Activity Tab */}
          <TouchableOpacity
            style={styles.tabButton}
            onPress={() => onSelectTab('ACTIVITY')}
            activeOpacity={0.7}
          >
            <Text style={[styles.tabIcon, activeTab === 'ACTIVITY' && styles.activeIcon]}>📜</Text>
            <Text
              style={[
                styles.tabLabel,
                { color: palette.textMuted },
                activeTab === 'ACTIVITY' && { color: palette.textPrimary, fontWeight: '700' },
              ]}
            >
              Activity
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  floatingWrapper: {
    position: 'absolute',
    bottom: 20,
    left: 20,
    right: 20,
    alignItems: 'center',
  },
  barContainer: {
    flexDirection: 'row',
    width: '100%',
    height: 68,
    borderRadius: 34,
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    ...AppTheme.Elevation.floatingBarShadow,
    borderWidth: 1,
  },
  tabButton: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
  },
  tabIcon: {
    fontSize: 18,
    opacity: 0.45,
  },
  activeIcon: {
    opacity: 1,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  centerFabAnchor: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -22,
  },
  centerFab: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
    ...AppTheme.Elevation.floatingBarShadow,
    borderWidth: 4,
  },
  centerFabPlus: {
    color: '#FFFFFF',
    fontSize: 28,
    fontWeight: '400',
    marginTop: -2,
  },
});
