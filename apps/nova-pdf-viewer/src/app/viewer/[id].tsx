import { router, Stack, useLocalSearchParams } from 'expo-router';
import { File } from 'expo-file-system';
import * as FileSystem from 'expo-file-system/legacy';
import { Alert } from 'react-native';
import { useEffect, useRef, useState } from 'react';
import type { Ref } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View, type ViewStyle, type StyleProp } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView as RNWebView } from 'react-native-webview';

import { PageJumpDialog } from '@/components/page-jump-dialog';
import { PasswordDialog } from '@/components/password-dialog';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { PdfEditDialog, type EditSubmit } from '@/components/pdf-edit-dialog';
import { getEntry, loadLibrary, saveEditedEntry, updateEntry, type PdfEntry } from '@/lib/library';
import { buildViewerHtml } from '@/lib/pdf-viewer-html';
import { loadViewerSources } from '@/lib/pdf-viewer-assets';
import { editPdf } from '@/lib/pdf-edit';

type WebViewHandle = { injectJavaScript: (script: string) => void };

// react-native-webview 14의 타입이 현재 React Native 타입과 맞지 않아 쓰는 props만 직접 적습니다.
type PdfWebViewProps = {
  ref?: Ref<WebViewHandle>;
  originWhitelist: string[];
  source: { html: string };
  javaScriptEnabled?: boolean;
  domStorageEnabled?: boolean;
  allowFileAccess?: boolean;
  onMessage: (event: { nativeEvent: { data: string } }) => void;
  onError?: (event: { nativeEvent: { description: string } }) => void;
  style?: StyleProp<ViewStyle>;
};
const PdfWebView = RNWebView as unknown as React.ComponentType<PdfWebViewProps>;

type WebMessage =
  | { type: 'ready' }
  | { type: 'password'; wrong: boolean }
  | { type: 'page'; page: number; total: number }
  | { type: 'error'; message: string };

export default function ViewerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const webRef = useRef<WebViewHandle>(null);

  const [entry, setEntry] = useState<PdfEntry | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [html, setHtml] = useState<string | null>(null);
  const [webReady, setWebReady] = useState(false);
  const [opened, setOpened] = useState(false);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editBusy, setEditBusy] = useState(false);
  const [candidates, setCandidates] = useState<PdfEntry[]>([]);
  // 암호 입력 창. null이면 닫혀 있고, wrong은 직전에 입력한 암호가 틀렸다는 뜻입니다.
  const [passwordPrompt, setPasswordPrompt] = useState<{ wrong: boolean } | null>(null);
  // 암호가 필요했던 PDF는 pdf-lib로 편집할 수 없습니다.
  const [encrypted, setEncrypted] = useState(false);

  // 마지막으로 본 페이지를 기억해 두었다가 화면을 떠날 때 저장합니다.
  const pageRef = useRef(1);

  useEffect(() => {
    let alive = true;
    getEntry(id).then((found) => {
      if (!alive) return;
      if (!found) {
        setNotFound(true);
        return;
      }
      setEntry(found);
      setPage(found.lastPage);
      pageRef.current = found.lastPage;
      updateEntry(found.id, { lastOpenedAt: Date.now() });
    });
    loadViewerSources()
      .then(({ lib, worker }) => {
        if (alive) setHtml(buildViewerHtml(lib, worker));
      })
      .catch((e) => {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      alive = false;
      updateEntry(id, { lastPage: pageRef.current });
    };
  }, [id]);

  // WebView 준비와 PDF 데이터가 모두 있으면 한 번만 PDF를 넘깁니다.
  useEffect(() => {
    if (!entry || !webReady || opened) return;
    let alive = true;
    FileSystem.readAsStringAsync(entry.uri, { encoding: FileSystem.EncodingType.Base64 })
      .then((b64) => {
        if (!alive) return;
        webRef.current?.injectJavaScript(`openPdf(${JSON.stringify(b64)}, ${entry.lastPage}); true;`);
        setOpened(true);
      })
      .catch((e) => {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      alive = false;
    };
  }, [entry, webReady, opened]);

  const goTo = (target: number) => {
    if (target < 1 || target > pageCount) return;
    webRef.current?.injectJavaScript(`goToPage(${target}); true;`);
  };

  const submitPassword = (password: string) => {
    setPasswordPrompt(null);
    webRef.current?.injectJavaScript(`submitPassword(${JSON.stringify(password)}); true;`);
  };

  // 암호 입력을 취소하면 열기를 중단하고 이전 화면으로 돌아갑니다.
  const cancelPassword = () => {
    setPasswordPrompt(null);
    webRef.current?.injectJavaScript('cancelPassword(); true;');
    router.back();
  };

  const openEdit = async () => {
    if (!entry) return;
    if (encrypted) {
      Alert.alert('편집할 수 없습니다', '암호가 걸린 PDF는 편집할 수 없습니다. 암호를 해제한 파일로 다시 열어 주세요.');
      return;
    }
    const all = await loadLibrary();
    setCandidates(all.filter((e) => e.id !== entry.id));
    setEditOpen(true);
  };

  // 지우기·추가를 적용해 새 파일로 저장합니다. 원본은 건드리지 않습니다.
  const runEdit = async (req: EditSubmit) => {
    if (!entry) return;
    if (!req.deleteSpec.trim() && !req.source) {
      Alert.alert('변경할 내용이 없습니다', '지울 쪽을 적거나 가져올 PDF를 고르세요.');
      return;
    }
    setEditBusy(true);
    try {
      const srcBytes = new Uint8Array(await new File(entry.uri).arrayBuffer());
      const insert = req.source
        ? {
            bytes: new Uint8Array(await new File(req.source.uri).arrayBuffer()),
            spec: req.insertSpec,
            after: page,
          }
        : undefined;
      const out = await editPdf(srcBytes, { deleteSpec: req.deleteSpec, insert });
      const saved = await saveEditedEntry(entry, out);
      setEditOpen(false);
      Alert.alert('새 파일로 저장했습니다', saved.name, [
        { text: '닫기', style: 'cancel' },
        { text: '열기', onPress: () => router.replace({ pathname: '/viewer/[id]', params: { id: saved.id } }) },
      ]);
    } catch (e) {
      Alert.alert('저장하지 못했습니다', e instanceof Error ? e.message : String(e));
    } finally {
      setEditBusy(false);
    }
  };

  const onMessage = (event: { nativeEvent: { data: string } }) => {
    let msg: WebMessage;
    try {
      msg = JSON.parse(event.nativeEvent.data) as WebMessage;
    } catch {
      return;
    }
    if (msg.type === 'ready') {
      setWebReady(true);
    } else if (msg.type === 'password') {
      setEncrypted(true);
      setPasswordPrompt({ wrong: msg.wrong });
    } else if (msg.type === 'page') {
      setPage(msg.page);
      pageRef.current = msg.page;
      if (msg.total !== pageCount) {
        setPageCount(msg.total);
        if (entry && entry.pageCount !== msg.total) updateEntry(entry.id, { pageCount: msg.total });
      }
    } else if (msg.type === 'error') {
      setError(msg.message);
    }
  };

  if (notFound) {
    return (
      <ThemedView style={styles.center}>
        <ThemedText themeColor="textSecondary">파일을 찾을 수 없습니다.</ThemedText>
      </ThemedView>
    );
  }

  if (!entry) {
    return (
      <ThemedView style={styles.center}>
        <ActivityIndicator />
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.container}>
      <Stack.Screen options={{ title: entry.name }} />

      {error ? (
        <View style={styles.center}>
          <ThemedText themeColor="textSecondary">PDF를 표시할 수 없습니다.</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {error}
          </ThemedText>
        </View>
      ) : html ? (
        <PdfWebView
          ref={webRef}
          originWhitelist={['*']}
          source={{ html }}
          javaScriptEnabled
          domStorageEnabled
          allowFileAccess
          onMessage={onMessage}
          onError={(e) => setError(e.nativeEvent.description)}
          style={[styles.web, { backgroundColor: theme.backgroundElement }]}
        />
      ) : (
        <View style={styles.center}>
          <ActivityIndicator />
        </View>
      )}

      {pageCount > 0 && (
        <View
          style={[
            styles.bar,
            { backgroundColor: theme.background, paddingBottom: insets.bottom + Spacing.two },
          ]}>
          <Pressable onPress={() => goTo(1)} style={styles.barButton} hitSlop={8}>
            <ThemedText>⏮</ThemedText>
          </Pressable>
          <Pressable onPress={() => goTo(page - 1)} style={styles.barButton} hitSlop={8}>
            <ThemedText>◀</ThemedText>
          </Pressable>
          <Pressable onPress={() => setJumpOpen(true)} style={styles.pageLabel} hitSlop={8}>
            <ThemedText type="smallBold">
              {page} / {pageCount}
            </ThemedText>
          </Pressable>
          <Pressable onPress={() => goTo(page + 1)} style={styles.barButton} hitSlop={8}>
            <ThemedText>▶</ThemedText>
          </Pressable>
          <Pressable onPress={() => goTo(pageCount)} style={styles.barButton} hitSlop={8}>
            <ThemedText>⏭</ThemedText>
          </Pressable>
          <Pressable onPress={openEdit} style={styles.barButton} hitSlop={8}>
            <ThemedText>✎</ThemedText>
          </Pressable>
        </View>
      )}

      <PdfEditDialog
        visible={editOpen}
        currentPage={page}
        pageCount={pageCount}
        candidates={candidates}
        busy={editBusy}
        onClose={() => setEditOpen(false)}
        onSubmit={runEdit}
      />

      <PasswordDialog
        visible={passwordPrompt !== null}
        fileName={entry.name}
        wrong={passwordPrompt?.wrong ?? false}
        onSubmit={submitPassword}
        onCancel={cancelPassword}
      />

      <PageJumpDialog
        visible={jumpOpen}
        pageCount={pageCount}
        onClose={() => setJumpOpen(false)}
        onSubmit={goTo}
      />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.two, padding: Spacing.four },
  web: { flex: 1, width: '100%' },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
  },
  barButton: { padding: Spacing.two },
  pageLabel: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
});
