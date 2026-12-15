import { useState } from 'react';
import { Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Props = {
  visible: boolean;
  pageCount: number;
  onClose: () => void;
  onSubmit: (page: number) => void;
};

export function PageJumpDialog({ visible, pageCount, onClose, onSubmit }: Props) {
  const theme = useTheme();
  const [value, setValue] = useState('');

  const submit = () => {
    const page = Number.parseInt(value, 10);
    if (Number.isFinite(page) && page >= 1 && page <= pageCount) {
      onSubmit(page);
      setValue('');
      onClose();
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={[styles.card, { backgroundColor: theme.background }]}>
          <ThemedText type="smallBold">페이지 이동 (1–{pageCount})</ThemedText>
          <TextInput
            autoFocus
            keyboardType="number-pad"
            value={value}
            onChangeText={setValue}
            onSubmitEditing={submit}
            placeholder="페이지 번호"
            placeholderTextColor={theme.textSecondary}
            style={[styles.input, { color: theme.text, backgroundColor: theme.backgroundElement }]}
          />
          <View style={styles.actions}>
            <Pressable onPress={onClose} style={styles.action}>
              <ThemedText themeColor="textSecondary">취소</ThemedText>
            </Pressable>
            <Pressable onPress={submit} style={styles.action}>
              <ThemedText type="smallBold" style={styles.primary}>
                이동
              </ThemedText>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    padding: Spacing.five,
  },
  card: { borderRadius: Spacing.three, padding: Spacing.four, gap: Spacing.three },
  input: { borderRadius: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, fontSize: 18 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: Spacing.two },
  action: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  primary: { color: '#208AEF' },
});
