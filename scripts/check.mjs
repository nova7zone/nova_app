#!/usr/bin/env node
// 사용법: npm run check [-- --fast]
//   타입 검사, lint, 자동 테스트를 한 번에 돌립니다. 하나가 실패해도 나머지를 끝까지 돌려 결과를 모아 보여주고,
//   하나라도 실패하면 종료 코드가 0이 아닙니다.
//   --fast: Rust 테스트(컴파일에 1~2분)를 건너뜁니다.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { ROOT } from './lib.mjs';

/** 실행할 검사 목록. rust 표시가 있는 것은 --fast에서 건너뜁니다. */
export function buildSteps({ cargo = 'cargo' } = {}) {
  return [
    { name: 'Android 타입 검사', cmd: 'npm', args: ['run', 'typecheck', '-w', 'nova-pdf-viewer'] },
    { name: 'Windows 타입 검사', cmd: 'npm', args: ['run', 'typecheck', '-w', 'nova-pdf-desktop'] },
    { name: 'Android lint', cmd: 'npm', args: ['run', 'lint', '-w', 'nova-pdf-viewer'] },
    { name: '자동 테스트 (TypeScript, 배포 스크립트)', cmd: 'node', args: ['--test', 'tests/**/*.test.ts'] },
    {
      name: 'Windows Rust 테스트',
      cmd: cargo,
      args: ['test', '--lib', '--manifest-path', 'apps/nova-pdf-desktop/src-tauri/Cargo.toml'],
      rust: true,
    },
  ];
}

/**
 * 검사를 차례로 돌립니다. 실패해도 멈추지 않고 끝까지 가서 모든 결과를 돌려줍니다.
 * run(step)은 종료 코드(숫자)를 돌려주거나, 실행 자체가 안 되면 예외를 던집니다. (테스트에서 가짜로 바꿔 끼웁니다)
 */
export function runChecks(steps, run, log = console.log) {
  const results = [];
  for (const step of steps) {
    log(`\n━━ ${step.name}`);
    const started = Date.now();
    let status;
    let error = null;
    try {
      status = run(step);
    } catch (e) {
      status = -1;
      error = e instanceof Error ? e.message : String(e);
    }
    results.push({ name: step.name, ok: status === 0, status, error, seconds: (Date.now() - started) / 1000 });
  }

  log('\n━━ 결과 요약');
  for (const r of results) {
    const detail = r.ok ? '' : r.error ? `  (${r.error})` : `  (종료 코드 ${r.status})`;
    log(`  ${r.ok ? '✔' : '✖'} ${r.name} (${r.seconds.toFixed(1)}초)${detail}`);
  }
  const failed = results.filter((r) => !r.ok);
  log(failed.length === 0 ? '\n모든 검사를 통과했습니다.' : `\n${failed.length}개 검사가 실패했습니다.`);
  return { results, ok: failed.length === 0 };
}

/** cargo 실행 파일 위치. PATH에 없으면 rustup이 기본으로 까는 폴더를 찾습니다. 없으면 null. */
function findCargo() {
  if (spawnSync('cargo', ['--version'], { shell: process.platform === 'win32' }).status === 0) return 'cargo';
  const exe = path.join(os.homedir(), '.cargo', 'bin', process.platform === 'win32' ? 'cargo.exe' : 'cargo');
  return fs.existsSync(exe) ? exe : null;
}

function main() {
  const fast = process.argv.includes('--fast');
  // NOVA_CHECK_ROOT는 시험용입니다. 다른 폴더에서 돌려 실패 시 종료 코드를 확인할 때 씁니다.
  const root = process.env.NOVA_CHECK_ROOT ?? ROOT;

  const cargo = fast ? null : findCargo();
  let steps = buildSteps({ cargo: cargo ?? 'cargo' });
  if (fast) steps = steps.filter((s) => !s.rust);

  const { ok } = runChecks(steps, (step) => {
    if (step.rust && !cargo) {
      throw new Error('cargo를 찾지 못했습니다. Rust를 설치하거나 --fast로 Rust 테스트를 건너뛰세요.');
    }
    const r = spawnSync(step.cmd, step.args, {
      cwd: root,
      stdio: 'inherit',
      // Windows에서 npm은 npm.cmd라서 쉘을 거쳐야 실행됩니다.
      shell: process.platform === 'win32',
    });
    if (r.error) throw r.error;
    return r.status ?? -1;
  });
  process.exitCode = ok ? 0 : 1;
}

// 다른 파일(테스트)에서 불러올 때는 실행하지 않습니다.
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main();
}
