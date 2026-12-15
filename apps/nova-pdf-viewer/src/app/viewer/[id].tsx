import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import Pdf, { type PdfRef } from 'react-native-pdf';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PageJumpDialog } from '@/components/page-jump-dialog';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { getEntry, updateEntry, type PdfEntry } from '@/lib/library';

export default function ViewerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const pdfRef = useRef<PdfRef>(null);

  const [entry, setEntry] = useState<PdfEntry | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [barVisible, setBarVisible] = useState(true);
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
    return () => {
      alive = false;
      updateEntry(id, { lastPage: pageRef.current });
    };
  }, [id]);

  const goTo = (target: number) => {
    if (target < 1 || target > pageCount) return;
    pdfRef.current?.setPage(target);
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
      <Stack.Screen options={{ title: entry.name, headerShown: barVisible }} />

      {error ? (
        <View style={styles.center}>
          <ThemedText themeColor="textSecondary">PDF를 표시할 수 없습니다.</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {error}
          </ThemedText>
        </View>
      ) : (
        <Pdf
          ref={pdfRef}
          source={{ uri: entry.uri }}
          page={entry.lastPage}
          enablePaging={false}
          enableDoubleTapZoom
          enableAntialiasing
          fitPolicy={0}
          minScale={1}
          maxScale={5}
          spacing={8}
          style={[styles.pdf, { backgroundColor: theme.backgroundElement }]}
          onLoadComplete={(numberOfPages) => {
            setPageCount(numberOfPages);
            if (entry.pageCount !== numberOfPages) updateEntry(entry.id, { pageCount: numberOfPages });
          }}
          onPageChanged={(current) => {
            setPage(current);
            pageRef.current = current;
          }}
          onPageSingleTap={() => setBarVisible((v) => !v)}
          onError={(e) => setError(e instanceof Error ? e.message : String(e))}
        />
      )}

      {barVisible && pageCount > 0 && (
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
  pdf: { flex: 1, width: '100%' },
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
