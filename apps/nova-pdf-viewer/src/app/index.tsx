import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  formatDate,
  formatSize,
  loadLibrary,
  pickAndImportPdf,
  removeEntry,
  sortByRecent,
  type PdfEntry,
} from '@/lib/library';

export default function HomeScreen() {
  const theme = useTheme();
  const [entries, setEntries] = useState<PdfEntry[]>([]);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setEntries(sortByRecent(await loadLibrary()));
  }, []);

  // 뷰어에서 돌아올 때마다 마지막 페이지와 열람 시각을 다시 읽습니다.
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  const openPicker = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const entry = await pickAndImportPdf();
      if (entry) router.push({ pathname: '/viewer/[id]', params: { id: entry.id } });
    } catch (e) {
      Alert.alert('파일을 열 수 없습니다', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const confirmRemove = (entry: PdfEntry) => {
    Alert.alert('목록에서 삭제', `"${entry.name}"을(를) 앱에서 지울까요?\n원본 파일은 그대로 남습니다.`, [
      { text: '취소', style: 'cancel' },
      {
        text: '삭제',
        style: 'destructive',
        onPress: async () => {
          await removeEntry(entry.id);
          refresh();
        },
      },
    ]);
  };

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView edges={['bottom']} style={styles.container}>
        <FlatList
          data={entries}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            <ThemedText type="smallBold" themeColor="textSecondary" style={styles.sectionTitle}>
              최근 파일
            </ThemedText>
          }
          ListEmptyComponent={
            <ThemedText themeColor="textSecondary" style={styles.empty}>
              아직 연 파일이 없습니다.{'\n'}아래 버튼으로 PDF를 열어보세요.
            </ThemedText>
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() => router.push({ pathname: '/viewer/[id]', params: { id: item.id } })}
              onLongPress={() => confirmRemove(item)}
              style={({ pressed }) => [
                styles.row,
                { backgroundColor: pressed ? theme.backgroundSelected : theme.backgroundElement },
              ]}>
              <ThemedText numberOfLines={2}>{item.name}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {formatDate(item.lastOpenedAt)} · {formatSize(item.size)}
                {item.pageCount ? ` · ${item.lastPage}/${item.pageCount}쪽` : ''}
              </ThemedText>
            </Pressable>
          )}
        />
        <View style={styles.footer}>
          <Pressable
            onPress={openPicker}
            disabled={busy}
            style={({ pressed }) => [styles.button, { opacity: pressed || busy ? 0.6 : 1 }]}>
            <ThemedText style={styles.buttonText}>{busy ? '여는 중…' : 'PDF 열기'}</ThemedText>
          </Pressable>
        </View>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { padding: Spacing.three, gap: Spacing.two, flexGrow: 1 },
  sectionTitle: { marginBottom: Spacing.one },
  empty: { textAlign: 'center', marginTop: Spacing.six },
  row: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one },
  footer: { padding: Spacing.three },
  button: {
    backgroundColor: '#208AEF',
    borderRadius: Spacing.three,
    paddingVertical: Spacing.three,
    alignItems: 'center',
  },
  buttonText: { color: '#ffffff', fontWeight: 700 },
});
