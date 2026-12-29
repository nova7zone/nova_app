// 배포 스크립트의 핵심 로직. 외부 명령(git, gh, 빌드)은 deps로 받아서 테스트에서 가짜로 바꿔 끼울 수 있습니다.
// 이 파일은 process.exit를 부르지 않습니다. 문제가 있으면 ReleaseError를 던지고, 진입점 스크립트가 화면에 알립니다.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** 사용자가 고쳐야 하는 문제(미푸시 커밋, 버전 불일치 등). 메시지를 그대로 화면에 보여줍니다. */
export class ReleaseError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ReleaseError';
  }
}

const step = (log, message) => log(`\n▶ ${message}`);

export function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

// ---------- 빌드를 시작하기 전에 확인하는 것들 ----------

/**
 * 이 컴퓨터의 커밋이 모두 원격에 있는지 확인합니다. 빌드를 시작하기 전에 불러서, 20분짜리 빌드가
 * 끝난 뒤에야 막히는 일이 없게 합니다. 릴리스 태그는 원격(origin/main)의 커밋을 가리키기 때문입니다.
 *
 * 예외: 이전 배포가 버전 파일 푸시에서 멈췄다면 "chore(release): <slug> ..." 커밋만 푸시되지 않은 채
 * 남아 있습니다. 이 경우는 이어서 푸시하면 되므로 통과시킵니다.
 */
export function assertPushed(slug, { exec, log = console.log }) {
  exec('git', ['fetch', 'origin', 'main']);
  const subjects = (range) =>
    exec('git', ['log', range, '--format=%s'], { capture: true })
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

  const behind = subjects('HEAD..origin/main');
  if (behind.length > 0) {
    throw new ReleaseError(
      `원격(origin/main)에 이 컴퓨터에 없는 커밋이 ${behind.length}개 있습니다. git pull 후 다시 실행하세요.\n` +
        '(릴리스 태그가 원격의 최신 커밋을 가리키므로, 내용이 다르면 다른 코드가 배포될 수 있습니다)',
    );
  }

  const ahead = subjects('origin/main..HEAD');
  if (ahead.length === 0) return { pendingManifestPush: false };

  if (ahead.every((s) => s.startsWith(`chore(release): ${slug} `))) {
    log('\n이전 배포의 버전 파일 커밋이 아직 푸시되지 않았습니다. 이번 실행에서 이어서 푸시합니다.');
    return { pendingManifestPush: true };
  }
  throw new ReleaseError(
    `푸시하지 않은 커밋이 ${ahead.length}개 있습니다. git push 후 다시 실행하세요.\n` +
      '(빌드를 시작하기 전에 확인합니다. 릴리스 태그가 원격 커밋을 가리켜야 합니다)',
  );
}

/**
 * Windows 앱의 버전은 네 곳에 따로 적혀 있습니다. 값이 서로 다르면 어느 것이 맞는지 알 수 없으므로
 * 빌드 전에 멈춥니다. 같으면 { versionName, versionCode }를 돌려줍니다.
 */
export function readDesktopVersions(appPath) {
  const read = (rel) => fs.readFileSync(path.join(appPath, rel), 'utf8');
  const update = read('src/update.ts');
  const found = {
    'package.json': JSON.parse(read('package.json')).version,
    'src-tauri/tauri.conf.json': JSON.parse(read('src-tauri/tauri.conf.json')).version,
    'src-tauri/Cargo.toml': read('src-tauri/Cargo.toml').match(/^version\s*=\s*"([^"]+)"/m)?.[1],
    'src/update.ts (APP_VERSION)': update.match(/APP_VERSION\s*=\s*'([^']+)'/)?.[1],
  };

  const missing = Object.entries(found).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length > 0) throw new ReleaseError(`버전 값을 읽지 못했습니다: ${missing.join(', ')}`);

  if (new Set(Object.values(found)).size > 1) {
    const lines = Object.entries(found).map(([k, v]) => `  ${k}: ${v}`).join('\n');
    throw new ReleaseError(`Windows 앱의 버전 값이 서로 다릅니다. 같은 값으로 맞춘 뒤 다시 실행하세요.\n${lines}`);
  }

  const code = update.match(/APP_VERSION_CODE\s*=\s*(\d+)/)?.[1];
  if (!code) throw new ReleaseError('src/update.ts에서 APP_VERSION_CODE를 찾지 못했습니다.');
  return { versionName: found['package.json'], versionCode: Number(code) };
}

/** 앱이 읽는 버전 파일(versions/<slug>.json)을 읽습니다. 없으면 null. */
export function readManifest(root, slug) {
  const file = path.join(root, 'versions', `${slug}.json`);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
}

/**
 * 이번 versionCode가 앱이 읽는 버전 파일보다 커야 합니다. 같거나 작으면 앱의 업데이트 확인이 "최신"으로 나옵니다.
 * Drive의 version.json이 아니라 이 파일을 기준으로 삼는 이유: Drive 복사 뒤에 GitHub 단계에서 실패해도
 * (이 파일은 아직 옛 값이므로) 같은 버전으로 다시 실행할 수 있습니다.
 */
export function assertVersionAdvances(root, slug, versionCode, { allowSame = false } = {}) {
  const m = readManifest(root, slug);
  // allowSame: 이전 배포의 버전 파일 커밋이 푸시만 안 된 상태입니다. 그 커밋이 같은 값을 이미 써 두었으므로
  // 같은 versionCode로 이어서 푸시하는 것을 허용합니다. 더 큰 값이 적혀 있는 것은 여전히 잘못입니다.
  const blocked = m && (allowSame ? Number(m.versionCode) > Number(versionCode) : Number(m.versionCode) >= Number(versionCode));
  if (blocked) {
    throw new ReleaseError(
      `versionCode가 올라가지 않았습니다. 앱이 읽는 versions/${slug}.json에는 ${m.versionCode}, 지금은 ${versionCode}입니다.\n` +
        '이미 배포한 버전이거나, 버전을 올리지 않았습니다. 버전을 올린 뒤 다시 실행하세요.',
    );
  }
}

// ---------- GitHub 릴리스 ----------

/** 릴리스의 첨부 파일 이름 목록. 릴리스가 없으면 null. */
function listReleaseAssets(exec, repo, tag) {
  try {
    const out = exec(
      'gh',
      ['release', 'view', tag, '--repo', repo, '--json', 'assets', '--jq', '[.assets[].name]'],
      { capture: true, quiet: true },
    );
    return JSON.parse(out || '[]');
  } catch {
    return null;
  }
}

/** 태그가 가리키는 커밋을 확인합니다. 그 뒤로 코드가 바뀌었다면 같은 릴리스를 이어서 쓸 수 없습니다. */
function assertTagMatchesWork(exec, repo, tag) {
  let sha;
  try {
    const [type, id] = exec(
      'gh',
      ['api', `repos/${repo}/git/ref/tags/${tag}`, '--jq', '.object.type + " " + .object.sha'],
      { capture: true, quiet: true },
    ).split(' ');
    // 주석 태그라면 한 번 더 따라가 실제 커밋을 얻습니다.
    sha =
      type === 'tag'
        ? exec('gh', ['api', `repos/${repo}/git/tags/${id}`, '--jq', '.object.sha'], { capture: true, quiet: true })
        : id;
  } catch {
    throw new ReleaseError(`릴리스 태그(${tag})가 가리키는 커밋을 확인하지 못했습니다. gh 로그인과 네트워크를 확인하세요.`);
  }

  try {
    exec('git', ['cat-file', '-e', `${sha}^{commit}`], { quiet: true });
    exec('git', ['merge-base', '--is-ancestor', sha, 'HEAD'], { quiet: true });
  } catch {
    throw new ReleaseError(
      `이미 있는 릴리스(${tag})의 태그 커밋(${String(sha).slice(0, 7)})이 지금 작업 내용의 이전 커밋이 아닙니다.\n` +
        '같은 태그를 덮어쓰지 않고 멈춥니다. 다른 버전으로 올리거나 릴리스를 직접 정리하세요.',
    );
  }

  const changed = exec('git', ['diff', '--name-only', sha, 'HEAD'], { capture: true })
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  const code = changed.filter((f) => !f.startsWith('versions/'));
  if (code.length > 0) {
    throw new ReleaseError(
      `이미 있는 릴리스(${tag})를 만든 뒤에 코드가 바뀌었습니다: ${code.slice(0, 5).join(', ')}${code.length > 5 ? ' …' : ''}\n` +
        '같은 태그를 덮어쓰지 않고 멈춥니다. 버전을 올려서 새 릴리스로 배포하세요.',
    );
  }
}

/**
 * GitHub 릴리스를 만들고 앱이 읽는 버전 정보 파일(versions/<slug>.json)을 커밋·푸시합니다.
 *
 * 순서가 중요합니다. 설치 파일을 먼저 올린 뒤에 버전 파일을 올려야, 앱이 새 버전을 보고
 * 다운로드 주소를 열었는데 파일이 아직 없는 경우가 생기지 않습니다. 이 순서는 바꾸지 않습니다.
 *
 * 중간에 멈췄다면 같은 버전으로 다시 실행해서 남은 단계만 이어서 합니다.
 * - 릴리스가 이미 있으면 새로 만들지 않고, 태그 커밋과 첨부 파일의 해시가 지금 것과 같은지 확인합니다.
 *   다르면 덮어쓰지 않고 멈춥니다.
 * - 릴리스는 있는데 첨부 파일만 없으면 파일만 올립니다.
 * - 버전 파일이 이미 같은 내용이면 다시 쓰지 않고, 푸시만 남았으면 푸시만 합니다.
 */
export function publishToGithub(opts, deps) {
  const { slug, tag, title, notes, assetPath, assetName, versionInfo } = opts;
  const { exec, root, repo, log = console.log, tmpDir = os.tmpdir() } = deps;
  if (!repo) throw new ReleaseError('release.config.json에 githubRepo("소유자/저장소")가 없습니다.');

  step(log, 'GitHub 릴리스 올리는 중');
  assertPushed(slug, { exec, log });

  // 업로드 이름에 버전이 들어가도록 임시 폴더에 복사본을 만듭니다.
  const stage = fs.mkdtempSync(path.join(tmpDir, 'nova-release-'));
  try {
    const staged = path.join(stage, assetName);
    fs.copyFileSync(assetPath, staged);

    const assets = listReleaseAssets(exec, repo, tag);
    if (assets === null) {
      exec('gh', ['release', 'create', tag, staged, '--repo', repo, '--target', 'main', '--title', title, '--notes', notes]);
    } else {
      log(`\n릴리스 ${tag}가 이미 있습니다. 내용을 확인하고 남은 단계만 이어서 합니다.`);
      assertTagMatchesWork(exec, repo, tag);
      if (assets.includes(assetName)) {
        const dl = fs.mkdtempSync(path.join(tmpDir, 'nova-release-dl-'));
        try {
          exec('gh', ['release', 'download', tag, '--repo', repo, '--pattern', assetName, '--dir', dl, '--clobber']);
          if (sha256File(path.join(dl, assetName)) !== sha256File(assetPath)) {
            throw new ReleaseError(
              `이미 올라간 ${assetName}의 내용이 지금 파일과 다릅니다. 덮어쓰지 않고 멈춥니다.\n` +
                '다시 빌드한 파일이라면 버전을 올려서 새 릴리스로 배포하세요.',
            );
          }
        } finally {
          fs.rmSync(dl, { recursive: true, force: true });
        }
        log(`  첨부 파일(${assetName})이 같은 내용임을 확인했습니다.`);
      } else {
        log(`  릴리스에 ${assetName}가 없어서 파일만 올립니다.`);
        exec('gh', ['release', 'upload', tag, staged, '--repo', repo]);
      }
    }
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }

  const downloadUrl = `https://github.com/${repo}/releases/download/${tag}/${assetName}`;
  const manifestRel = `versions/${slug}.json`;
  const existing = readManifest(root, slug);
  const alreadyWritten =
    existing &&
    existing.tag === tag &&
    existing.downloadUrl === downloadUrl &&
    Number(existing.versionCode) === Number(versionInfo.versionCode);

  step(log, '버전 정보 파일 커밋·푸시 중');
  if (!alreadyWritten) {
    const manifestPath = path.join(root, manifestRel);
    fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
    fs.writeFileSync(manifestPath, JSON.stringify({ ...versionInfo, tag, downloadUrl }, null, 2) + '\n');
  }

  if (exec('git', ['status', '--porcelain', '--', manifestRel], { capture: true }).trim()) {
    exec('git', ['add', manifestRel]);
    // 경로를 지정해 커밋하므로 다른 변경 사항은 포함되지 않습니다.
    exec('git', ['commit', '-m', `chore(release): ${slug} ${versionInfo.versionName} (${versionInfo.versionCode})`, '--', manifestRel]);
  }
  if (exec('git', ['log', 'origin/main..HEAD', '--format=%s'], { capture: true }).trim()) {
    exec('git', ['push', 'origin', 'main']);
  } else {
    log('  이미 푸시되어 있습니다.');
  }
  log(`  ${manifestRel} → ${downloadUrl}`);
  return { downloadUrl };
}

// ---------- Windows 앱 배포 ----------

const DESKTOP_SLUG = 'nova-pdf-desktop';

/**
 * Windows 설치 파일을 빌드해서 Drive와 GitHub 릴리스에 올립니다.
 * 빌드 전에 확인할 것(Drive 폴더, 버전 값 일치, 푸시, 버전 상승)을 모두 먼저 확인합니다.
 *
 * deps: { root, driveDir, repo, exec, build(appPath), skipBuild, log }
 * skipBuild: 이미 빌드된 설치 파일로 이어서 합니다. 중간에 멈춘 배포를 같은 파일로 이어갈 때 씁니다.
 */
export async function releaseDesktop(deps) {
  const { root, driveDir, repo, exec, build, skipBuild = false, log = console.log, now = () => new Date() } = deps;
  const appPath = path.join(root, 'apps', DESKTOP_SLUG);

  if (!fs.existsSync(driveDir)) {
    throw new ReleaseError(`Drive 폴더가 없습니다: ${driveDir}\nGoogle Drive for desktop이 실행 중인지 확인하세요.`);
  }

  // ---- 빌드 전 확인 ----
  const { versionName, versionCode } = readDesktopVersions(appPath);
  const { pendingManifestPush } = assertPushed(DESKTOP_SLUG, { exec, log });
  assertVersionAdvances(root, DESKTOP_SLUG, versionCode, { allowSame: pendingManifestPush });
  const productName = JSON.parse(fs.readFileSync(path.join(appPath, 'src-tauri', 'tauri.conf.json'), 'utf8')).productName ?? 'Nova PDF';

  // ---- 빌드 ----
  if (!skipBuild) {
    step(log, 'Windows 설치 파일 빌드 중 (Rust 컴파일이 필요합니다. 처음에는 몇 분 걸립니다)');
    await build(appPath);
  }

  const nsisDir = path.join(appPath, 'src-tauri', 'target', 'release', 'bundle', 'nsis');
  // 폴더에는 이전 버전 설치 파일이 남아 있으므로, 이번 버전 이름이 들어간 파일만 고릅니다.
  const installer = fs.existsSync(nsisDir)
    ? fs.readdirSync(nsisDir).find((f) => f.includes(`_${versionName}_`) && f.toLowerCase().endsWith('-setup.exe'))
    : undefined;
  if (!installer) throw new ReleaseError(`버전 ${versionName}의 설치 파일을 찾지 못했습니다: ${nsisDir}`);

  // ---- Drive ----
  step(log, 'Drive 앱 폴더에 덮어쓰는 중');
  const appFolder = path.join(driveDir, DESKTOP_SLUG);
  fs.mkdirSync(appFolder, { recursive: true });
  const target = path.join(appFolder, `${DESKTOP_SLUG}-setup.exe`);
  fs.copyFileSync(path.join(nsisDir, installer), target);
  log(`  ${target}`);

  const info = { slug: DESKTOP_SLUG, versionName, versionCode, updatedAt: now().toISOString() };
  fs.writeFileSync(path.join(appFolder, 'version.json'), JSON.stringify(info, null, 2) + '\n');
  log(`  ${path.join(appFolder, 'version.json')} (버전 ${versionName}, code ${versionCode})`);

  // ---- GitHub ----
  publishToGithub(
    {
      slug: DESKTOP_SLUG,
      tag: `${DESKTOP_SLUG}-v${versionName}`,
      title: `${productName} (Windows) ${versionName}`,
      notes: `Windows 앱 ${DESKTOP_SLUG} ${versionName} (versionCode ${versionCode}).\n\n설치: 설치 파일을 실행합니다. 서명이 없어 SmartScreen 경고가 뜰 수 있습니다("추가 정보" → "실행").`,
      assetPath: target,
      assetName: `${DESKTOP_SLUG}-${versionName}-setup.exe`,
      versionInfo: info,
    },
    { exec, root, repo, log },
  );

  log('\n✔ 배포 완료. Drive 동기화가 끝나면 설치 파일을 받을 수 있습니다.');
}

// ---------- Android 앱 배포 ----------

/**
 * Android APK를 EAS로 빌드해서 Drive와 GitHub 릴리스에 올립니다.
 * 빌드(15~20분)를 시작하기 전에 푸시 여부와 Drive 폴더를 먼저 확인합니다.
 *
 * deps: { slug, root, driveDir, repo, exec, getBuild({ skipBuild }), download(url, dest), skipBuild, log }
 * skipBuild: 새로 빌드하지 않고 마지막 성공 빌드를 씁니다. 같은 versionCode의 같은 APK이므로,
 *   중간에 멈춘 배포를 이어서 할 때도 이 옵션을 씁니다.
 */
export async function releaseAndroid(deps) {
  const { slug, root, driveDir, repo, exec, getBuild, download, skipBuild = false, log = console.log, now = () => new Date() } = deps;
  const appPath = path.join(root, 'apps', slug);

  if (!fs.existsSync(driveDir)) {
    throw new ReleaseError(`Drive 폴더가 없습니다: ${driveDir}\nGoogle Drive for desktop이 실행 중인지 확인하세요.`);
  }

  // ---- 빌드 전 확인 ----
  assertPushed(slug, { exec, log });
  const appName = JSON.parse(fs.readFileSync(path.join(appPath, 'app.json'), 'utf8')).expo?.name ?? slug;

  // ---- 빌드 ----
  const build = await getBuild({ skipBuild });
  const url = build?.artifacts?.buildUrl ?? build?.artifacts?.applicationArchiveUrl;
  if (!url) throw new ReleaseError(`빌드 결과에서 APK 주소를 찾지 못했습니다 (status: ${build?.status}).`);
  log(`  버전 ${build.appVersion ?? '?'} (versionCode ${build.appBuildVersion ?? '?'})`);

  step(log, 'APK 다운로드 중');
  const tmp = path.join(os.tmpdir(), `${slug}-${Date.now()}.apk`);
  await download(url, tmp);
  log(`  ${(fs.statSync(tmp).size / 1024 / 1024).toFixed(1)} MB`);

  // ---- Drive ----
  // 같은 파일명에 내용을 덮어써야 Drive 파일 ID(=QR 링크)가 유지됩니다. 삭제 후 새로 만들지 않습니다.
  const appFolder = path.join(driveDir, slug);
  fs.mkdirSync(appFolder, { recursive: true });

  step(log, 'Drive 앱 폴더에 덮어쓰는 중');
  const target = path.join(appFolder, `${slug}.apk`);
  fs.copyFileSync(tmp, target);
  fs.rmSync(tmp, { force: true });
  log(`  ${target}`);

  const versionInfo = {
    slug,
    versionName: build.appVersion ?? null,
    versionCode: build.appBuildVersion ?? null,
    buildId: build.id ?? null,
    updatedAt: now().toISOString(),
  };
  fs.writeFileSync(path.join(appFolder, 'version.json'), JSON.stringify(versionInfo, null, 2) + '\n');
  log(`  ${path.join(appFolder, 'version.json')} (버전 ${versionInfo.versionName}, code ${versionInfo.versionCode})`);

  const legacy = path.join(driveDir, `${slug}.apk`);
  if (fs.existsSync(legacy)) {
    log(`\n⚠ 예전 위치의 파일이 남아 있습니다: ${legacy}\n  Drive 웹에서 앱 폴더로 옮긴 뒤 지우세요. (옮기면 파일 ID가 유지됩니다)`);
  }

  // ---- GitHub ----
  publishToGithub(
    {
      slug,
      tag: `${slug}-v${versionInfo.versionName}-build${versionInfo.versionCode}`,
      title: `${appName} (Android) ${versionInfo.versionName} (build ${versionInfo.versionCode})`,
      notes: `Android 앱 ${slug} ${versionInfo.versionName} (versionCode ${versionInfo.versionCode}).\n\n설치: APK를 받아 설치합니다. "출처를 알 수 없는 앱" 허용이 필요합니다.`,
      assetPath: target,
      assetName: `${slug}-${versionInfo.versionName}-build${versionInfo.versionCode}.apk`,
      versionInfo,
    },
    { exec, root, repo, log },
  );
}
