// 배포 스크립트의 중단·재실행 시나리오를 확인합니다. gh, git, 빌드는 모두 가짜입니다. 실제 배포는 하지 않습니다.
// 실행: node --test "tests/**/*.test.ts"
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { releaseAndroid, releaseDesktop, ReleaseError } from '../scripts/release-core.mjs';

const DESKTOP = 'nova-pdf-desktop';
const ANDROID = 'nova-pdf-viewer';
const REPO = 'owner/repo';
const silent = () => {};

// ---------- 임시 작업 폴더 ----------

type WorkspaceOptions = {
  version?: string; // 모든 곳에 같은 값으로 적을 버전
  code?: number;
  cargoVersion?: string; // 하나만 다르게 만들 때
  oldManifestCode?: number | null; // versions/<slug>.json의 현재 값. null이면 파일 없음
  androidAppName?: string;
};

function makeWorkspace(o: WorkspaceOptions = {}) {
  const version = o.version ?? '0.1.5';
  const code = o.code ?? 7;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-test-ws-'));
  const driveDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-test-drive-'));
  const write = (rel: string, content: string) => {
    const f = path.join(root, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, content);
  };

  const d = `apps/${DESKTOP}`;
  write(`${d}/package.json`, JSON.stringify({ name: DESKTOP, version }));
  write(`${d}/src-tauri/tauri.conf.json`, JSON.stringify({ productName: 'Nova PDF', version }));
  write(`${d}/src-tauri/Cargo.toml`, `[package]\nname = "x"\nversion = "${o.cargoVersion ?? version}"\n\n[dependencies]\ntauri = { version = "2" }\n`);
  write(`${d}/src/update.ts`, `export const APP_VERSION = '${version}';\nexport const APP_VERSION_CODE = ${code};\n`);
  write(`apps/${ANDROID}/app.json`, JSON.stringify({ expo: { name: o.androidAppName ?? 'Nova PDF' } }));

  const oldCode = o.oldManifestCode === undefined ? code - 1 : o.oldManifestCode;
  if (oldCode !== null) {
    write(`versions/${DESKTOP}.json`, JSON.stringify({ slug: DESKTOP, versionName: '0.1.4', versionCode: oldCode, tag: 'old', downloadUrl: 'old' }, null, 2) + '\n');
    write(`versions/${ANDROID}.json`, JSON.stringify({ slug: ANDROID, versionName: '1.0.0', versionCode: String(oldCode), tag: 'old', downloadUrl: 'old' }, null, 2) + '\n');
  }

  const nsisDir = path.join(root, d, 'src-tauri', 'target', 'release', 'bundle', 'nsis');
  const installerBytes = (v = version) => Buffer.from(`installer-bytes-${v}`);
  return {
    root,
    driveDir,
    version,
    code,
    nsisDir,
    installerBytes,
    /** 빌드 결과(설치 파일)를 미리 만들어 둡니다. --skip-build 시나리오에서 씁니다. */
    putInstaller(bytes = installerBytes()) {
      fs.mkdirSync(nsisDir, { recursive: true });
      fs.writeFileSync(path.join(nsisDir, `Nova PDF_${version}_x64-setup.exe`), bytes);
    },
    manifest: (slug: string) => {
      const f = path.join(root, 'versions', `${slug}.json`);
      return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
    },
    cleanup() {
      fs.rmSync(root, { recursive: true, force: true });
      fs.rmSync(driveDir, { recursive: true, force: true });
    },
  };
}

// ---------- 가짜 git / gh ----------

type FakeOptions = {
  ahead?: string[]; // 푸시하지 않은 커밋 제목
  behind?: string[]; // 원격에만 있는 커밋 제목
  release?: { assets: Record<string, Buffer> } | null; // 이미 있는 릴리스
  tagIsAncestor?: boolean;
  changedSinceTag?: string[];
  pushFails?: boolean;
  createFails?: boolean;
};

function makeFakeCli(root: string, o: FakeOptions = {}) {
  const state = {
    ahead: [...(o.ahead ?? [])],
    behind: [...(o.behind ?? [])],
    release: o.release ? { assets: { ...o.release.assets } } : null,
    tagIsAncestor: o.tagIsAncestor ?? true,
    changedSinceTag: o.changedSinceTag ?? ['versions/x.json'],
    pushFails: o.pushFails ?? false,
    createFails: o.createFails ?? false,
    committed: {} as Record<string, string | null>, // 커밋된 버전 파일 내용(없으면 처음 상태)
    calls: [] as string[][],
  };

  const manifestFile = (rel: string) => path.join(root, rel);
  const readManifestText = (rel: string) => (fs.existsSync(manifestFile(rel)) ? fs.readFileSync(manifestFile(rel), 'utf8') : null);

  // 시작할 때 있던 버전 파일들은 "이미 커밋된 상태"입니다. 이후 스크립트가 바꾸면 변경으로 보입니다.
  const versionsDir = path.join(root, 'versions');
  if (fs.existsSync(versionsDir)) {
    for (const f of fs.readdirSync(versionsDir)) {
      state.committed[`versions/${f}`] = readManifestText(`versions/${f}`);
    }
  }

  const exec = (cmd: string, args: string[], _opts: any = {}) => {
    state.calls.push([cmd, ...args]);
    const line = args.join(' ');

    if (cmd === 'git') {
      if (args[0] === 'fetch') return '';
      if (line.startsWith('log HEAD..origin/main')) return state.behind.join('\n');
      if (line.startsWith('log origin/main..HEAD')) return state.ahead.join('\n');
      if (args[0] === 'status') {
        const rel = args[args.length - 1];
        const now = readManifestText(rel);
        // 처음 상태(커밋 기록 없음)에서는 파일이 이미 있어도 "변경 없음"으로 봅니다.
        const base = rel in state.committed ? state.committed[rel] : now;
        return now !== base ? ` M ${rel}` : '';
      }
      if (args[0] === 'add') return '';
      if (args[0] === 'commit') {
        const rel = args[args.length - 1];
        state.committed[rel] = readManifestText(rel);
        state.ahead.push(args[2]); // -m <제목>
        return '';
      }
      if (args[0] === 'push') {
        if (state.pushFails) throw Object.assign(new Error('push 실패(시험)'), { status: 1 });
        state.ahead = [];
        return '';
      }
      if (args[0] === 'cat-file') return '';
      if (args[0] === 'merge-base') {
        if (!state.tagIsAncestor) throw Object.assign(new Error('조상이 아님(시험)'), { status: 1 });
        return '';
      }
      if (args[0] === 'diff') return state.changedSinceTag.join('\n');
    }

    if (cmd === 'gh') {
      if (line.startsWith('release view')) {
        if (!state.release) throw Object.assign(new Error('release not found'), { status: 1 });
        return JSON.stringify(Object.keys(state.release.assets));
      }
      if (args[0] === 'api') return 'commit abc1234567';
      if (line.startsWith('release download')) {
        const name = args[args.indexOf('--pattern') + 1];
        const dir = args[args.indexOf('--dir') + 1];
        fs.writeFileSync(path.join(dir, name), state.release!.assets[name]);
        return '';
      }
      if (line.startsWith('release create')) {
        if (state.createFails) throw Object.assign(new Error('release create 실패(시험)'), { status: 1 });
        const staged = args[3];
        state.release = { assets: { [path.basename(staged)]: fs.readFileSync(staged) } };
        return '';
      }
      if (line.startsWith('release upload')) {
        const staged = args[3];
        state.release!.assets[path.basename(staged)] = fs.readFileSync(staged);
        return '';
      }
    }
    throw new Error(`가짜 환경이 모르는 명령: ${cmd} ${line}`);
  };

  const called = (prefix: string) => state.calls.filter((c) => c.join(' ').startsWith(prefix)).length;
  return { exec, state, called };
}

/** 빌드가 시작됐는지 세는 가짜 빌드. 설치 파일을 만들어 둡니다. */
function makeFakeBuild(ws: ReturnType<typeof makeWorkspace>) {
  let count = 0;
  return {
    get count() {
      return count;
    },
    run: async (_appPath: string) => {
      count++;
      ws.putInstaller();
    },
  };
}

const desktopDeps = (ws: ReturnType<typeof makeWorkspace>, cli: ReturnType<typeof makeFakeCli>, build: ReturnType<typeof makeFakeBuild>, extra: any = {}) => ({
  root: ws.root,
  driveDir: ws.driveDir,
  repo: REPO,
  exec: cli.exec,
  build: build.run,
  log: silent,
  now: () => new Date('2026-12-29T12:00:00Z'),
  ...extra,
});

const assetName = (v: string) => `${DESKTOP}-${v}-setup.exe`;

// ---------- 완료 기준 ----------

test('정상: 처음 배포하면 릴리스를 만들고 버전 파일을 커밋·푸시한다', async (t) => {
  const ws = makeWorkspace();
  t.after(() => ws.cleanup());
  const cli = makeFakeCli(ws.root);
  const build = makeFakeBuild(ws);

  await releaseDesktop(desktopDeps(ws, cli, build));

  assert.equal(build.count, 1);
  assert.equal(cli.called('gh release create'), 1);
  const create = cli.state.calls.find((c) => c.join(' ').startsWith('gh release create'))!;
  assert.ok(create.includes(`${DESKTOP}-v0.1.5`));
  assert.equal(create[create.indexOf('--title') + 1], 'Nova PDF (Windows) 0.1.5', '릴리스 제목은 앱 이름에서 만든다');
  assert.deepEqual(Object.keys(cli.state.release!.assets), [assetName('0.1.5')]);

  const m = ws.manifest(DESKTOP);
  assert.equal(m.versionCode, 7);
  assert.equal(m.downloadUrl, `https://github.com/${REPO}/releases/download/${DESKTOP}-v0.1.5/${assetName('0.1.5')}`);
  assert.equal(cli.called('git push'), 1);
  assert.deepEqual(cli.state.ahead, [], '푸시가 끝났다');
  // Drive에도 설치 파일이 복사되었다.
  assert.ok(fs.existsSync(path.join(ws.driveDir, DESKTOP, `${DESKTOP}-setup.exe`)));
});

test('미푸시 커밋이 있으면 빌드가 시작되기 전에 멈춘다 (Windows)', async (t) => {
  const ws = makeWorkspace();
  t.after(() => ws.cleanup());
  const cli = makeFakeCli(ws.root, { ahead: ['feat: 아직 푸시하지 않은 커밋'] });
  const build = makeFakeBuild(ws);

  await assert.rejects(() => releaseDesktop(desktopDeps(ws, cli, build)), (e: any) => e instanceof ReleaseError && /푸시하지 않은 커밋/.test(e.message));

  assert.equal(build.count, 0, '빌드가 시작되면 안 된다');
  assert.equal(cli.called('gh release'), 0);
  assert.equal(fs.existsSync(path.join(ws.driveDir, DESKTOP)), false, 'Drive도 건드리지 않았다');
});

test('미푸시 커밋이 있으면 빌드가 시작되기 전에 멈춘다 (Android)', async (t) => {
  const ws = makeWorkspace();
  t.after(() => ws.cleanup());
  const cli = makeFakeCli(ws.root, { ahead: ['fix: 푸시 전'] });
  let built = 0;

  await assert.rejects(
    () =>
      releaseAndroid({
        slug: ANDROID, root: ws.root, driveDir: ws.driveDir, repo: REPO, exec: cli.exec, log: silent,
        getBuild: async () => { built++; return {}; },
        download: async () => {},
      }),
    (e: any) => e instanceof ReleaseError && /푸시하지 않은 커밋/.test(e.message),
  );
  assert.equal(built, 0, 'EAS 빌드를 시작하면 안 된다');
});

test('원격에만 있는 커밋이 있어도 빌드 전에 멈춘다', async (t) => {
  const ws = makeWorkspace();
  t.after(() => ws.cleanup());
  const cli = makeFakeCli(ws.root, { behind: ['chore: 다른 곳에서 올린 커밋'] });
  const build = makeFakeBuild(ws);
  await assert.rejects(() => releaseDesktop(desktopDeps(ws, cli, build)), (e: any) => e instanceof ReleaseError && /git pull/.test(e.message));
  assert.equal(build.count, 0);
});

test('Windows 버전 값 하나만 다르면 빌드 전에 멈춘다', async (t) => {
  const ws = makeWorkspace({ cargoVersion: '0.1.4' }); // Cargo.toml만 옛 버전
  t.after(() => ws.cleanup());
  const cli = makeFakeCli(ws.root);
  const build = makeFakeBuild(ws);

  await assert.rejects(
    () => releaseDesktop(desktopDeps(ws, cli, build)),
    (e: any) => e instanceof ReleaseError && /서로 다릅니다/.test(e.message) && /Cargo\.toml: 0\.1\.4/.test(e.message),
  );
  assert.equal(build.count, 0);
  assert.equal(cli.state.calls.length, 0, 'git·gh도 부르지 않았다');
});

test('GitHub 단계에서 실패한 뒤 같은 버전으로 다시 실행하면 끝까지 간다', async (t) => {
  const ws = makeWorkspace();
  t.after(() => ws.cleanup());
  const cli = makeFakeCli(ws.root, { createFails: true });
  const build = makeFakeBuild(ws);

  // 1차: Drive 복사까지 끝나고 GitHub 릴리스 만들기에서 실패한다.
  await assert.rejects(() => releaseDesktop(desktopDeps(ws, cli, build)), /release create 실패/);
  const driveVersion = JSON.parse(fs.readFileSync(path.join(ws.driveDir, DESKTOP, 'version.json'), 'utf8'));
  assert.equal(driveVersion.versionCode, 7, 'Drive의 version.json은 이미 새 값이다');
  assert.equal(ws.manifest(DESKTOP).versionCode, 6, '앱이 읽는 버전 파일은 아직 옛 값이다');

  // 2차: 같은 버전으로 다시 실행. 예전에는 "versionCode가 올라가지 않았습니다"로 막혔다.
  cli.state.createFails = false;
  await releaseDesktop(desktopDeps(ws, cli, build));

  assert.equal(ws.manifest(DESKTOP).versionCode, 7);
  assert.ok(cli.state.release, '릴리스가 만들어졌다');
  assert.deepEqual(cli.state.ahead, []);
});

test('릴리스만 있고 버전 파일이 옛것이면 버전 파일 단계만 실행된다', async (t) => {
  const ws = makeWorkspace();
  t.after(() => ws.cleanup());
  ws.putInstaller();
  const cli = makeFakeCli(ws.root, { release: { assets: { [assetName('0.1.5')]: ws.installerBytes() } } });
  const build = makeFakeBuild(ws);

  await releaseDesktop(desktopDeps(ws, cli, build, { skipBuild: true }));

  assert.equal(build.count, 0);
  assert.equal(cli.called('gh release create'), 0, '릴리스를 다시 만들지 않는다');
  assert.equal(cli.called('gh release upload'), 0);
  assert.equal(cli.called('gh release download'), 1, '첨부 파일의 해시를 비교한다');
  assert.equal(ws.manifest(DESKTOP).versionCode, 7, '버전 파일이 갱신되었다');
  assert.equal(cli.called('git push'), 1);
});

test('버전 파일 푸시가 실패한 뒤 다시 실행하면 푸시만 이어서 한다', async (t) => {
  const ws = makeWorkspace();
  t.after(() => ws.cleanup());
  const cli = makeFakeCli(ws.root, { pushFails: true });
  const build = makeFakeBuild(ws);

  // 1차: 릴리스와 커밋은 되었지만 푸시에서 실패한다.
  await assert.rejects(() => releaseDesktop(desktopDeps(ws, cli, build)), /push 실패/);
  assert.equal(cli.state.ahead.length, 1, '버전 파일 커밋이 푸시되지 않은 채 남아 있다');
  const commitsAfterFirst = cli.called('git commit');

  // 2차: 미푸시 커밋이 이 앱의 배포 커밋뿐이므로 막히지 않고, 새 커밋 없이 푸시만 한다.
  cli.state.pushFails = false;
  await releaseDesktop(desktopDeps(ws, cli, build, { skipBuild: true }));

  assert.equal(cli.called('git commit'), commitsAfterFirst, '커밋이 늘어나지 않았다');
  assert.equal(cli.called('gh release create'), 1, '릴리스를 다시 만들지 않았다');
  assert.deepEqual(cli.state.ahead, [], '푸시되었다');
});

test('푸시 안 된 배포 커밋이 있어도, 버전 파일에 더 큰 값이 있으면 막는다', async (t) => {
  const ws = makeWorkspace({ oldManifestCode: 9 }); // 지금 7인데 버전 파일은 9
  t.after(() => ws.cleanup());
  const cli = makeFakeCli(ws.root, { ahead: [`chore(release): ${DESKTOP} 0.1.9 (9)`] });
  const build = makeFakeBuild(ws);
  await assert.rejects(() => releaseDesktop(desktopDeps(ws, cli, build)), (e: any) => e instanceof ReleaseError && /올라가지 않았습니다/.test(e.message));
  assert.equal(build.count, 0);
});

test('이미 있는 릴리스의 첨부 파일 내용이 다르면 덮어쓰지 않고 멈춘다', async (t) => {
  const ws = makeWorkspace();
  t.after(() => ws.cleanup());
  ws.putInstaller();
  const other = Buffer.from('다른-빌드-결과물');
  const cli = makeFakeCli(ws.root, { release: { assets: { [assetName('0.1.5')]: other } } });

  await assert.rejects(
    () => releaseDesktop(desktopDeps(ws, cli, makeFakeBuild(ws), { skipBuild: true })),
    (e: any) => e instanceof ReleaseError && /내용이 지금 파일과 다릅니다/.test(e.message),
  );
  assert.deepEqual(cli.state.release!.assets[assetName('0.1.5')], other, '올라가 있던 파일은 그대로다');
  assert.equal(cli.called('gh release create'), 0);
  assert.equal(cli.called('gh release upload'), 0);
  assert.equal(ws.manifest(DESKTOP).versionCode, 6, '버전 파일도 바뀌지 않았다');
});

test('태그 커밋 이후에 코드가 바뀌었으면 덮어쓰지 않고 멈춘다', async (t) => {
  const ws = makeWorkspace();
  t.after(() => ws.cleanup());
  ws.putInstaller();
  const cli = makeFakeCli(ws.root, {
    release: { assets: { [assetName('0.1.5')]: ws.installerBytes() } },
    changedSinceTag: ['apps/nova-pdf-desktop/src/main.ts'],
  });

  await assert.rejects(
    () => releaseDesktop(desktopDeps(ws, cli, makeFakeBuild(ws), { skipBuild: true })),
    (e: any) => e instanceof ReleaseError && /코드가 바뀌었습니다/.test(e.message),
  );
  assert.equal(cli.called('gh release download'), 0, '해시 비교까지 가지 않는다');
  assert.equal(ws.manifest(DESKTOP).versionCode, 6);
});

test('태그 커밋이 지금 작업의 이전 커밋이 아니면 멈춘다', async (t) => {
  const ws = makeWorkspace();
  t.after(() => ws.cleanup());
  ws.putInstaller();
  const cli = makeFakeCli(ws.root, {
    release: { assets: { [assetName('0.1.5')]: ws.installerBytes() } },
    tagIsAncestor: false,
  });
  await assert.rejects(
    () => releaseDesktop(desktopDeps(ws, cli, makeFakeBuild(ws), { skipBuild: true })),
    (e: any) => e instanceof ReleaseError && /이전 커밋이 아닙니다/.test(e.message),
  );
});

test('릴리스는 있는데 첨부 파일이 없으면 파일만 올린다', async (t) => {
  const ws = makeWorkspace();
  t.after(() => ws.cleanup());
  ws.putInstaller();
  const cli = makeFakeCli(ws.root, { release: { assets: {} } });

  await releaseDesktop(desktopDeps(ws, cli, makeFakeBuild(ws), { skipBuild: true }));

  assert.equal(cli.called('gh release create'), 0);
  assert.equal(cli.called('gh release upload'), 1);
  assert.ok(cli.state.release!.assets[assetName('0.1.5')]);
});

test('이미 배포가 끝난 버전(버전 파일과 같은 versionCode)은 빌드 전에 멈춘다', async (t) => {
  const ws = makeWorkspace({ oldManifestCode: 7 }); // 지금 7, 버전 파일도 7
  t.after(() => ws.cleanup());
  const cli = makeFakeCli(ws.root);
  const build = makeFakeBuild(ws);
  await assert.rejects(() => releaseDesktop(desktopDeps(ws, cli, build)), (e: any) => e instanceof ReleaseError && /올라가지 않았습니다/.test(e.message));
  assert.equal(build.count, 0);
});

test('Android: --skip-build로 이어서 실행하면 같은 릴리스를 확인하고 버전 파일만 갱신한다', async (t) => {
  const ws = makeWorkspace();
  t.after(() => ws.cleanup());
  const apk = Buffer.from('apk-bytes-14');
  const tag = `${ANDROID}-v1.0.0-build14`;
  const name = `${ANDROID}-1.0.0-build14.apk`;
  const cli = makeFakeCli(ws.root, { release: { assets: { [name]: apk } } });
  let skipBuildSeen: boolean | null = null;

  await releaseAndroid({
    slug: ANDROID, root: ws.root, driveDir: ws.driveDir, repo: REPO, exec: cli.exec, log: silent, skipBuild: true,
    getBuild: async ({ skipBuild }: any) => {
      skipBuildSeen = skipBuild;
      return { appVersion: '1.0.0', appBuildVersion: '14', id: 'build-id-14', artifacts: { buildUrl: 'https://example.test/a.apk' } };
    },
    download: async (_url: string, dest: string) => fs.writeFileSync(dest, apk),
  });

  assert.equal(skipBuildSeen, true);
  assert.equal(cli.called('gh release create'), 0);
  assert.equal(cli.called('gh release download'), 1);
  const m = ws.manifest(ANDROID);
  assert.equal(m.tag, tag);
  assert.equal(Number(m.versionCode), 14);
  assert.equal(cli.called('git push'), 1);
});

test('릴리스 제목은 앱 이름으로 만든다 (Android)', async (t) => {
  const ws = makeWorkspace({ androidAppName: 'Nova Memo' });
  t.after(() => ws.cleanup());
  const cli = makeFakeCli(ws.root);

  await releaseAndroid({
    slug: ANDROID, root: ws.root, driveDir: ws.driveDir, repo: REPO, exec: cli.exec, log: silent,
    getBuild: async () => ({ appVersion: '2.0.0', appBuildVersion: '3', id: 'b', artifacts: { buildUrl: 'u' } }),
    download: async (_u: string, dest: string) => fs.writeFileSync(dest, Buffer.from('apk')),
  });

  const create = cli.state.calls.find((c) => c.join(' ').startsWith('gh release create'))!;
  assert.equal(create[create.indexOf('--title') + 1], 'Nova Memo (Android) 2.0.0 (build 3)');
});
