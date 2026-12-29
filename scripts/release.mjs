#!/usr/bin/env node
// 사용법: npm run release -- <앱 slug> [--skip-build] [--profile preview]
//   예) npm run release -- nova-pdf-viewer
//       npm run release -- nova-pdf-viewer --skip-build   (빌드 없이 마지막 성공 빌드만 Drive·GitHub에 반영)
//
// 1) 푸시 여부 확인(빌드 전)  2) EAS 클라우드 빌드(APK)  3) APK 다운로드
// 4) Drive의 <slug>/ 폴더에 <slug>.apk 덮어쓰기와 version.json 갱신
// 5) GitHub 릴리스 생성, versions/<slug>.json 커밋·푸시
//
// 중간에 멈췄다면 --skip-build로 다시 실행하세요. 같은 빌드의 같은 APK로 남은 단계만 이어서 합니다.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { driveViewUrl, exec, fail, parseJsonOutput, readConfig, requireApp, ROOT, run, step } from './lib.mjs';
import { ReleaseError, releaseAndroid } from './release-core.mjs';

async function main() {
  const args = process.argv.slice(2);
  const slug = args.find((a) => !a.startsWith('--'));
  const skipBuild = args.includes('--skip-build');
  const profileIdx = args.indexOf('--profile');
  const profile = profileIdx >= 0 ? args[profileIdx + 1] : 'preview';

  const cwd = requireApp(slug);
  const config = readConfig();
  const driveDir = process.env.NOVA_DRIVE_DIR ?? config.driveDir;

  // EAS는 git에 커밋된 내용으로 빌드합니다. 커밋 안 된 변경이 있으면 알려줍니다.
  try {
    const status = await run('git', ['status', '--porcelain'], { cwd, captureStdout: true });
    if (status.trim()) {
      console.warn('\n⚠ 커밋되지 않은 변경이 있습니다. 빌드에 포함되지 않을 수 있으니 먼저 커밋하세요.');
    }
  } catch {
    // git이 없어도 배포는 계속합니다.
  }

  await releaseAndroid({
    slug,
    root: ROOT,
    driveDir,
    repo: config.githubRepo,
    exec,
    skipBuild,
    async getBuild({ skipBuild }) {
      if (skipBuild) {
        step('마지막으로 성공한 빌드를 찾는 중');
        const out = await run(
          'npx',
          ['eas-cli@latest', 'build:list', '-p', 'android', '--status', 'finished', '--build-profile', profile, '--limit', '1', '--json', '--non-interactive'],
          { cwd, captureStdout: true },
        );
        const build = parseJsonOutput(out)[0];
        if (!build) throw new ReleaseError('성공한 빌드가 없습니다. --skip-build 없이 실행하세요.');
        return build;
      }
      step(`EAS 빌드 시작 (profile: ${profile}). 보통 15~20분 걸립니다.`);
      const out = await run(
        'npx',
        ['eas-cli@latest', 'build', '-p', 'android', '--profile', profile, '--non-interactive', '--wait', '--json'],
        { cwd, captureStdout: true },
      );
      return [].concat(parseJsonOutput(out))[0];
    },
    async download(url, dest) {
      const res = await fetch(url);
      if (!res.ok || !res.body) throw new ReleaseError(`다운로드 실패: HTTP ${res.status}`);
      await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(dest));
    },
  });

  const fileId = config.apps?.[slug]?.driveFileId;
  console.log('\n✔ 배포 완료. Drive 동기화가 끝나면 휴대폰에서 받을 수 있습니다.');
  if (fileId) {
    console.log(`  QR 링크: ${driveViewUrl(fileId)}`);
  } else {
    console.log('  이 앱은 아직 QR이 없습니다. 동기화가 끝난 뒤 Drive 웹에서 파일 링크를 복사해 실행하세요:');
    console.log(`  npm run qr -- ${slug} <Drive 파일 링크>`);
  }
}

// 다른 파일(테스트)에서 불러올 때는 실행하지 않습니다.
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch((e) => {
    if (e instanceof ReleaseError) fail(e.message);
    throw e;
  });
}
