import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TextInput,
  TouchableOpacity,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { AppTheme, ThemeMode } from '../../theme/AppTheme';
import { SplitPersonModel } from '../../types/splitwise';

interface AddPersonModalProps {
  visible: boolean;
  themeMode?: ThemeMode;
  editingPerson?: SplitPersonModel | null;
  onClose: () => void;
  onSave: (data: { name: string; avatarEmoji: string; phoneOrUpi?: string }) => Promise<void>;
}

interface AddPersonModalState {
  name: string;
  avatarEmoji: string;
  phoneOrUpi: string;
  errorMessage: string;
  isSaving: boolean;
}

export class AddPersonModal extends React.Component<AddPersonModalProps, AddPersonModalState> {
  private static readonly AVATARS = ['🙂', '👩🏻', '👨🏽', '🧑🏾', '👩🏽‍💻', '👨🏻‍💼', '🦊', '🐼', '⚡', '🌟'];

  constructor(props: AddPersonModalProps) {
    super(props);
    this.state = {
      name: props.editingPerson?.name || '',
      avatarEmoji: props.editingPerson?.avatarEmoji || '🙂',
      phoneOrUpi: props.editingPerson?.phoneOrUpi || '',
      errorMessage: '',
      isSaving: false,
    };
  }

  public componentDidUpdate(prevProps: AddPersonModalProps): void {
    if (
      (this.props.visible && !prevProps.visible) ||
      this.props.editingPerson?.id !== prevProps.editingPerson?.id
    ) {
      this.setState({
        name: this.props.editingPerson?.name || '',
        avatarEmoji: this.props.editingPerson?.avatarEmoji || '🙂',
        phoneOrUpi: this.props.editingPerson?.phoneOrUpi || '',
        errorMessage: '',
        isSaving: false,
      });
    }
  }

  private handleSubmit = async (): Promise<void> => {
    const cleanName = this.state.name.replace(/[\u0000-\u001F\u007F<>]/g, '').trim();
    if (!cleanName) {
      this.setState({ errorMessage: 'Please enter the person’s name.' });
      return;
    }

    this.setState({ isSaving: true, errorMessage: '' });
    try {
      await this.props.onSave({
        name: cleanName,
        avatarEmoji: this.state.avatarEmoji,
        phoneOrUpi: this.state.phoneOrUpi.replace(/[\u0000-\u001F\u007F<>]/g, '').trim() || undefined,
      });
      this.setState({ isSaving: false });
      this.props.onClose();
    } catch (err) {
      this.setState({
        isSaving: false,
        errorMessage: err instanceof Error ? err.message : 'Unable to save person.',
      });
    }
  };

  public render(): React.ReactNode {
    const { visible, themeMode = 'light', editingPerson, onClose } = this.props;
    const { name, avatarEmoji, phoneOrUpi, errorMessage, isSaving } = this.state;
    const palette = AppTheme.getPalette(themeMode);

    return (
      <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.overlay}
        >
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: palette.cardBackgroundElevated,
                borderColor: palette.borderLight,
              },
            ]}
          >
            <View style={styles.headerRow}>
              <Text style={[styles.title, { color: palette.textPrimary }]}>
                {editingPerson ? 'Edit Person' : 'Add Person'}
              </Text>
              <TouchableOpacity
                onPress={onClose}
                style={[styles.closeBtn, { backgroundColor: palette.pillBackground }]}
              >
                <Text style={[styles.closeText, { color: palette.textSecondary }]}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <Text style={[styles.label, { color: palette.textMuted }]}>CHOOSE AVATAR</Text>
              <View style={styles.avatarGrid}>
                {AddPersonModal.AVATARS.map((emoji) => {
                  const selected = avatarEmoji === emoji;
                  return (
                    <TouchableOpacity
                      key={emoji}
                      style={[
                        styles.avatarPill,
                        {
                          backgroundColor: palette.inputBackground,
                          borderColor: selected ? palette.islamicGreen : palette.borderLight,
                        },
                        selected && styles.avatarSelected,
                      ]}
                      onPress={() => this.setState({ avatarEmoji: emoji })}
                    >
                      <Text style={styles.avatarEmoji}>{emoji}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={[styles.label, { color: palette.textMuted }]}>NAME</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: palette.inputBackground,
                    color: palette.textPrimary,
                    borderColor: palette.borderLight,
                  },
                ]}
                placeholder="e.g. Rahul, Priya, Roommate Alex"
                placeholderTextColor={palette.textMuted}
                value={name}
                maxLength={50}
                onChangeText={(text) => this.setState({ name: text, errorMessage: '' })}
              />

              <Text style={[styles.label, { color: palette.textMuted }]}>
                PHONE OR UPI ID (OPTIONAL)
              </Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: palette.inputBackground,
                    color: palette.textPrimary,
                    borderColor: palette.borderLight,
                  },
                ]}
                placeholder="e.g. rahul@upi or +91 98765..."
                placeholderTextColor={palette.textMuted}
                value={phoneOrUpi}
                maxLength={60}
                onChangeText={(text) => this.setState({ phoneOrUpi: text, errorMessage: '' })}
              />

              {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}

              <View style={styles.buttonRow}>
                <TouchableOpacity
                  style={[styles.cancelBtn, { backgroundColor: palette.pillBackground }]}
                  onPress={onClose}
                  disabled={isSaving}
                >
                  <Text style={[styles.cancelText, { color: palette.textSecondary }]}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.saveBtn,
                    { backgroundColor: themeMode === 'dark' ? '#10B981' : palette.primaryNavy },
                  ]}
                  onPress={this.handleSubmit}
                  disabled={isSaving}
                >
                  <Text style={styles.saveText}>
                    {isSaving ? 'Saving...' : editingPerson ? 'Update Person' : 'Add Person'}
                  </Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    );
  }
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(11, 17, 30, 0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 22,
    maxHeight: '85%',
    borderWidth: 1,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    fontSize: 16,
    fontWeight: '700',
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginTop: 12,
    marginBottom: 6,
  },
  avatarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  avatarPill: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
  },
  avatarSelected: {
    borderWidth: 2.5,
  },
  avatarEmoji: {
    fontSize: 22,
  },
  input: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    fontWeight: '500',
  },
  errorText: {
    color: '#FF4D4F',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 10,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 20,
    marginBottom: 8,
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
  },
  cancelText: {
    fontSize: 14,
    fontWeight: '700',
  },
  saveBtn: {
    flex: 1.4,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
  },
  saveText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});
