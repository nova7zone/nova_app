import { Stack, useLocalSearchParams } from 'expo-router';
import * as FileSystem from 'expo-file-system/legacy';
import { useEffect, useRef, useState } from 'react';
import type { Ref } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View, type ViewStyle, type StyleProp } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView as RNWebView } from 'react-native-webview';

import { PageJumpDialog } from '@/components/page-jump-dialog';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { getEntry, updateEntry, type PdfEntry } from '@/lib/library';
import { buildViewerHtml } from '@/lib/pdf-viewer-html';
import { loadViewerSources } from '@/lib/pdf-viewer-assets';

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

  const onMessage = (event: { nativeEvent: { data: string } }) => {
    let msg: WebMessage;
    try {
      msg = JSON.parse(event.nativeEvent.data) as WebMessage;
    } catch {
      return;
    }
    if (msg.type === 'ready') {
      setWebReady(true);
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
        </View>
      )}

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
