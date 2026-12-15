# nova_app

개인용 Android 앱 모음입니다. 앱별 설명은 `apps/<앱>/README.md`를 참고하세요.

| 앱 | 폴더 | 설명 |
|---|---|---|
| Nova PDF | `apps/nova-pdf-viewer` | PDF 뷰어 |

## 자주 쓰는 명령
```
npm run release:pdf                              # PDF 뷰어 빌드 후 Drive 배포
npm run new-app -- nova-memo "Nova Memo"         # 새 앱 만들기
npm run qr -- nova-memo <Drive 파일 링크>         # 새 앱 QR 만들기
```
QR 이미지는 `docs/qr/`와 Google Drive `nova_app` 폴더에 있습니다.
