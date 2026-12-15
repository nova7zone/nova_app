import { router, Stack, useFocusEffect } from 'expo-router';
import * as Linking from 'expo-linking';
import { useCallback, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppMenu, type AppMenuItem } from '@/components/app-menu';
import { RenameDialog } from '@/components/rename-dialog';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  formatDate,
  formatSize,
  loadLibrary,
  removeEntry,
  renameEntry,
  sortByRecent,
  type PdfEntry,
} from '@/lib/library';
import { apkUrl, checkForUpdate, installedVersion } from '@/lib/update';

export default function HomeScreen() {
  const theme = useTheme();
  const [entries, setEntries] = useState<PdfEntry[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [renaming, setRenaming] = useState<PdfEntry | null>(null);

  const runUpdateCheck = async () => {
    if (checking) return;
    setChecking(true);
    try {
      const result = await checkForUpdate();
      if (result.status === 'available') {
        Alert.alert(
          '새 버전이 있습니다',
          `현재 ${result.installed}\n최신 ${result.remote.versionName} (${result.remote.versionCode})`,
          [
            { text: '나중에', style: 'cancel' },
            { text: '받기', onPress: () => Linking.openURL(apkUrl()) },
          ],
        );
      } else {
        Alert.alert('최신 버전입니다', `현재 버전 ${result.installed}`);
      }
    } catch (e) {
      Alert.alert('업데이트 확인 실패', e instanceof Error ? e.message : String(e));
    } finally {
      setChecking(false);
    }
  };

  const showAbout = () => {
    const v = installedVersion();
    Alert.alert(
      'Nova PDF',
      `버전 ${v.name} (${v.code})\n패키지 ${v.packageName}\n\nPDF 뷰어. 파일은 앱 전용 폴더에 복사해 보관합니다.`,
    );
  };

  const menuItems: AppMenuItem[] = [
    { label: '업데이트 확인', onPress: runUpdateCheck },
    { label: '프로그램 정보', onPress: showAbout },
  ];

  const refresh = useCallback(async () => {
    setEntries(sortByRecent(await loadLibrary()));
  }, []);

  // 뷰어에서 돌아올 때마다 마지막 페이지와 열람 시각을 다시 읽습니다.
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  // 저장소를 직접 탐색해서 고릅니다. 실제 파일명이 나오도록 시스템 선택 창을 쓰지 않습니다.
  const openPicker = () => {
    router.push('/browse');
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

  // 길게 누르면 이름 변경과 삭제 중 고르게 합니다.
  const showItemActions = (entry: PdfEntry) => {
    Alert.alert(entry.name, undefined, [
      { text: '이름 변경', onPress: () => setRenaming(entry) },
      { text: '목록에서 삭제', style: 'destructive', onPress: () => confirmRemove(entry) },
      { text: '취소', style: 'cancel' },
    ]);
  };

  const saveName = async (name: string) => {
    if (!renaming) return;
    await renameEntry(renaming.id, name);
    setRenaming(null);
    refresh();
  };

  return (
    <ThemedView style={styles.container}>
      <Stack.Screen
        options={{
          title: 'Nova PDF',
          headerLeft: () => (
            <Pressable
              onPress={() => setMenuOpen(true)}
              hitSlop={12}
              accessibilityLabel="메뉴 열기"
              style={styles.menuButton}>
              {[0, 1, 2].map((i) => (
                <View key={i} style={[styles.menuBar, { backgroundColor: theme.text }]} />
              ))}
            </Pressable>
          ),
        }}
      />
      <AppMenu visible={menuOpen} items={menuItems} onClose={() => setMenuOpen(false)} />
      <RenameDialog
        visible={renaming !== null}
        initialName={renaming?.name ?? ''}
        onSave={saveName}
        onClose={() => setRenaming(null)}
      />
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
              onLongPress={() => showItemActions(item)}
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
            style={({ pressed }) => [styles.button, { opacity: pressed ? 0.6 : 1 }]}>
            <ThemedText style={styles.buttonText}>PDF 열기</ThemedText>
          </Pressable>
        </View>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  menuButton: { width: 40, height: 40, justifyContent: 'center', alignItems: 'center', gap: 5 },
  menuBar: { width: 22, height: 2.5, borderRadius: 2 },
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
