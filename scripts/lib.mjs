// 스크립트 공용 유틸. Windows PowerShell에서 실행하는 것을 기준으로 작성했습니다.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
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

/**
 * 쉘을 거치지 않고 실행합니다. 제목이나 설명의 공백·괄호가 명령을 깨지 않습니다.
 * 실패하면 status가 붙은 예외를 던집니다.
 *
 * - capture: stdout을 문자열로 돌려줍니다. (stderr는 화면에 보여줍니다)
 * - quiet: stdout과 stderr를 모두 숨깁니다. "없음"이 정상인 확인용 명령에 씁니다.
 *
 * 테스트에서는 이 함수를 가짜로 바꿔 끼웁니다. (release-core.mjs의 deps.exec)
 */
export function exec(command, args, { capture = false, quiet = false } = {}) {
  const r = spawnSync(command, args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: quiet ? ['ignore', 'pipe', 'pipe'] : capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
  });
  if (r.error) throw new Error(`${command} 실행 실패: ${r.error.message}`);
  if (r.status !== 0) {
    const err = new Error(`${command} ${args.join(' ')} 실패 (exit ${r.status})`);
    err.status = r.status;
    throw err;
  }
  return capture || quiet ? (r.stdout ?? '').trim() : '';
}
