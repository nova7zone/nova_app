# __NAME__

개인용 Android 앱입니다.

## 개발
```
npx eas-cli@latest build -p android --profile development   # 개발용 APK (네이티브 의존성이 바뀔 때만 다시)
npx expo start
```

## 배포 (저장소 루트에서)
```
npm run release -- __SLUG__
```
