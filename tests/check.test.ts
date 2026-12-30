// 루트 검사 명령(scripts/check.mjs)이 하나라도 실패하면 종료 코드가 0이 아닌지 확인합니다.
// 실행: node --test "tests/**/*.test.ts"
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildSteps, runChecks } from '../scripts/check.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const checkScript = path.join(here, '..', 'scripts', 'check.mjs');
const silent = () => {};

const steps = [{ name: 'A' }, { name: 'B' }, { name: 'C' }];

test('모두 통과하면 ok', () => {
  const { ok, results } = runChecks(steps, () => 0, silent);
  assert.equal(ok, true);
  assert.equal(results.length, 3);
});

test('하나가 실패해도 나머지를 끝까지 돌리고, 전체는 실패로 끝난다', () => {
  const ran: string[] = [];
  const { ok, results } = runChecks(
    steps,
    (s: any) => {
      ran.push(s.name);
      return s.name === 'B' ? 2 : 0;
    },
    silent,
  );
  assert.deepEqual(ran, ['A', 'B', 'C'], '실패한 B 뒤의 C도 실행해야 한다');
  assert.equal(ok, false);
  assert.deepEqual(results.map((r: any) => r.ok), [true, false, true]);
  assert.equal(results[1].status, 2);
});

test('명령을 실행하지 못해도(예외) 실패로 센다', () => {
  const { ok, results } = runChecks(
    steps,
    (s: any) => {
      if (s.name === 'A') throw new Error('명령을 찾을 수 없음');
      return 0;
    },
    silent,
  );
  assert.equal(ok, false);
  assert.match(results[0].error, /명령을 찾을 수 없음/);
});

test('검사 목록에 타입 검사·lint·테스트가 모두 들어 있다', () => {
  const names = buildSteps().map((s: any) => s.name).join(' | ');
  assert.match(names, /Android 타입 검사/);
  assert.match(names, /Windows 타입 검사/);
  assert.match(names, /Android lint/);
  assert.match(names, /자동 테스트/);
  assert.match(names, /Rust/);
});

test('실제로 실행했을 때 검사가 실패하면 종료 코드가 0이 아니다', () => {
  // 앱이 없는 빈 폴더에서 돌리면 첫 검사(npm run typecheck -w ...)가 실패합니다.
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-check-empty-'));
  try {
    const r = spawnSync(process.execPath, [checkScript, '--fast'], {
      encoding: 'utf8',
      env: { ...process.env, NOVA_CHECK_ROOT: empty },
    });
    assert.notEqual(r.status, 0, `종료 코드가 0이면 안 된다:\n${r.stdout}`);
    assert.match(r.stdout, /검사가 실패했습니다/);
    assert.match(r.stdout, /✖ Android 타입 검사/);
  } finally {
    fs.rmSync(empty, { recursive: true, force: true });
  }
});
