import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Animated,
  PanResponder,
  PanResponderInstance,
  TouchableOpacity,
  Alert,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { AppTheme } from '../theme/AppTheme';

interface SwipeableRowProps {
  children: React.ReactNode;
  onDelete?: () => void;
  onEdit?: () => void;
  deleteConfirmTitle?: string;
  deleteConfirmMessage?: string;
  containerStyle?: StyleProp<ViewStyle>;
  onSwipeStart?: () => void;
  onSwipeEnd?: () => void;
}

interface SwipeableRowState {
  isRevealed: 'DELETE' | 'EDIT' | null;
}

export class SwipeableRow extends React.Component<SwipeableRowProps, SwipeableRowState> {
  private translateX = new Animated.Value(0);
  private currentOffset = 0;
  private panResponder: PanResponderInstance;
  private readonly ACTION_WIDTH = 90;

  constructor(props: SwipeableRowProps) {
    super(props);
    this.state = {
      isRevealed: null,
    };

    this.panResponder = PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gestureState) =>
        this.isHorizontalSwipe(gestureState.dx, gestureState.dy),
      onMoveShouldSetPanResponderCapture: (_, gestureState) =>
        this.isHorizontalSwipe(gestureState.dx, gestureState.dy),
      onPanResponderGrant: () => {
        if (this.props.onSwipeStart) {
          this.props.onSwipeStart();
        }
      },
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderMove: (_, gestureState) => {
        // Swipe to right reveals delete (positive dx), swipe to left reveals edit (negative dx)
        const maxRight = this.props.onDelete ? 120 : 0;
        const maxLeft = this.props.onEdit ? -120 : 0;
        const nextX = Math.max(maxLeft, Math.min(maxRight, this.currentOffset + gestureState.dx));
        this.translateX.setValue(nextX);
      },
      onPanResponderRelease: (_, gestureState) => {
        if (this.props.onSwipeEnd) {
          this.props.onSwipeEnd();
        }
        const finalX = this.currentOffset + gestureState.dx;
        if (finalX > 45 && this.props.onDelete) {
          // Reveal Delete Bin on right swipe
          this.currentOffset = this.ACTION_WIDTH;
          Animated.spring(this.translateX, {
            toValue: this.ACTION_WIDTH,
            useNativeDriver: true,
            bounciness: 4,
          }).start(() => this.setState({ isRevealed: 'DELETE' }));
        } else if (finalX < -45 && this.props.onEdit) {
          // Reveal Edit on left swipe
          this.currentOffset = -this.ACTION_WIDTH;
          Animated.spring(this.translateX, {
            toValue: -this.ACTION_WIDTH,
            useNativeDriver: true,
            bounciness: 4,
          }).start(() => this.setState({ isRevealed: 'EDIT' }));
        } else {
          this.resetPosition();
        }
      },
      onPanResponderTerminate: () => {
        if (this.props.onSwipeEnd) {
          this.props.onSwipeEnd();
        }
        this.resetPosition();
      },
    });
  }

  private isHorizontalSwipe(dx: number, dy: number): boolean {
    if (this.currentOffset === 0) {
      if (dx > 0 && !this.props.onDelete) return false;
      if (dx < 0 && !this.props.onEdit) return false;
    }
    return Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy) * 1.2;
  }

  public resetPosition = (): void => {
    this.currentOffset = 0;
    Animated.spring(this.translateX, {
      toValue: 0,
      useNativeDriver: true,
      friction: 6,
    }).start(() => this.setState({ isRevealed: null }));
  };

  private handleConfirmDelete = (): void => {
    const { onDelete, deleteConfirmTitle, deleteConfirmMessage } = this.props;
    if (!onDelete) return;

    Alert.alert(
      deleteConfirmTitle || 'Delete Item',
      deleteConfirmMessage || 'Are you sure you want to remove this record?',
      [
        {
          text: 'Cancel',
          style: 'cancel',
          onPress: () => this.resetPosition(),
        },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            this.resetPosition();
            onDelete();
          },
        },
      ]
    );
  };

  private handlePressEdit = (): void => {
    this.resetPosition();
    if (this.props.onEdit) {
      this.props.onEdit();
    }
  };

  public render(): React.ReactNode {
    const { children, onDelete, onEdit, containerStyle } = this.props;

    return (
      <View style={[styles.container, containerStyle]}>
        {/* Background Action Underlays */}
        <View style={styles.actionsBackgroundLayer}>
          {/* Left Action Underlay (Revealed on Swipe Right -> Delete Bin) */}
          {onDelete && (
            <TouchableOpacity
              style={[styles.actionButton, styles.deleteAction]}
              onPress={this.handleConfirmDelete}
              activeOpacity={0.8}
            >
              <Text style={styles.actionIcon}>🗑️</Text>
              <Text style={styles.actionText}>Delete</Text>
            </TouchableOpacity>
          )}

          <View style={styles.spacer} />

          {/* Right Action Underlay (Revealed on Swipe Left -> Edit Pencil) */}
          {onEdit && (
            <TouchableOpacity
              style={[styles.actionButton, styles.editAction]}
              onPress={this.handlePressEdit}
              activeOpacity={0.8}
            >
              <Text style={styles.actionIcon}>✏️</Text>
              <Text style={styles.actionText}>Edit</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Foreground Content with Swipe Gesture */}
        <Animated.View
          {...this.panResponder.panHandlers}
          style={[styles.foregroundLayer, { transform: [{ translateX: this.translateX }] }]}
        >
          {children}
        </Animated.View>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    marginVertical: 4,
    overflow: 'hidden',
    borderRadius: 18,
    marginHorizontal: 20,
  },
  actionsBackgroundLayer: {
    ...StyleSheet.absoluteFill,
    flexDirection: 'row',
    alignItems: 'stretch',
    borderRadius: 18,
    overflow: 'hidden',
  },
  deleteAction: {
    backgroundColor: '#FF4D4F',
    width: 90,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editAction: {
    backgroundColor: '#1E6091',
    width: 90,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionButton: {
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionIcon: {
    fontSize: 22,
    marginBottom: 2,
  },
  actionText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  spacer: {
    flex: 1,
  },
  foregroundLayer: {
    backgroundColor: 'transparent',
  },
});
