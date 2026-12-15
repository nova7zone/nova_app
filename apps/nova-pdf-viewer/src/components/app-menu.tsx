import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type AppMenuItem = {
  label: string;
  onPress: () => void;
};

/** 왼쪽에서 나오는 메뉴. 배경을 누르면 닫힙니다. */
export function AppMenu({
  visible,
  items,
  onClose,
}: {
  visible: boolean;
  items: AppMenuItem[];
  onClose: () => void;
}) {
  const theme = useTheme();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="메뉴 닫기" />
        <SafeAreaView edges={['top', 'bottom']} style={[styles.panel, { backgroundColor: theme.background }]}>
          <ThemedText type="subtitle" style={styles.title}>
            메뉴
          </ThemedText>
          {items.map((item) => (
            <Pressable
              key={item.label}
              onPress={() => {
                onClose();
                item.onPress();
              }}
              style={({ pressed }) => [styles.item, { backgroundColor: pressed ? theme.backgroundSelected : 'transparent' }]}>
              <ThemedText>{item.label}</ThemedText>
            </Pressable>
          ))}
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.4)' },
  panel: { width: '70%', maxWidth: 320, paddingHorizontal: Spacing.three, paddingTop: Spacing.three },
  title: { marginBottom: Spacing.three },
  item: { paddingVertical: Spacing.three, paddingHorizontal: Spacing.two, borderRadius: Spacing.two },
});
