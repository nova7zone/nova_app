#!/usr/bin/env node
// 사용법: npm run release:desktop [-- --skip-build]
//   Windows 설치 파일(NSIS .exe)을 로컬에서 빌드하고 Drive와 GitHub 릴리스에 올립니다.
//
// 1) 빌드 전 확인: Drive 폴더, 버전 값 네 곳이 같은지, 푸시 여부, 버전이 올랐는지
// 2) npx tauri build  3) Drive의 nova-pdf-desktop/ 폴더에 설치 파일 덮어쓰기와 version.json 갱신
// 4) GitHub 릴리스 생성, versions/nova-pdf-desktop.json 커밋·푸시
//
// 중간에 멈췄다면 --skip-build로 다시 실행하세요. 이미 빌드된 같은 설치 파일로 남은 단계만 이어서 합니다.
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { exec, fail, readConfig, ROOT, run } from './lib.mjs';
import { ReleaseError, releaseDesktop } from './release-core.mjs';

async function main() {
  const config = readConfig();
  await releaseDesktop({
    root: ROOT,
    driveDir: process.env.NOVA_DRIVE_DIR ?? config.driveDir,
    repo: config.githubRepo,
    exec,
    skipBuild: process.argv.includes('--skip-build'),
    build: (appPath) => run('npx', ['tauri', 'build'], { cwd: appPath }),
  });
}

// 다른 파일(테스트)에서 불러올 때는 실행하지 않습니다.
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch((e) => {
    if (e instanceof ReleaseError) fail(e.message);
    throw e;
  });
}
