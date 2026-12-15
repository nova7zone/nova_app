#!/usr/bin/env node
// 사용법: npm run new-app -- <slug> "<앱 표시 이름>"
//   예) npm run new-app -- nova-memo "Nova Memo"
//
// templates/expo-app 을 apps/<slug> 로 복사하고 이름, slug, Android 패키지명을 채웁니다.
import fs from 'node:fs';
import path from 'node:path';

import { appDir, fail, ROOT } from './lib.mjs';

const [slug, name] = process.argv.slice(2);

if (!slug || !/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(slug)) {
  fail('slug는 소문자-하이픈 형식이어야 합니다. 예: npm run new-app -- nova-memo "Nova Memo"');
}
if (!name) fail('앱 표시 이름을 넘겨주세요. 예: npm run new-app -- nova-memo "Nova Memo"');

const target = appDir(slug);
if (fs.existsSync(target)) fail(`이미 있는 앱입니다: apps/${slug}`);

const compact = slug.replace(/-/g, '');
const tokens = {
  __SLUG__: slug,
  __NAME__: name,
  __SCHEME__: compact,
  __PACKAGE__: `com.nova7zone.${compact}`,
};
const textExt = new Set(['.json', '.ts', '.tsx', '.md', '.css', '.js']);

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(from, to);
    } else if (textExt.has(path.extname(entry.name))) {
      let text = fs.readFileSync(from, 'utf8');
      for (const [key, value] of Object.entries(tokens)) text = text.split(key).join(value);
      fs.writeFileSync(to, text);
    } else {
      fs.copyFileSync(from, to);
    }
  }
}

copyDir(path.join(ROOT, 'templates', 'expo-app'), target);

// 루트 README의 앱 목록 표에 한 줄 추가
const readmePath = path.join(ROOT, 'README.md');
const lines = fs.readFileSync(readmePath, 'utf8').split('\n');
let lastRow = -1;
lines.forEach((line, i) => {
  if (line.startsWith('| ') && line.includes('`apps/')) lastRow = i;
});
const row = `| ${name} | \`apps/${slug}\` | |`;
if (lastRow >= 0) lines.splice(lastRow + 1, 0, row);
else lines.push(row);
fs.writeFileSync(readmePath, lines.join('\n'));

console.log(`✔ apps/${slug} 생성 (Android 패키지: ${tokens.__PACKAGE__})

다음 순서로 진행하세요:
  1. npm install
  2. cd apps\\${slug}
     npx eas-cli@latest init
  3. git add . && git commit -m "feat(${slug}): 앱 추가"
  4. 저장소 루트에서 npm run release -- ${slug}
  5. Drive 동기화 후 파일 링크를 복사해서 npm run qr -- ${slug} <링크>`);
