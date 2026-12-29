// 스크립트 공용 유틸. Windows PowerShell에서 실행하는 것을 기준으로 작성했습니다.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CONFIG_PATH = path.join(ROOT, 'release.config.json');

export function readConfig() {
  return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
}

export function writeConfig(config) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + '\n');
}

export function appDir(slug) {
  return path.join(ROOT, 'apps', slug);
}

export function listApps() {
  const dir = path.join(ROOT, 'apps');
  return fs.readdirSync(dir).filter((name) => fs.existsSync(path.join(dir, name, 'app.json')));
}

export function requireApp(slug) {
  if (!slug || !listApps().includes(slug)) {
    fail(`앱을 찾을 수 없습니다: ${slug ?? '(미지정)'}\n사용 가능한 앱: ${listApps().join(', ')}`);
  }
  return appDir(slug);
}

export function driveViewUrl(fileId) {
  return `https://drive.google.com/file/d/${fileId}/view`;
}

/** Drive 공유 링크나 파일 ID 문자열에서 파일 ID만 꺼냅니다. */
export function parseDriveFileId(input) {
  const m = String(input).match(/\/d\/([\w-]{20,})/) ?? String(input).match(/[?&]id=([\w-]{20,})/);
  if (m) return m[1];
  if (/^[\w-]{20,}$/.test(input)) return input;
  return null;
}

export function fail(message) {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

export function step(message) {
  console.log(`\n▶ ${message}`);
}

/**
 * 명령을 실행하고 stdout을 문자열로 돌려줍니다. stderr(EAS 진행 로그)는 그대로 화면에 보여줍니다.
 */
export function run(command, args, { cwd, captureStdout = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      shell: process.platform === 'win32',
      stdio: ['inherit', captureStdout ? 'pipe' : 'inherit', 'inherit'],
    });
    let out = '';
    if (captureStdout) child.stdout.on('data', (d) => (out += d));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(out);
      else reject(new Error(`${command} ${args.join(' ')} 실패 (exit ${code})`));
    });
  });
}

/** EAS CLI의 --json 출력에서 JSON 부분만 파싱합니다. */
export function parseJsonOutput(text) {
  const start = text.search(/[[{]/);
  if (start < 0) throw new Error(`JSON 출력을 찾지 못했습니다:\n${text}`);
  return JSON.parse(text.slice(start));
}

// ---------- GitHub 릴리스 ----------

/** 쉘을 거치지 않고 실행합니다. 제목이나 설명의 공백·괄호가 명령을 깨지 않습니다. 실패하면 예외를 던집니다. */
function exec(command, args, { capture = false } = {}) {
  const r = spawnSync(command, args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
  });
  if (r.error) throw new Error(`${command} 실행 실패: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${command} ${args.join(' ')} 실패 (exit ${r.status})`);
  return capture ? r.stdout.trim() : '';
}

/**
 * GitHub 릴리스를 만들고 앱이 읽는 버전 정보 파일(versions/<slug>.json)을 커밋·푸시합니다.
 *
 * 순서가 중요합니다. 설치 파일을 먼저 올린 뒤에 버전 파일을 올려야, 앱이 새 버전을 보고
 * 다운로드 주소를 열었는데 파일이 아직 없는 경우가 생기지 않습니다.
 */
export function publishToGithub({ slug, tag, title, notes, assetPath, assetName, versionInfo }) {
  const repo = readConfig().githubRepo;
  if (!repo) fail('release.config.json에 githubRepo("소유자/저장소")가 없습니다.');

  step('GitHub 릴리스 올리는 중');
  // 태그가 가리킬 커밋이 원격에 있어야 합니다. 아직 푸시하지 않은 커밋이 있으면 알려 줍니다.
  exec('git', ['fetch', 'origin', 'main']);
  const head = exec('git', ['rev-parse', 'HEAD'], { capture: true });
  const remoteHead = exec('git', ['rev-parse', 'origin/main'], { capture: true });
  if (head !== remoteHead) {
    fail('푸시하지 않은 커밋이 있습니다. git push 후 다시 실행하세요. (릴리스 태그가 원격 커밋을 가리켜야 합니다)');
  }

  // 업로드 이름에 버전이 들어가도록 임시 폴더에 복사본을 만듭니다.
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-release-'));
  const staged = path.join(stage, assetName);
  fs.copyFileSync(assetPath, staged);

  exec('gh', [
    'release', 'create', tag, staged,
    '--repo', repo, '--target', 'main', '--title', title, '--notes', notes,
  ]);
  fs.rmSync(stage, { recursive: true, force: true });

  const downloadUrl = `https://github.com/${repo}/releases/download/${tag}/${assetName}`;
  const manifest = { ...versionInfo, tag, downloadUrl };
  const manifestRel = `versions/${slug}.json`;
  const manifestPath = path.join(ROOT, manifestRel);
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

  step('버전 정보 파일 커밋·푸시 중');
  exec('git', ['add', manifestRel]);
  // 경로를 지정해 커밋하므로 다른 변경 사항은 포함되지 않습니다.
  exec('git', ['commit', '-m', `chore(release): ${slug} ${versionInfo.versionName} (${versionInfo.versionCode})`, '--', manifestRel]);
  exec('git', ['push', 'origin', 'main']);
  console.log(`  ${manifestRel} → ${downloadUrl}`);
  return { downloadUrl };
}
