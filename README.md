# nova_app

**광고 없이 PDF를 간단하게 보기 위해 만든 개인용 앱 모음입니다.**

PDF를 열어 보는 일에 광고나 불필요한 기능이 끼어드는 것이 싫어서 직접 만들었습니다. 파일을 열고, 읽고, 검색하고, 필요하면 몇 쪽만 지우거나 붙이는 것까지만 합니다. 로그인이나 계정, 광고, 클라우드 업로드가 없고, 파일은 내 기기 안에서만 다룹니다.

## 앱

| 앱 | 플랫폼 | 폴더 | 기술 |
|---|---|---|---|
| Nova PDF | Android | `apps/nova-pdf-viewer` | Expo / React Native |
| Nova PDF | Windows | `apps/nova-pdf-desktop` | Tauri 2 / Vite |

## 기능

- PDF 보기, 내용 검색과 검색어 하이라이트, 쪽 이동
- 암호가 걸린 PDF 열기 (암호가 걸린 PDF는 편집할 수 없습니다)
- 확대·축소, 인쇄 (Windows)
- 쪽 지우기·다른 PDF의 쪽 추가 후 **새 파일로 저장** (원본은 그대로. Windows는 원본 경로에는 저장하지 않습니다)
- 최근 파일 목록, 파일별 마지막 쪽 기억
- 탭으로 여러 PDF 열기 (Windows), 다른 앱·탐색기에서 "PDF로 열기"
- 앱 안에서 업데이트 확인

앱별 자세한 설명은 `apps/<앱>/README.md`를 참고하세요.

## 설치

스토어 없이 설치 파일을 직접 받아 설치합니다.

- **최신 설치 파일:** [Releases](https://github.com/nova7zone/nova_app/releases)
  - Android: `nova-pdf-viewer-*.apk` ("출처를 알 수 없는 앱" 허용 필요)
  - Windows: `nova-pdf-desktop-*-setup.exe` (서명이 없어 SmartScreen 경고가 뜰 수 있습니다. "추가 정보" → "실행")
- 설치한 뒤에는 앱 메뉴의 **업데이트 확인**으로 새 버전을 받을 수 있습니다.

## 개발

저장소는 npm workspaces 모노레포입니다. 루트에서 한 번만 설치합니다.

```
npm install
```

자주 쓰는 명령은 모두 저장소 루트에서 실행합니다.

```
npm run release:pdf        # Android: EAS 빌드 → Drive 업로드 → GitHub 릴리스
npm run release:desktop    # Windows: 설치 파일 빌드 → Drive 업로드 → GitHub 릴리스
npm run new-app -- nova-memo "Nova Memo"   # 새 앱 만들기
```

- 수정한 뒤에는 `npm run check`로 타입 검사, lint, 자동 테스트, Rust 테스트를 한 번에 확인합니다. (`-- --fast`는 Rust 테스트 제외)
- Windows 앱을 빌드하려면 Rust와 Visual Studio C++ 빌드 도구가 필요합니다.
- 배포 구조, 규칙, 버전 관리는 [CLAUDE.md](CLAUDE.md)에 정리되어 있습니다.
- 업데이트 확인은 `versions/<앱>.json`을 읽습니다. 릴리스 스크립트가 갱신합니다.
