# Nova PDF

개인용 Android PDF 뷰어입니다.

## 기능 (MVP)
- 시스템 파일 선택기로 PDF 열기 (앱 전용 폴더에 복사해 보관)
- 세로 스크롤 보기, 두 번 탭/핀치 확대
- 페이지 이동: 처음/이전/다음/끝, 페이지 번호 눌러 직접 이동
- 화면 한 번 탭으로 상단·하단 바 숨기기
- 최근 파일 목록, 파일별 마지막 페이지 기억 (길게 눌러 목록에서 삭제)

## 개발
Expo Go에서는 동작하지 않습니다 (`react-native-pdf` 네이티브 모듈). 개발 빌드를 씁니다.

```
npx eas-cli@latest build -p android --profile development   # 개발용 APK (한 번만, 네이티브 의존성 바뀔 때 다시)
npx expo start                                              # 휴대폰의 개발 빌드 앱에서 접속
```

## 배포
```
npx eas-cli@latest build -p android --profile preview
```
결과 APK를 `I:\내 드라이브\nova_app\nova-pdf-viewer.apk` 에 덮어씁니다.

## 구조
- `src/app/index.tsx` 최근 파일 목록과 열기 버튼
- `src/app/viewer/[id].tsx` PDF 뷰어
- `src/lib/library.ts` 파일 복사, 목록 저장(`documents/library.json`)
