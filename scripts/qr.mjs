#!/usr/bin/env node
// 사용법: npm run qr -- <앱 slug> <Drive 파일 링크 또는 파일 ID>
//   예) npm run qr -- nova-pdf-viewer https://drive.google.com/file/d/xxxx/view
//   링크를 생략하면 release.config.json에 저장된 파일 ID로 QR을 다시 만듭니다.
//
// Drive의 APK 파일을 가리키는 QR 이미지를 docs/qr/ 와 Drive 폴더에 저장하고,
// 파일 ID를 release.config.json에 기록합니다.
import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';

import { driveViewUrl, fail, parseDriveFileId, readConfig, requireApp, ROOT, writeConfig } from './lib.mjs';

const [slug, link] = process.argv.slice(2);
requireApp(slug);
const config = readConfig();

const fileId = link ? parseDriveFileId(link) : config.apps?.[slug]?.driveFileId;
if (!fileId) fail('Drive 파일 링크(또는 ID)를 넘겨주세요. 예: npm run qr -- <slug> https://drive.google.com/file/d/xxxx/view');

const url = driveViewUrl(fileId);
const options = { width: 600, margin: 2, errorCorrectionLevel: 'M' };

const outputs = [path.join(ROOT, 'docs', 'qr', `${slug}-qr.png`)];
// Drive에는 앱 폴더 안에 저장합니다. (<Drive>/nova_app/<slug>/<slug>-qr.png)
if (fs.existsSync(config.driveDir)) outputs.push(path.join(config.driveDir, slug, `${slug}-qr.png`));

for (const file of outputs) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await QRCode.toFile(file, url, options);
  console.log(`✔ ${file}`);
}

config.apps ??= {};
config.apps[slug] = { ...config.apps[slug], driveFileId: fileId };
writeConfig(config);
console.log(`\nQR 링크: ${url}\nrelease.config.json에 파일 ID를 저장했습니다.`);
