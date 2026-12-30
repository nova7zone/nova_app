import { useState } from 'react';
import { Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** 파일 이름을 바꾸는 입력 창. Android에서 동작하도록 Alert.prompt 대신 직접 만듭니다. */
export function RenameDialog({
  visible,
  initialName,
  onSave,
  onClose,
}: {
  visible: boolean;
  initialName: string;
  onSave: (name: string) => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const [value, setValue] = useState(initialName);

  // 창이 열릴 때, 또는 열려 있는 동안 이름이 바뀔 때 입력값을 새 이름으로 맞춥니다.
  // 효과 안에서 상태를 바꾸지 않고, 바뀐 그 렌더에서 한 번만 맞춥니다. (React 권장 방식)
  const [synced, setSynced] = useState({ visible, initialName });
  if (synced.visible !== visible || synced.initialName !== initialName) {
    setSynced({ visible, initialName });
    if (visible) setValue(initialName);
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="취소" />
        <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
          <ThemedText type="subtitle" style={styles.title}>
            이름 변경
          </ThemedText>
          <TextInput
            value={value}
            onChangeText={setValue}
            autoFocus
            selectTextOnFocus
            placeholder="파일 이름"
            placeholderTextColor={theme.textSecondary}
            style={[styles.input, { color: theme.text, borderColor: theme.textSecondary }]}
          />
          <View style={styles.buttons}>
            <Pressable onPress={onClose} style={styles.button}>
              <ThemedText themeColor="textSecondary">취소</ThemedText>
            </Pressable>
            <Pressable onPress={() => onSave(value)} style={styles.button}>
              <ThemedText type="smallBold" style={{ color: '#208AEF' }}>
                저장
              </ThemedText>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'center', padding: Spacing.four, backgroundColor: 'rgba(0,0,0,0.4)' },
  card: { borderRadius: Spacing.three, padding: Spacing.four, gap: Spacing.three },
  title: { marginBottom: Spacing.one },
  input: { borderWidth: 1, borderRadius: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, fontSize: 16 },
  buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: Spacing.four },
  button: { paddingVertical: Spacing.two, paddingHorizontal: Spacing.two },
});
