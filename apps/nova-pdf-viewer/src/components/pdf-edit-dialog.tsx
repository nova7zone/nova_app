import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { PdfEntry } from '@/lib/library';

export type EditSubmit = {
  deleteSpec: string;
  source: PdfEntry | null;
  insertSpec: string;
};

/** 쪽 지우기와 다른 PDF의 쪽 추가를 입력받습니다. 저장은 새 파일로 합니다. */
export function PdfEditDialog({
  visible,
  currentPage,
  pageCount,
  candidates,
  busy,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  currentPage: number;
  pageCount: number;
  candidates: PdfEntry[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (value: EditSubmit) => void;
}) {
  const theme = useTheme();
  const [deleteSpec, setDeleteSpec] = useState('');
  const [insertSpec, setInsertSpec] = useState('');
  const [source, setSource] = useState<PdfEntry | null>(null);

  // 창이 열릴 때마다 입력을 비웁니다. 효과 안에서 상태를 바꾸지 않고, visible이 바뀐 그 렌더에서
  // 한 번만 맞춥니다. (React 권장 방식)
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setDeleteSpec('');
      setInsertSpec('');
      setSource(null);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={StyleSheet.absoluteFill} onPress={busy ? undefined : onClose} />
        <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
          <ThemedText type="subtitle">페이지 편집</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            원본은 그대로 두고, 편집한 내용을 새 파일로 저장합니다. (전체 {pageCount}쪽)
          </ThemedText>

          <ThemedText type="smallBold">지울 쪽</ThemedText>
          <TextInput
            value={deleteSpec}
            onChangeText={setDeleteSpec}
            placeholder="예: 2, 5-7"
            placeholderTextColor={theme.textSecondary}
            style={[styles.input, { color: theme.text, borderColor: theme.textSecondary }]}
          />

          <ThemedText type="smallBold">다른 PDF에서 쪽 추가</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {currentPage}쪽 뒤에 넣습니다. 가져올 파일을 고르세요.
          </ThemedText>
          <ScrollView style={styles.list} nestedScrollEnabled>
            {candidates.length === 0 ? (
              <ThemedText type="small" themeColor="textSecondary">
                앱에 저장된 다른 PDF가 없습니다. 먼저 파일 찾기에서 가져오세요.
              </ThemedText>
            ) : (
              candidates.map((c) => (
                <Pressable
                  key={c.id}
                  onPress={() => setSource(source?.id === c.id ? null : c)}
                  style={[
                    styles.option,
                    { backgroundColor: source?.id === c.id ? theme.backgroundSelected : 'transparent' },
                  ]}>
                  <ThemedText numberOfLines={1}>{c.name}</ThemedText>
                </Pressable>
              ))
            )}
          </ScrollView>
          {source && (
            <>
              <ThemedText type="small" themeColor="textSecondary">
                가져올 쪽 (비우면 전체)
              </ThemedText>
              <TextInput
                value={insertSpec}
                onChangeText={setInsertSpec}
                placeholder="예: 1-3"
                placeholderTextColor={theme.textSecondary}
                style={[styles.input, { color: theme.text, borderColor: theme.textSecondary }]}
              />
            </>
          )}

          <View style={styles.buttons}>
            {busy ? (
              <ActivityIndicator />
            ) : (
              <>
                <Pressable onPress={onClose} style={styles.button}>
                  <ThemedText themeColor="textSecondary">취소</ThemedText>
                </Pressable>
                <Pressable
                  onPress={() => onSubmit({ deleteSpec, source, insertSpec })}
                  style={styles.button}>
                  <ThemedText type="smallBold" style={{ color: '#208AEF' }}>
                    새 파일로 저장
                  </ThemedText>
                </Pressable>
              </>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'center', padding: Spacing.four, backgroundColor: 'rgba(0,0,0,0.4)' },
  card: { borderRadius: Spacing.three, padding: Spacing.four, gap: Spacing.two },
  input: { borderWidth: 1, borderRadius: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, fontSize: 16 },
  list: { maxHeight: 160 },
  option: { paddingVertical: Spacing.two, paddingHorizontal: Spacing.two, borderRadius: Spacing.two },
  buttons: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: Spacing.four, marginTop: Spacing.two },
  button: { paddingVertical: Spacing.two, paddingHorizontal: Spacing.two },
});
