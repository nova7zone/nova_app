import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** 이만큼 끌어야 동작이 실행됩니다. */
const THRESHOLD = 90;

/**
 * 오른쪽으로 밀면 onSwipeRight, 왼쪽으로 밀면 onSwipeLeft가 실행됩니다.
 * 탭은 onPress, 길게 누르면 onLongPress가 실행됩니다.
 */
export function SwipeRow({
  children,
  onPress,
  onLongPress,
  onSwipeRight,
  onSwipeLeft,
}: {
  children: ReactNode;
  onPress: () => void;
  onLongPress: () => void;
  onSwipeRight: () => void;
  onSwipeLeft: () => void;
}) {
  const theme = useTheme();
  const x = useRef(new Animated.Value(0)).current;

  // PanResponder는 처음 만들 때의 콜백을 쓰므로, 최신 콜백은 ref로 가리킵니다.
  const handlers = useRef({ onSwipeRight, onSwipeLeft });
  useEffect(() => {
    handlers.current = { onSwipeRight, onSwipeLeft };
  }, [onSwipeRight, onSwipeLeft]);

  const springBack = () => {
    Animated.spring(x, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
  };

  const panResponder = useRef(
    PanResponder.create({
      // 가로로 충분히 움직였을 때만 스와이프로 봅니다. 세로 스크롤은 목록이 처리합니다.
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderMove: (_, g) => x.setValue(g.dx),
      onPanResponderRelease: (_, g) => {
        springBack();
        if (g.dx > THRESHOLD) handlers.current.onSwipeRight();
        else if (g.dx < -THRESHOLD) handlers.current.onSwipeLeft();
      },
      onPanResponderTerminate: springBack,
    }),
  ).current;

  return (
    <Animated.View
      {...panResponder.panHandlers}
      style={[styles.row, { backgroundColor: theme.backgroundElement, transform: [{ translateX: x }] }]}>
      <Pressable onPress={onPress} onLongPress={onLongPress} style={styles.content}>
        {children}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { padding: Spacing.three, borderRadius: Spacing.three },
  content: { gap: Spacing.one },
});
