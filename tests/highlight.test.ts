// 회전된 쪽에서 검색 하이라이트가 글자 위에 놓이는지 확인합니다.
// 실행: node --test "tests/**/*.test.ts"  (Node 24는 TypeScript를 바로 실행합니다)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { degrees, PDFDocument, StandardFonts } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

import { buildViewerHtml } from '../apps/nova-pdf-viewer/src/lib/pdf-viewer-html.ts';
import { highlightRect } from '../apps/nova-pdf-desktop/src/highlight.ts';

const W = 600;
const H = 800;

type Rect = { x: number; y: number; w: number; h: number };
type RectFn = (vp: any, x0: number, x1: number, y: number, h: number) => Rect;

/**
 * pdf.js와 상관없이 직접 계산한 기준값. PDF 좌표(원점이 왼쪽 아래, 위쪽이 +)의 한 점이
 * 쪽을 시계 방향으로 rotation도 돌렸을 때 화면(원점이 왼쪽 위, 아래쪽이 +)의 어디에 놓이는지입니다.
 * 쪽 크기는 회전 전 W×H입니다.
 */
function expectedRect(rotation: number, x0: number, x1: number, y: number, h: number): Rect {
  const map = (px: number, py: number): [number, number] => {
    switch (rotation) {
      case 0: return [px, H - py];
      case 90: return [py, px];
      case 180: return [W - px, py];
      case 270: return [H - py, W - px];
      default: throw new Error('지원하지 않는 회전');
    }
  };
  const [vw, vh] = rotation % 180 === 0 ? [W, H] : [H, W];
  const a = map(x0, y);
  const b = map(x1, y + h);
  return {
    x: Math.min(a[0], b[0]) / vw,
    y: Math.min(a[1], b[1]) / vh,
    w: Math.abs(b[0] - a[0]) / vw,
    h: Math.abs(b[1] - a[1]) / vh,
  };
}

/** 600×800 쪽에 글자를 넣고 회전을 준 PDF를 만들어, pdf.js가 주는 뷰포트와 글자 위치를 돌려줍니다. */
async function loadRotatedText(rotation: number) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([W, H]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('TARGET', { x: 100, y: 620, size: 24, font });
  page.setRotation(degrees(rotation));
  const bytes = await doc.save();

  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  const pg = await pdf.getPage(1);
  const viewport = pg.getViewport({ scale: 1 });
  const content = await pg.getTextContent();
  const item = content.items.find((i: any) => i.str === 'TARGET') as any;
  assert.ok(item, '글자 조각을 찾지 못했습니다');
  await pdf.destroy();
  return { viewport, item };
}

/** Android 뷰어 HTML에서 hlRect 함수만 꺼내 실행 가능한 함수로 만듭니다. */
function androidHlRect(): RectFn {
  const html = buildViewerHtml('/*lib*/', '/*worker*/');
  const m = html.match(/\/\/ hlRect:begin([\s\S]*?)\/\/ hlRect:end/);
  assert.ok(m, 'Android 뷰어 HTML에서 hlRect를 찾지 못했습니다');
  return new Function(`${m[1]}; return hlRect;`)() as RectFn;
}

function assertClose(actual: Rect, expected: Rect, label: string) {
  for (const k of ['x', 'y', 'w', 'h'] as const) {
    assert.ok(Math.abs(actual[k] - expected[k]) < 1e-6, `${label}: ${k} 기대 ${expected[k]}, 실제 ${actual[k]}`);
  }
}

const implementations: [string, () => RectFn][] = [
  ['Windows(highlightRect)', () => highlightRect],
  ['Android(HTML hlRect)', androidHlRect],
];

for (const [name, get] of implementations) {
  for (const rotation of [0, 90, 180, 270]) {
    test(`${name}: ${rotation}도 쪽에서 하이라이트가 글자 위에 놓인다`, async () => {
      const fn = get();
      const { viewport, item } = await loadRotatedText(rotation);
      // "TARGET" 중 뒤쪽 "GET" 부분(글자 수 비례)만 칠합니다.
      const x0 = item.transform[4] + item.width * (3 / 6);
      const x1 = item.transform[4] + item.width;
      const y = item.transform[5];
      const actual = fn(viewport, x0, x1, y, item.height);
      assertClose(actual, expectedRect(rotation, x0, x1, y, item.height), `${rotation}도`);
      // 쪽 안에 들어와야 합니다.
      assert.ok(actual.x >= 0 && actual.y >= 0 && actual.x + actual.w <= 1 + 1e-9 && actual.y + actual.h <= 1 + 1e-9);
    });
  }
}

test('회전하지 않은 쪽의 위치는 예전 계산식(H - (y + h))과 같다', async () => {
  const { viewport, item } = await loadRotatedText(0);
  const x0 = item.transform[4];
  const x1 = x0 + item.width;
  const y = item.transform[5];
  const now = highlightRect(viewport, x0, x1, y, item.height);
  const before = { x: x0 / W, y: (H - (y + item.height)) / H, w: (x1 - x0) / W, h: item.height / H };
  assertClose(now, before, '0도 회귀');
});

// 위 시험들이 옛 버그를 실제로 잡아내는지 확인합니다. 옛 계산식(H - (y + h))은 회전된 쪽에서 기준값과 달라야 합니다.
for (const rotation of [90, 180, 270]) {
  test(`옛 계산식은 ${rotation}도 쪽의 기준값과 맞지 않는다 (시험이 버그를 잡는지 확인)`, async () => {
    const { viewport, item } = await loadRotatedText(rotation);
    const x0 = item.transform[4];
    const x1 = x0 + item.width;
    const y = item.transform[5];
    const oldWay = { x: x0 / viewport.width, y: (viewport.height - (y + item.height)) / viewport.height, w: (x1 - x0) / viewport.width, h: item.height / viewport.height };
    const truth = expectedRect(rotation, x0, x1, y, item.height);
    const differs = (['x', 'y', 'w', 'h'] as const).some((k) => Math.abs(oldWay[k] - truth[k]) > 1e-3);
    assert.ok(differs, `${rotation}도에서 옛 식이 기준값과 같으면 이 시험은 버그를 잡지 못합니다`);
  });
}
