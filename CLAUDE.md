# nova_app

Evan의 개인용 Android·Windows 앱 모음 모노레포입니다. 스토어 배포 없이 설치 파일(APK, Windows 설치 exe)을 Google Drive와 GitHub 릴리스에 올려 설치합니다.

Expo/React Native 공통 규칙은 @AGENTS.md 를 따릅니다.

## 구조

```
nova_app/
├─ apps/                 # 앱 하나당 폴더 하나
│  ├─ nova-pdf-viewer/   # PDF 뷰어 (Android, Expo)
│  └─ nova-pdf-desktop/  # PDF 뷰어 (Windows, Tauri)
├─ packages/             # 앱 두 곳 이상이 쓰는 공통 코드
├─ scripts/              # 배포·검사 스크립트 (release, release-desktop, check, new-app, qr)
├─ tests/                # 자동 테스트 (node --test, TypeScript를 바로 실행)
├─ versions/             # 앱이 읽는 버전 정보 (<slug>.json). release 스크립트가 갱신
├─ handoff/              # 작업 지시서 (아래 "handoff" 참고)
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
- Expo Go가 지원하지 않는 네이티브 라이브러리(예: `react-native-blob-util`, `react-native-webview`)를 쓰므로, 테스트는 개발 빌드(`eas build --profile development`)로 합니다.
- **작업을 마치기 전에 저장소 루트에서 `npm run check`를 통과시킵니다.** Android 타입 검사와 lint, Windows 타입 검사, 자동 테스트(`tests/`), Windows Rust 테스트를 한 번에 돌리고, 하나라도 실패하면 종료 코드가 0이 아닙니다. Rust 컴파일(1~2분)이 필요 없는 수정이면 `npm run check -- --fast`를 씁니다. 자동 테스트만 돌리려면 `npm test`입니다.
- Android lint 설정은 `apps/nova-pdf-viewer/eslint.config.js`에 있습니다. `npx expo lint`가 설정을 새로 만들거나 `package.json`을 바꾸면 안 됩니다. 그런 변경이 보이면 되돌리고 원인을 확인합니다.
- lint 경고를 없애려고 앱 동작을 바꾸지 않습니다. 동작이 바뀌는 수정은 따로 보고합니다.

## 빌드와 배포

모든 명령은 저장소 루트에서 실행합니다.

| 명령 | 하는 일 |
|---|---|
| `npm run release -- <slug>` | EAS 빌드(preview APK) → 다운로드 → Drive `nova_app/<slug>/<slug>.apk`에 덮어쓰기, `version.json` 갱신 |
| `npm run release -- <slug> --skip-build` | 빌드 없이 마지막 성공 빌드만 Drive·GitHub에 반영. 중간에 멈춘 배포를 같은 APK로 이어서 할 때도 씁니다 |
| `npm run release:pdf` | `npm run release -- nova-pdf-viewer` 단축 명령 |
| `npm run qr -- <slug> <Drive 파일 링크>` | Drive APK를 가리키는 QR 생성 (`docs/qr/`, Drive `nova_app/<slug>/` 폴더), 파일 ID를 `release.config.json`에 기록 |
| `npm run release:desktop` | Windows 설치 파일(NSIS)을 로컬에서 빌드 → Drive `nova_app/nova-pdf-desktop/nova-pdf-desktop-setup.exe`에 덮어쓰기, `version.json` 갱신 → GitHub 릴리스. 빌드에 Rust와 Visual Studio C++ 빌드 도구가 필요합니다. `-- --skip-build`로 이미 빌드된 같은 설치 파일로 이어서 할 수 있습니다 |
| `npm run check` | 타입 검사, lint, 자동 테스트, Rust 테스트를 한 번에 실행 (`-- --fast`는 Rust 제외) |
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
  - 앱은 `downloadUrl`이 이 저장소의 릴리스 주소일 때만 엽니다.
  - 저장소 이름, `main` 브랜치, `versions/<slug>.json`의 위치와 형식을 바꾸지 않습니다. 설치된 앱이 이 주소를 읽습니다.
  - "설치 파일을 먼저 올리고 버전 파일을 나중에 올린다"는 순서를 바꾸지 않습니다.
- **release 스크립트의 빌드 전 확인**: 빌드(15~20분)를 시작하기 전에 멈추는 경우입니다. 푸시하지 않은 커밋이 있을 때(먼저 `git push`), 원격에만 있는 커밋이 있을 때(`git pull`), Windows 버전 값 네 곳(`package.json`, `tauri.conf.json`, `Cargo.toml`, `src/update.ts`의 `APP_VERSION`)이 서로 다를 때, 이미 배포한 버전일 때(versionCode가 `versions/<slug>.json`보다 커야 함)입니다.
- **중간에 멈춘 배포 이어하기**: 같은 버전으로 다시 실행하면 됩니다. GitHub 릴리스가 이미 있으면 새로 만들지 않고, 태그가 가리키는 커밋과 첨부 파일의 해시를 지금 것과 비교합니다. 같으면 남은 단계(첨부 파일, 버전 파일 커밋·푸시)만 이어서 하고, 다르면 덮어쓰지 않고 멈춥니다. 다시 빌드하면 파일 내용이 달라져 멈추므로 `--skip-build`를 씁니다.
- APK는 **같은 파일명에 덮어써야** Drive 파일 ID와 QR이 유지됩니다. Drive의 APK를 지우거나 이름을 바꾸지 않습니다. 바뀌었다면 `npm run qr`로 QR을 다시 만듭니다.
- EAS 빌드 결과(APK)는 Expo 서버에서 일정 기간 뒤 만료됩니다. 오래 쓰는 링크는 Drive 쪽입니다.
- EAS는 커밋된 내용으로 빌드합니다. 배포 전에 커밋합니다.
- APK, AAB, keystore 파일은 git에 커밋하지 않습니다. 서명 키는 EAS가 관리합니다.

## handoff (작업 지시서)

`handoff/`는 검토·계획을 한 세션이 코드 작업 세션에게 넘기는 작업 지시서 폴더입니다. 파일 하나가 작업 하나입니다.

- **파일 이름**: `YYYYMMDD-HHMM_<번호>-<제목>.md`. 번호 순서가 처리 순서입니다.
- **상태**: 파일 위쪽의 `- **상태**:` 값입니다. `new`(아직 안 함) → `진행중` → `완료`.
- **구성**: 결정 사항, 이유, 고칠 범위, 하지 말 것, 완료 기준(체크리스트), 처리 기록.
- 사용자가 **"handoff의 new 파일을 읽고 처리해"**라고 하면 이렇게 합니다.
  1. `handoff/`에서 상태가 `new`인 파일을 번호 순서로 모두 읽습니다. `진행중`인 파일이 있으면 중단된 작업이므로 먼저 이어서 합니다.
  2. 지시서의 근거는 **쓰인 시점의 코드를 읽은 결과**입니다. 착수 전에 현재 코드에서 문제가 실제로 있는지 먼저 확인합니다. 지시서의 "제안이므로 착수 전에 사용자에게 확인받는다"는 사용자가 처리하라고 지시한 것으로 충족합니다. 다만 지시서와 현재 코드가 다르거나 범위가 달라지면 멈추고 묻습니다.
  3. 작업을 시작할 때 상태를 `진행중`으로 바꿉니다.
  4. **결정 사항**과 **고칠 범위**만 합니다. **하지 말 것**은 반드시 지킵니다. 배포(`release`)는 사용자가 지시할 때만 합니다.
  5. **완료 기준**을 하나씩 확인합니다. 확인한 방법을 처리 기록에 적고, 확인하지 못한 항목(예: 실제 휴대폰)은 체크하지 않고 남겨 둡니다.
  6. 작업마다 따로 커밋합니다. 처리 기록에 처리 일시, 한 일, 커밋 해시, 검증 결과, 남은 일을 적고 상태를 `완료`로 바꿉니다. 남은 일이 있으면 `완료`로 바꾸지 말고 이유를 적습니다.
  7. 동작이 바뀌는 수정은 사용자에게 따로 보고합니다.
- `handoff/` 파일은 작업 메모라서 사용자가 요청할 때만 커밋합니다.

## 새 앱 추가

1. `npm run new-app -- <slug> "<표시 이름>"` (예: `npm run new-app -- nova-memo "Nova Memo"`)
2. `npm install`, 그리고 `apps/<slug>`에서 `npx eas-cli@latest init`
3. 커밋 후 `npm run release -- <slug>`
4. Drive 동기화가 끝나면 Drive 웹에서 APK 링크를 복사해 `npm run qr -- <slug> <링크>`
5. 템플릿 자체를 고칠 때는 `templates/expo-app`을 수정합니다. 이미 만든 앱에는 반영되지 않습니다.
