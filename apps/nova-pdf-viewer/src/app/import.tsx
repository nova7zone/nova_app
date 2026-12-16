import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, Alert, StyleSheet } from 'react-native';

import { ThemedView } from '@/components/themed-view';
import { importPdfFromUri } from '@/lib/library';

/** 다른 앱에서 넘어온 PDF를 앱 폴더로 가져온 뒤 바로 엽니다. */
export default function ImportScreen() {
  const { uri } = useLocalSearchParams<{ uri?: string }>();

  useEffect(() => {
    if (!uri) {
      router.replace('/');
      return;
    }
    let alive = true;
    importPdfFromUri(uri)
      .then((entry) => {
        if (!alive) return;
        // 최근 파일 화면을 바닥에 두고 뷰어를 연 상태로 만듭니다. 뒤로 가면 최근 파일로 돌아갑니다.
        router.replace('/');
        router.push({ pathname: '/viewer/[id]', params: { id: entry.id } });
      })
      .catch((e) => {
        if (!alive) return;
        Alert.alert('파일을 가져올 수 없습니다', e instanceof Error ? e.message : String(e));
        router.replace('/');
      });
    return () => {
      alive = false;
    };
  }, [uri]);

  return (
    <ThemedView style={styles.center}>
      <ActivityIndicator />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
