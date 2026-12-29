// 검색이 겹치거나 지워졌을 때 앞선 검색이 멈추는지 확인합니다. 실제 여러 쪽 PDF를 pdf.js로 엽니다.
// 실행: node --test "tests/**/*.test.ts"
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PDFDocument, StandardFonts } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

import { searchDocument, type SearchResult } from '../apps/nova-pdf-desktop/src/search.ts';

const PAGES = 20;

/** 모든 쪽에 "alpha", 짝수 쪽에만 "beta"가 들어간 PDF. */
async function openSamplePdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= PAGES; i++) {
    const page = doc.addPage([400, 400]);
    page.drawText(`alpha page ${i}`, { x: 40, y: 340, size: 18, font });
    if (i % 2 === 0) page.drawText('beta here', { x: 40, y: 300, size: 18, font });
  }
  const bytes = await doc.save();
  return pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
}

/**
 * 뷰어의 search()와 같은 규칙입니다. 검색마다 번호를 매기고, 번호가 바뀌면 앞선 검색은 멈춥니다.
 * 결과는 번호가 맞을 때만 shared에 반영합니다.
 */
function makeController(pdf: any) {
  let seq = 0;
  const shared: { hits: SearchResult['hits'] } = { hits: [] };
  return {
    shared,
    clear() {
      seq++;
      shared.hits = [];
    },
    async run(query: string, onProgress?: (done: number, total: number) => void) {
      const mine = ++seq;
      shared.hits = [];
      const found = await searchDocument(pdf, query.toLowerCase(), () => mine === seq, onProgress);
      if (!found || mine !== seq) return null;
      shared.hits = found.hits;
      return found;
    },
  };
}

test('끝까지 가면 모든 곳의 결과와 하이라이트를 돌려준다', async () => {
  const pdf = await openSamplePdf();
  const c = makeController(pdf);
  const found = await c.run('alpha');
  assert.ok(found);
  assert.equal(found.hits.length, PAGES);
  assert.deepEqual(found.hits.map((h) => h.page), Array.from({ length: PAGES }, (_, i) => i + 1));
  assert.equal(found.hl.size, PAGES);
  assert.ok(found.hits.every((h) => h.snip.toLowerCase().includes('alpha')));
  await pdf.destroy();
});

test('검색 A 도중에 B를 검색하면 B의 결과만 나온다', async () => {
  const pdf = await openSamplePdf();
  const c = makeController(pdf);

  let bPromise: Promise<SearchResult | null> | null = null;
  let aProgressAfterB = 0;
  // A가 3쪽째에 오면 B를 시작합니다.
  const aPromise = c.run('alpha', (done) => {
    if (done === 3 && !bPromise) bPromise = c.run('beta');
    else if (bPromise) aProgressAfterB++;
  });

  const [a, b] = [await aPromise, await bPromise!];

  assert.equal(a, null, '앞선 검색 A는 결과를 내지 않아야 합니다');
  assert.equal(aProgressAfterB, 0, 'B가 시작된 뒤 A는 진행 상황을 더 알리면 안 됩니다');
  assert.ok(b);
  assert.equal(b.hits.length, PAGES / 2, 'beta는 짝수 쪽에만 있습니다');
  assert.ok(b.hits.every((h) => h.page % 2 === 0 && h.snip.toLowerCase().includes('beta')));
  // 공용 목록에는 B의 결과만 있고 A의 결과가 섞이지 않습니다.
  assert.equal(c.shared.hits.length, PAGES / 2);
  assert.ok(c.shared.hits.every((h) => h.snip.toLowerCase().includes('beta')));
  await pdf.destroy();
});

test('검색 도중에 지우면 결과가 다시 나타나지 않는다', async () => {
  const pdf = await openSamplePdf();
  const c = makeController(pdf);

  const aPromise = c.run('alpha', (done) => {
    if (done === 3) c.clear(); // 3쪽째에서 사용자가 지우기를 누른 상황
  });
  const a = await aPromise;

  assert.equal(a, null);
  assert.deepEqual(c.shared.hits, [], '지운 뒤에는 결과가 비어 있어야 합니다');
  await pdf.destroy();
});

test('문서를 닫으면(번호가 바뀌면) 진행 중인 검색이 멈춘다', async () => {
  const pdf = await openSamplePdf();
  let valid = true;
  let calls = 0;
  const result = await searchDocument(pdf, 'alpha', () => valid, (done) => {
    calls++;
    if (done === 5) valid = false;
  });
  assert.equal(result, null);
  assert.ok(calls <= 5, `닫은 뒤에도 계속 진행했습니다 (${calls}번)`);
  await pdf.destroy();
});

test('검색어가 없는 쪽에서는 결과가 비어 있다', async () => {
  const pdf = await openSamplePdf();
  const found = await searchDocument(pdf, 'zzzz', () => true);
  assert.ok(found);
  assert.equal(found.hits.length, 0);
  assert.equal(found.hl.size, 0);
  await pdf.destroy();
});
