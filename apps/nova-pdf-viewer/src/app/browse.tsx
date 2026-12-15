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
  hasAllFilesAccess,
  listFolder,
  openAllFilesSettings,
  ROOT_PATH,
  START_PATH,
  type StorageItem,
} from '@/lib/storage';

/** 저장소 폴더를 직접 탐색해서 PDF를 고릅니다. 실제 파일명이 그대로 나옵니다. */
export default function BrowseScreen() {
  const theme = useTheme();
  const { path } = useLocalSearchParams<{ path?: string }>();
  const folder = path ?? START_PATH;

  const [access, setAccess] = useState<boolean | null>(null);
  const [items, setItems] = useState<StorageItem[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const ok = await hasAllFilesAccess();
    setAccess(ok);
    if (!ok) return;
    try {
      setItems(await listFolder(folder));
    } catch (e) {
      Alert.alert('폴더를 열 수 없습니다', e instanceof Error ? e.message : String(e));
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

  if (access === null) {
    return (
      <ThemedView style={styles.center}>
        <ActivityIndicator />
      </ThemedView>
    );
  }

  if (!access) {
    return (
      <ThemedView style={styles.center}>
        <ThemedText style={styles.message}>
          저장소의 PDF 파일 이름을 보려면 「모든 파일 접근」 권한이 필요합니다.{'\n'}설정에서 허용한 뒤 돌아오세요.
        </ThemedText>
        <Pressable
          onPress={() => openAllFilesSettings(Application.applicationId ?? '')}
          style={[styles.button, { backgroundColor: '#208AEF' }]}>
          <ThemedText style={styles.buttonText}>권한 설정 열기</ThemedText>
        </Pressable>
      </ThemedView>
    );
  }

  const shown = folder.startsWith(ROOT_PATH) ? folder.slice(ROOT_PATH.length) || '/' : folder;

  return (
    <ThemedView style={styles.container}>
      <ThemedText type="small" themeColor="textSecondary" style={styles.path} numberOfLines={1}>
        {shown}
      </ThemedText>
      <FlatList
        data={items}
        keyExtractor={(item) => item.path}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <ThemedText themeColor="textSecondary" style={styles.empty}>
            PDF 파일과 폴더가 없습니다.
          </ThemedText>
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
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.four, gap: Spacing.three },
  message: { textAlign: 'center' },
  button: { paddingVertical: Spacing.three, paddingHorizontal: Spacing.four, borderRadius: Spacing.three },
  buttonText: { color: '#ffffff', fontWeight: 700 },
  path: { paddingHorizontal: Spacing.three, paddingTop: Spacing.two },
  list: { padding: Spacing.three, gap: Spacing.two, flexGrow: 1 },
  empty: { textAlign: 'center', marginTop: Spacing.six },
  row: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one },
  overlay: { ...StyleSheet.absoluteFill,alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.3)' },
});
