# Nova PDF (Android)

광고 없이 PDF를 간단하게 보기 위해 만든 개인용 Android PDF 뷰어입니다.

## 기능
- PDF 보기(pdf.js), 내용 검색과 검색어 하이라이트(회전된 쪽 포함), 쪽 이동(처음/이전/다음/끝, 번호로 이동)
- 암호가 걸린 PDF 열기: 암호 입력 창, 틀리면 다시 입력, 취소하면 목록으로 (암호가 걸린 PDF는 편집할 수 없습니다)
- 파일 찾기: 저장소 폴더를 직접 탐색해 실제 파일명으로 고르기 ("모든 파일 접근" 권한 필요)
- 최근 파일 목록: 오른쪽으로 밀면 열기, 왼쪽으로 밀면 목록에서 삭제, 길게 누르면 이름 변경
- 파일별 마지막 쪽 기억
- 쪽 지우기·다른 PDF의 쪽 추가 후 새 파일로 저장 (원본은 그대로)
- 다른 앱의 "PDF로 열기"로 열기
- 햄버거 메뉴: 업데이트 확인, 프로그램 정보

## 개발
Expo Go에서는 동작하지 않습니다(네이티브 모듈). 개발 빌드를 씁니다. 수정한 뒤에는 저장소 루트에서 `npm run check`를 돌립니다.

```
npx eas-cli@latest build -p android --profile development   # 개발용 APK (네이티브 의존성이 바뀔 때만 다시)
npx expo start                                              # 휴대폰의 개발 빌드 앱에서 접속
```

## 배포
저장소 루트에서 실행합니다.

```
npm run release:pdf
```

EAS 빌드 → Google Drive 업로드 → GitHub 릴리스 생성과 `versions/nova-pdf-viewer.json` 갱신까지 한 번에 합니다. 자세한 규칙은 루트의 [CLAUDE.md](../../CLAUDE.md)를 참고하세요.

## 구조
- `src/app/index.tsx` 최근 파일 목록, 메뉴
- `src/app/browse.tsx` 파일 찾기
- `src/app/viewer/[id].tsx` PDF 뷰어(WebView + pdf.js)
- `src/lib/library.ts` 파일 가져오기, 목록 저장
- `src/lib/pdf-viewer-html.ts` 뷰어 화면(검색, 하이라이트)
- `src/lib/pdf-edit.ts` 쪽 지우기·추가
- `src/lib/update.ts` 업데이트 확인(GitHub)
