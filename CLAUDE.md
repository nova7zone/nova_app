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

- 대상 플랫폼은 **Android**와 **Windows**입니다. iOS 전용 설정이나 코드는 추가하지 않습니다.
  - Android 앱: Expo (`apps/nova-pdf-viewer`)
  - Windows 앱: Tauri 2 (`apps/nova-pdf-desktop`). 프론트엔드는 Vite + TypeScript, 네이티브는 `src-tauri/`입니다.
- 각 앱의 `app.json`에는 `"platforms": ["android"]`를 두고 `web` 설정(특히 `"output": "server"`)을 넣지 않습니다. 넣으면 EAS 빌드의 JS 번들 단계에서 서버용 번들을 만들다가 네이티브 모듈 오류(`__fbBatchedBridgeConfig is not set`)로 실패합니다.
- 패키지 매니저는 **npm workspaces**입니다. 의존성 추가는 앱 폴더에서 `npx expo install <package>`로 합니다.
- 루트 `npm install` 한 번으로 모든 앱의 의존성이 설치됩니다. 앱 폴더 안에 `package-lock.json`이나 `node_modules`를 따로 만들지 않습니다.
- 앱 폴더 이름과 `package.json`의 `name`, `app.json`의 `slug`는 소문자-하이픈으로 통일합니다 (예: `nova-pdf-viewer`).
- Android 패키지명은 `com.nova7zone.<slug에서 하이픈 제거>` 규칙을 씁니다 (예: `com.nova7zone.novapdfviewer`). 한 번 배포한 뒤에는 바꾸지 않습니다. 바꾸면 휴대폰에서 다른 앱으로 인식됩니다.
- 앱마다 EAS 프로젝트가 따로 있습니다. 새 앱은 그 앱 폴더에서 `npx eas-cli@latest init`으로 연결합니다.
- Expo Go가 지원하지 않는 네이티브 라이브러리(예: `react-native-pdf`)를 쓰므로, 테스트는 개발 빌드(`eas build --profile development`)로 합니다.
- 작업을 마치기 전에 해당 앱 폴더에서 `npx expo lint`와 `npx tsc --noEmit`을 통과시킵니다.

## 빌드와 배포

모든 명령은 저장소 루트에서 실행합니다.

| 명령 | 하는 일 |
|---|---|
| `npm run release -- <slug>` | EAS 빌드(preview APK) → 다운로드 → Drive `nova_app/<slug>/<slug>.apk`에 덮어쓰기, `version.json` 갱신 |
| `npm run release -- <slug> --skip-build` | 빌드 없이 마지막 성공 빌드만 Drive에 반영 |
| `npm run release:pdf` | `npm run release -- nova-pdf-viewer` 단축 명령 |
| `npm run qr -- <slug> <Drive 파일 링크>` | Drive APK를 가리키는 QR 생성 (`docs/qr/`, Drive `nova_app/<slug>/` 폴더), 파일 ID를 `release.config.json`에 기록 |
| `npm run release:desktop` | Windows 설치 파일(NSIS)을 로컬에서 빌드 → Drive `nova_app/nova-pdf-desktop/nova-pdf-desktop-setup.exe`에 덮어쓰기, `version.json` 갱신. 빌드에 Rust와 Visual Studio C++ 빌드 도구가 필요합니다 |
| `npm run new-app -- <slug> "<표시 이름>"` | `templates/expo-app`으로 `apps/<slug>` 생성 |

- Drive 폴더 경로와 앱별 Drive 파일 ID는 `release.config.json`에 있습니다.
- Drive 구조는 앱마다 폴더 하나입니다. 새 앱 파일이 다른 앱과 섞이지 않게 합니다.
  ```
  nova_app/
  └─ <slug>/
     ├─ <slug>.apk        # 최신 APK (같은 이름으로 덮어씀)
     ├─ <slug>-qr.png
     └─ version.json      # { versionName, versionCode, buildId, updatedAt } — Drive 기록용
  ```
- **앱의 업데이트 확인은 GitHub를 봅니다.** 저장소(`nova7zone/nova_app`)가 공개라서 로그인 없이 읽습니다.
  - `versions/<slug>.json`: 앱이 읽는 버전 정보 (`versionCode`, `downloadUrl` 등). release 스크립트가 갱신하고 커밋·푸시합니다.
  - 설치 파일(APK, 설치 exe)은 git이 아니라 GitHub **릴리스 파일**로 올립니다. 태그는 Android `<slug>-v<버전>-build<코드>`, Windows `<slug>-v<버전>`입니다.
  - release 스크립트는 푸시하지 않은 커밋이 있으면 멈춥니다. 먼저 `git push` 합니다.
  - 앱은 `downloadUrl`이 이 저장소의 릴리스 주소일 때만 엽니다.
- APK는 **같은 파일명에 덮어써야** Drive 파일 ID와 QR이 유지됩니다. Drive의 APK를 지우거나 이름을 바꾸지 않습니다. 바뀌었다면 `npm run qr`로 QR을 다시 만듭니다.
- EAS 빌드 결과(APK)는 Expo 서버에서 일정 기간 뒤 만료됩니다. 오래 쓰는 링크는 Drive 쪽입니다.
- EAS는 커밋된 내용으로 빌드합니다. 배포 전에 커밋합니다.
- APK, AAB, keystore 파일은 git에 커밋하지 않습니다. 서명 키는 EAS가 관리합니다.

## 새 앱 추가

1. `npm run new-app -- <slug> "<표시 이름>"` (예: `npm run new-app -- nova-memo "Nova Memo"`)
2. `npm install`, 그리고 `apps/<slug>`에서 `npx eas-cli@latest init`
3. 커밋 후 `npm run release -- <slug>`
4. Drive 동기화가 끝나면 Drive 웹에서 APK 링크를 복사해 `npm run qr -- <slug> <링크>`
5. 템플릿 자체를 고칠 때는 `templates/expo-app`을 수정합니다. 이미 만든 앱에는 반영되지 않습니다.
