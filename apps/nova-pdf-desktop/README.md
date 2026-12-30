# Nova PDF (Windows)

광고 없이 PDF를 간단하게 보기 위해 만든 개인용 Windows PDF 뷰어입니다. Tauri 2와 Vite(TypeScript)로 만들었고, 설치 파일이 2~4MB 정도로 가볍습니다.

## 기능
- 탭으로 여러 PDF 열기 (`Ctrl+W` 닫기, `Ctrl+Tab` 이동)
- 암호가 걸린 PDF 열기
- 내용 검색과 검색어 하이라이트, 쪽 이동
- 확대·축소 50~300% (`Ctrl + +/-/0`, `Ctrl + 휠`)
- 쪽 범위 인쇄
- 쪽 지우기·다른 PDF의 쪽 추가 후 새 파일로 저장 (원본은 그대로. 원본이나 쪽을 가져온 파일 경로를 고르면 저장하지 않고 안내하며, 쓰는 도중 실패해도 기존 파일이 남습니다. 암호가 걸린 PDF는 편집 불가)
- 최근 파일 목록, 파일별 마지막 쪽 기억
- 탐색기에서 PDF를 열면 이 앱으로 열기 (연결 프로그램 등록). 이미 실행 중이면 새 탭으로 열립니다.
- 업데이트 확인(GitHub)

## 개발
Rust와 Visual Studio C++ 빌드 도구가 필요합니다. 수정한 뒤에는 저장소 루트에서 `npm run check`를 돌립니다.

```
cd apps/nova-pdf-desktop
npm run tauri dev
```

## 배포
저장소 루트에서 실행합니다.

```
npm run release:desktop
```

설치 파일(NSIS) 빌드 → Google Drive 업로드 → GitHub 릴리스 생성과 `versions/nova-pdf-desktop.json` 갱신까지 합니다. 먼저 `src/update.ts`의 `APP_VERSION`, `APP_VERSION_CODE`와 `src-tauri/tauri.conf.json`, `Cargo.toml`의 버전을 올립니다.

## 구조
- `src/main.ts` 탭, 목록, 인쇄·편집 창
- `src/viewer.ts` pdf.js로 쪽 그리기, 검색·하이라이트, 확대·축소
- `src/pdf-edit.ts` 쪽 지우기·추가(pdf-lib)
- `src/print.ts` 쪽 범위 인쇄
- `src/update.ts` 업데이트 확인
- `src-tauri/` Rust(파일 읽기·쓰기, 단일 인스턴스, 파일 연결)
