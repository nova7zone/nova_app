# nova_app

Evan의 개인용 Android 앱 모음 모노레포입니다. 스토어 배포 없이 APK를 Google Drive에 올리고 QR로 설치합니다.

Expo/React Native 공통 규칙은 @AGENTS.md 를 따릅니다.

## 구조

```
nova_app/
├─ apps/                 # 앱 하나당 폴더 하나 (각자 독립된 Expo 프로젝트)
│  └─ nova-pdf-viewer/   # PDF 뷰어
├─ packages/             # 앱 두 곳 이상이 쓰는 공통 코드
├─ CLAUDE.md
└─ package.json          # npm workspaces (apps/*, packages/*)
```

## 규칙

- 대상 플랫폼은 **Android만**입니다. iOS 전용 설정이나 코드는 추가하지 않습니다.
- 각 앱의 `app.json`에는 `"platforms": ["android"]`를 두고 `web` 설정(특히 `"output": "server"`)을 넣지 않습니다. 넣으면 EAS 빌드의 JS 번들 단계에서 서버용 번들을 만들다가 네이티브 모듈 오류(`__fbBatchedBridgeConfig is not set`)로 실패합니다.
- 패키지 매니저는 **npm workspaces**입니다. 의존성 추가는 앱 폴더에서 `npx expo install <package>`로 합니다.
- 루트 `npm install` 한 번으로 모든 앱의 의존성이 설치됩니다. 앱 폴더 안에 `package-lock.json`이나 `node_modules`를 따로 만들지 않습니다.
- 앱 폴더 이름과 `package.json`의 `name`, `app.json`의 `slug`는 소문자-하이픈으로 통일합니다 (예: `nova-pdf-viewer`).
- Android 패키지명은 `com.nova7zone.<slug에서 하이픈 제거>` 규칙을 씁니다 (예: `com.nova7zone.novapdfviewer`). 한 번 배포한 뒤에는 바꾸지 않습니다. 바꾸면 휴대폰에서 다른 앱으로 인식됩니다.
- 앱마다 EAS 프로젝트가 따로 있습니다. 새 앱은 그 앱 폴더에서 `npx eas-cli@latest init`으로 연결합니다.
- Expo Go가 지원하지 않는 네이티브 라이브러리(예: `react-native-pdf`)를 쓰므로, 테스트는 개발 빌드(`eas build --profile development`)로 합니다.
- 작업을 마치기 전에 해당 앱 폴더에서 `npx expo lint`와 `npx tsc --noEmit`을 통과시킵니다.

## 빌드와 배포

- 빌드: 앱 폴더에서 `npx eas-cli@latest build -p android --profile preview` (APK 생성).
- 배포: 결과 APK를 `I:\내 드라이브\nova_app\<앱 slug>.apk` 에 **같은 파일명으로 덮어씁니다**. 파일명을 바꾸면 Drive 링크와 QR이 바뀝니다.
- APK, AAB, keystore 파일은 git에 커밋하지 않습니다. 서명 키는 EAS가 관리합니다.

## 새 앱 추가

1. `apps/<새-앱>/` 에 Expo 앱을 만듭니다.
2. `package.json`의 `name`, `app.json`의 `name`/`slug`/`android.package`를 위 규칙대로 맞춥니다.
3. 앱 폴더에서 `npx eas-cli@latest init`, 루트에서 `npm install`.
4. 루트 `package.json` scripts에 단축 명령을 추가합니다.
