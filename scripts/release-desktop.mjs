#!/usr/bin/env node
// 사용법: npm run release:desktop
//   Windows 설치 파일(NSIS .exe)을 로컬에서 빌드하고 Drive의 nova-pdf-desktop/ 폴더에 올립니다.
//
// 1) npx tauri build  2) 설치 파일을 nova-pdf-desktop-setup.exe 이름으로 복사(덮어쓰기)
// 3) version.json 갱신. 앱의 업데이트 확인이 이 파일을 읽습니다.
import fs from 'node:fs';
import path from 'node:path';

import { appDir, fail, publishToGithub, readConfig, ROOT, run, step } from './lib.mjs';

const SLUG = 'nova-pdf-desktop';
const cwd = appDir(SLUG);
const config = readConfig();
const driveDir = process.env.NOVA_DRIVE_DIR ?? config.driveDir;

if (!fs.existsSync(driveDir)) {
  fail(`Drive 폴더가 없습니다: ${driveDir}\nGoogle Drive for desktop이 실행 중인지 확인하세요.`);
}

// 버전은 tauri.conf.json(표시용)과 src/update.ts(비교용 versionCode)에서 읽습니다.
const tauriConf = JSON.parse(fs.readFileSync(path.join(cwd, 'src-tauri', 'tauri.conf.json'), 'utf8'));
const versionName = tauriConf.version;
const updateSrc = fs.readFileSync(path.join(cwd, 'src', 'update.ts'), 'utf8');
const codeMatch = updateSrc.match(/APP_VERSION_CODE\s*=\s*(\d+)/);
if (!codeMatch) fail('src/update.ts에서 APP_VERSION_CODE를 찾지 못했습니다.');
const versionCode = Number(codeMatch[1]);

// Drive에 이미 있는 버전보다 낮거나 같으면 업데이트 확인이 "최신"으로 나오므로 막습니다.
const versionFile = path.join(driveDir, SLUG, 'version.json');
if (fs.existsSync(versionFile)) {
  const current = JSON.parse(fs.readFileSync(versionFile, 'utf8'));
  if (Number(current.versionCode) >= versionCode) {
    fail(
      `versionCode가 올라가지 않았습니다. Drive에는 ${current.versionCode}, 현재 ${versionCode}입니다.\n` +
        'src/update.ts의 APP_VERSION_CODE를 올리고 다시 실행하세요.',
    );
  }
}

step('Windows 설치 파일 빌드 중 (Rust 컴파일이 필요합니다. 처음에는 몇 분 걸립니다)');
await run('npx', ['tauri', 'build'], { cwd });

const nsisDir = path.join(cwd, 'src-tauri', 'target', 'release', 'bundle', 'nsis');
// 폴더에는 이전 버전 설치 파일이 남아 있으므로, 이번 버전 이름이 들어간 파일만 고릅니다.
const installer = fs.existsSync(nsisDir)
  ? fs.readdirSync(nsisDir).find((f) => f.includes(`_${versionName}_`) && f.toLowerCase().endsWith('-setup.exe'))
  : undefined;
if (!installer) fail(`버전 ${versionName}의 설치 파일을 찾지 못했습니다: ${nsisDir}`);

step('Drive 앱 폴더에 덮어쓰는 중');
const appFolder = path.join(driveDir, SLUG);
fs.mkdirSync(appFolder, { recursive: true });
const target = path.join(appFolder, `${SLUG}-setup.exe`);
fs.copyFileSync(path.join(nsisDir, installer), target);
console.log(`  ${target}`);

const info = {
  slug: SLUG,
  versionName,
  versionCode,
  updatedAt: new Date().toISOString(),
};
fs.writeFileSync(versionFile, JSON.stringify(info, null, 2) + '\n');
console.log(`  ${versionFile} (버전 ${versionName}, code ${versionCode})`);

// 앱의 업데이트 확인은 GitHub의 versions/<slug>.json을 읽습니다. 릴리스에 설치 파일을 올리고 그 파일을 갱신합니다.
publishToGithub({
  slug: SLUG,
  tag: `${SLUG}-v${versionName}`,
  title: `Nova PDF (Windows) ${versionName}`,
  notes: `Windows 앱 ${SLUG} ${versionName} (versionCode ${versionCode}).\n\n설치: 설치 파일을 실행합니다. 서명이 없어 SmartScreen 경고가 뜰 수 있습니다("추가 정보" → "실행").`,
  assetPath: target,
  assetName: `${SLUG}-${versionName}-setup.exe`,
  versionInfo: info,
});

console.log(`\n✔ 배포 완료. Drive 동기화가 끝나면 설치 파일을 받을 수 있습니다.`);
console.log(`  설치 파일 위치(로컬): ${path.join(ROOT, 'apps', SLUG)}`);
