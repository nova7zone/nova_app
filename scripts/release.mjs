#!/usr/bin/env node
// 사용법: npm run release -- <앱 slug> [--skip-build] [--profile preview]
//   예) npm run release -- nova-pdf-viewer
//       npm run release -- nova-pdf-viewer --skip-build   (빌드 없이 마지막 성공 빌드만 Drive에 반영)
//
// 1) EAS 클라우드 빌드(APK)  2) APK 다운로드
// 3) Drive의 <slug>/ 폴더에 <slug>.apk 덮어쓰기  4) <slug>/version.json 갱신
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import {
  driveViewUrl,
  fail,
  parseJsonOutput,
  publishToGithub,
  readConfig,
  requireApp,
  run,
  step,
} from './lib.mjs';

const args = process.argv.slice(2);
const slug = args.find((a) => !a.startsWith('--'));
const skipBuild = args.includes('--skip-build');
const profileIdx = args.indexOf('--profile');
const profile = profileIdx >= 0 ? args[profileIdx + 1] : 'preview';

const cwd = requireApp(slug);
const config = readConfig();
const driveDir = process.env.NOVA_DRIVE_DIR ?? config.driveDir;

if (!fs.existsSync(driveDir)) {
  fail(`Drive 폴더가 없습니다: ${driveDir}\nGoogle Drive for desktop이 실행 중인지 확인하세요.`);
}

// EAS는 git에 커밋된 내용으로 빌드합니다. 커밋 안 된 변경이 있으면 알려줍니다.
try {
  const status = await run('git', ['status', '--porcelain'], { cwd, captureStdout: true });
  if (status.trim()) {
    console.warn('\n⚠ 커밋되지 않은 변경이 있습니다. 빌드에 포함되지 않을 수 있으니 먼저 커밋하세요.');
  }
} catch {
  // git이 없어도 배포는 계속합니다.
}

let build;
if (skipBuild) {
  step('마지막으로 성공한 빌드를 찾는 중');
  const out = await run(
    'npx',
    ['eas-cli@latest', 'build:list', '-p', 'android', '--status', 'finished', '--build-profile', profile, '--limit', '1', '--json', '--non-interactive'],
    { cwd, captureStdout: true },
  );
  build = parseJsonOutput(out)[0];
  if (!build) fail('성공한 빌드가 없습니다. --skip-build 없이 실행하세요.');
} else {
  step(`EAS 빌드 시작 (profile: ${profile}). 보통 15~20분 걸립니다.`);
  const out = await run(
    'npx',
    ['eas-cli@latest', 'build', '-p', 'android', '--profile', profile, '--non-interactive', '--wait', '--json'],
    { cwd, captureStdout: true },
  );
  build = [].concat(parseJsonOutput(out))[0];
}

const url = build?.artifacts?.buildUrl ?? build?.artifacts?.applicationArchiveUrl;
if (!url) fail(`빌드 결과에서 APK 주소를 찾지 못했습니다 (status: ${build?.status}).`);
console.log(`  버전 ${build.appVersion ?? '?'} (versionCode ${build.appBuildVersion ?? '?'})`);

step('APK 다운로드 중');
const tmp = path.join(os.tmpdir(), `${slug}-${Date.now()}.apk`);
const res = await fetch(url);
if (!res.ok || !res.body) fail(`다운로드 실패: HTTP ${res.status}`);
await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
const sizeMb = (fs.statSync(tmp).size / 1024 / 1024).toFixed(1);
console.log(`  ${sizeMb} MB`);

// 앱별 폴더(<Drive>/nova_app/<slug>/)에 저장합니다.
// 같은 파일명에 내용을 덮어써야 Drive 파일 ID(=QR 링크)가 유지됩니다. 삭제 후 새로 만들지 않습니다.
const appFolder = path.join(driveDir, slug);
fs.mkdirSync(appFolder, { recursive: true });

step('Drive 앱 폴더에 덮어쓰는 중');
const target = path.join(appFolder, `${slug}.apk`);
fs.copyFileSync(tmp, target);
fs.rmSync(tmp, { force: true });
console.log(`  ${target}`);

// 앱이 Drive에서 최신 버전을 확인할 때 읽는 파일입니다. 같은 이름으로 덮어씁니다.
const versionInfo = {
  slug,
  versionName: build.appVersion ?? null,
  versionCode: build.appBuildVersion ?? null,
  buildId: build.id ?? null,
  updatedAt: new Date().toISOString(),
};
fs.writeFileSync(path.join(appFolder, 'version.json'), JSON.stringify(versionInfo, null, 2) + '\n');
console.log(`  ${path.join(appFolder, 'version.json')} (버전 ${versionInfo.versionName}, code ${versionInfo.versionCode})`);

const legacy = path.join(driveDir, `${slug}.apk`);
if (fs.existsSync(legacy)) {
  console.warn(`\n⚠ 예전 위치의 파일이 남아 있습니다: ${legacy}\n  Drive 웹에서 앱 폴더로 옮긴 뒤 지우세요. (옮기면 파일 ID가 유지됩니다)`);
}

// 앱의 업데이트 확인은 GitHub의 versions/<slug>.json을 읽습니다. 릴리스에 APK를 올리고 그 파일을 갱신합니다.
publishToGithub({
  slug,
  tag: `${slug}-v${versionInfo.versionName}-build${versionInfo.versionCode}`,
  title: `Nova PDF (Android) ${versionInfo.versionName} (build ${versionInfo.versionCode})`,
  notes: `Android 앱 ${slug} ${versionInfo.versionName} (versionCode ${versionInfo.versionCode}).\n\n설치: APK를 받아 설치합니다. "출처를 알 수 없는 앱" 허용이 필요합니다.`,
  assetPath: target,
  assetName: `${slug}-${versionInfo.versionName}-build${versionInfo.versionCode}.apk`,
  versionInfo,
});

const fileId = config.apps?.[slug]?.driveFileId;
console.log('\n✔ 배포 완료. Drive 동기화가 끝나면 휴대폰에서 받을 수 있습니다.');
if (fileId) {
  console.log(`  QR 링크: ${driveViewUrl(fileId)}`);
} else {
  console.log('  이 앱은 아직 QR이 없습니다. 동기화가 끝난 뒤 Drive 웹에서 파일 링크를 복사해 실행하세요:');
  console.log(`  npm run qr -- ${slug} <Drive 파일 링크>`);
}
