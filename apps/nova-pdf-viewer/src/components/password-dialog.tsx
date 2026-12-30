import { useState } from 'react';
import { Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** 암호가 걸린 PDF를 열 때 암호를 묻는 창. 입력값은 점으로 가려서 보여줍니다. */
export function PasswordDialog({
  visible,
  fileName,
  wrong,
  onSubmit,
  onCancel,
}: {
  visible: boolean;
  fileName: string;
  /** 직전에 입력한 암호가 틀렸을 때 true. */
  wrong: boolean;
  onSubmit: (password: string) => void;
  onCancel: () => void;
}) {
  const theme = useTheme();
  const [value, setValue] = useState('');

  // 창이 다시 열릴 때(틀린 암호 후 재입력 포함) 이전 입력을 비웁니다.
  // 효과 안에서 상태를 바꾸지 않고, visible이 바뀐 그 렌더에서 한 번만 맞춥니다. (React 권장 방식)
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setValue('');
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.root}>
        <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
          <ThemedText type="subtitle">암호가 필요합니다</ThemedText>
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>
            {fileName}
          </ThemedText>
          {wrong && (
            <ThemedText type="small" style={styles.error}>
              암호가 맞지 않습니다. 다시 입력해 주세요.
            </ThemedText>
          )}
          <TextInput
            value={value}
            onChangeText={setValue}
            autoFocus
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="암호"
            placeholderTextColor={theme.textSecondary}
            onSubmitEditing={() => onSubmit(value)}
            style={[styles.input, { color: theme.text, borderColor: theme.textSecondary }]}
          />
          <View style={styles.buttons}>
            <Pressable onPress={onCancel} style={styles.button}>
              <ThemedText themeColor="textSecondary">취소</ThemedText>
            </Pressable>
            <Pressable onPress={() => onSubmit(value)} style={styles.button}>
              <ThemedText type="smallBold" style={styles.ok}>
                열기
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
  error: { color: '#ff6b6b' },
  input: {
    borderWidth: 1,
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 16,
  },
  buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: Spacing.four },
  button: { paddingVertical: Spacing.two, paddingHorizontal: Spacing.two },
  ok: { color: '#208AEF' },
});
