import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';

export default function RootLayout() {
  const colorScheme = useColorScheme();
  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <StatusBar style="auto" />
      <Stack>
        <Stack.Screen name="index" options={{ title: 'Nova PDF' }} />
        <Stack.Screen name="browse" options={{ title: '파일 찾기' }} />
        <Stack.Screen name="viewer/[id]" options={{ title: '' }} />
      </Stack>
    </ThemeProvider>
  );
}
