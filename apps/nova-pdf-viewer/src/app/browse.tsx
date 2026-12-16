import * as Application from 'expo-application';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatDate, formatSize, importPdf } from '@/lib/library';
import {
  listFolder,
  openAllFilesSettings,
  parentOf,
  ROOT_PATH,
  START_PATH,
  type StorageItem,
} from '@/lib/storage';

/** 저장소 폴더를 직접 탐색해서 PDF를 고릅니다. 실제 파일명이 그대로 나옵니다. */
export default function BrowseScreen() {
  const theme = useTheme();
  const { path } = useLocalSearchParams<{ path?: string }>();
  const folder = path ?? START_PATH;
  const parent = parentOf(folder);

  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<StorageItem[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setItems(await listFolder(folder));
    } catch (e) {
      setItems([]);
      Alert.alert('폴더를 열 수 없습니다', e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [folder]);

  // 설정 화면에서 권한을 허용하고 돌아오면 다시 불러옵니다.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const openPdf = async (item: StorageItem) => {
    if (busy) return;
    setBusy(true);
    try {
      const entry = await importPdf({ path: item.path, name: item.name, size: item.size });
      router.replace({ pathname: '/viewer/[id]', params: { id: entry.id } });
    } catch (e) {
      Alert.alert('파일을 열 수 없습니다', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const goUp = () => {
    if (parent) router.replace({ pathname: '/browse', params: { path: parent } });
  };

  // 어느 폴더에 있든 최근 파일(첫 화면)로 돌아갑니다.
  const goHome = () => {
    router.dismissAll();
  };

  const shown = folder.startsWith(ROOT_PATH) ? folder.slice(ROOT_PATH.length) || '/' : folder;
  const pdfCount = items.filter((i) => !i.isDirectory).length;

  return (
    <ThemedView style={styles.container}>
      <View style={styles.topBar}>
        <ThemedText type="small" themeColor="textSecondary" style={styles.path} numberOfLines={1}>
          {shown}
        </ThemedText>
        {parent && (
          <Pressable onPress={goUp} style={[styles.upButton, { backgroundColor: theme.backgroundElement }]}>
            <ThemedText type="smallBold">⬆ 상위 폴더</ThemedText>
          </Pressable>
        )}
        <Pressable onPress={goHome} style={[styles.upButton, { backgroundColor: theme.backgroundElement }]}>
          <ThemedText type="smallBold">🏠 최근</ThemedText>
        </Pressable>
        <Pressable
          onPress={() => openAllFilesSettings(Application.applicationId ?? '')}
          style={[styles.upButton, { backgroundColor: theme.backgroundElement }]}>
          <ThemedText type="smallBold">🔐 권한</ThemedText>
        </Pressable>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.path}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <View style={styles.empty}>
              <ThemedText themeColor="textSecondary" style={styles.emptyText}>
                이 폴더에서 항목을 찾지 못했습니다.{'\n'}PDF가 있는데도 안 보이면 「모든 파일 접근」이 꺼져 있을 수 있습니다.
              </ThemedText>
              <Pressable
                onPress={() => openAllFilesSettings(Application.applicationId ?? '')}
                style={[styles.button, { backgroundColor: '#208AEF' }]}>
                <ThemedText style={styles.buttonText}>권한 설정 열기</ThemedText>
              </Pressable>
            </View>
          }
          ListFooterComponent={
            items.length > 0 && pdfCount === 0 ? (
              <ThemedText type="small" themeColor="textSecondary" style={styles.footer}>
                이 폴더에는 PDF가 없습니다. 폴더를 열어 보세요.
              </ThemedText>
            ) : undefined
          }
          renderItem={({ item }) => (
            <Pressable
              disabled={busy}
              onPress={() =>
                item.isDirectory
                  ? router.push({ pathname: '/browse', params: { path: item.path } })
                  : openPdf(item)
              }
              style={({ pressed }) => [styles.row, { backgroundColor: pressed ? theme.backgroundSelected : theme.backgroundElement }]}>
              <ThemedText numberOfLines={2}>{item.isDirectory ? `📁 ${item.name}` : item.name}</ThemedText>
              {!item.isDirectory && (
                <ThemedText type="small" themeColor="textSecondary">
                  {formatDate(item.lastModified)} · {formatSize(item.size)}
                </ThemedText>
              )}
            </Pressable>
          )}
        />
      )}

      {busy && (
        <View style={styles.overlay}>
          <ActivityIndicator />
        </View>
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingHorizontal: Spacing.three, paddingTop: Spacing.two },
  path: { flex: 1 },
  upButton: { paddingVertical: Spacing.one, paddingHorizontal: Spacing.two, borderRadius: Spacing.two },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.four, gap: Spacing.three },
  empty: { alignItems: 'center', marginTop: Spacing.six, gap: Spacing.three, paddingHorizontal: Spacing.four },
  emptyText: { textAlign: 'center' },
  footer: { textAlign: 'center', marginTop: Spacing.three },
  button: { paddingVertical: Spacing.three, paddingHorizontal: Spacing.four, borderRadius: Spacing.three },
  buttonText: { color: '#ffffff', fontWeight: 700 },
  list: { padding: Spacing.three, gap: Spacing.two, flexGrow: 1 },
  row: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one },
  overlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.3)' },
});
