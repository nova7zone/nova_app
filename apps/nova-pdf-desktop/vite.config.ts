import { defineConfig } from 'vite';

// Tauri가 frontendDist(dist)를 읽어 앱 창에 띄웁니다.
export default defineConfig({
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: {
    outDir: 'dist',
    target: 'es2022',
    emptyOutDir: true,
    // pdf.js 자체가 커서 경고 기준을 높입니다. 로컬 앱이라 네트워크 부담은 없습니다.
    chunkSizeWarningLimit: 1500,
  },
});
