// 쪽 지우기·추가(pdf-edit.ts)를 확인합니다. 두 앱의 같은 파일에 똑같은 시험을 적용합니다.
// 실행: node --test "tests/**/*.test.ts"
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';

import { PDFDocument } from 'pdf-lib';

import * as androidEdit from '../apps/nova-pdf-viewer/src/lib/pdf-edit.ts';
import * as desktopEdit from '../apps/nova-pdf-desktop/src/pdf-edit.ts';

const implementations = [
  ['Android(pdf-edit.ts)', androidEdit],
  ['Windows(pdf-edit.ts)', desktopEdit],
] as const;

/** 쪽마다 폭이 다른 PDF. 쪽의 폭(100, 200, ...)이 곧 "몇 번째 쪽인지"를 알려 주는 표시입니다. */
async function makePdf(widths: number[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (const w of widths) doc.addPage([w, 100]);
  return doc.save();
}

/** PDF의 쪽 폭 목록. 어떤 쪽이 어떤 순서로 남았는지 확인하는 데 씁니다. */
async function widthsOf(bytes: Uint8Array): Promise<number[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((p) => Math.round(p.getWidth()));
}

const sha = (b: Uint8Array) => crypto.createHash('sha256').update(b).digest('hex');

for (const [name, edit] of implementations) {
  test(`${name}: 5쪽 문서에서 2·4쪽을 지우고 3쪽 뒤에 2쪽을 넣는다`, async () => {
    const source = await makePdf([100, 200, 300, 400, 500]);
    const other = await makePdf([1001, 1002, 1003]);

    const out = await edit.editPdf(source, {
      deleteSpec: '2, 4',
      insert: { bytes: other, spec: '1-2', after: 3 },
    });

    // 원래 3쪽 뒤에 가져온 두 쪽이 들어가고, 2쪽과 4쪽이 빠집니다.
    assert.deepEqual(await widthsOf(out), [100, 300, 1001, 1002, 500]);
  });

  test(`${name}: 쪽 범위를 비우면 가져올 PDF의 전체 쪽을 넣는다`, async () => {
    const source = await makePdf([100, 200]);
    const other = await makePdf([1001, 1002, 1003]);
    const out = await edit.editPdf(source, { deleteSpec: '', insert: { bytes: other, spec: '', after: 2 } });
    assert.deepEqual(await widthsOf(out), [100, 200, 1001, 1002, 1003]);
  });

  test(`${name}: 맨 앞(0쪽 뒤)에도 넣을 수 있고 지우기와 함께 쓰면 원래 쪽 번호 기준이다`, async () => {
    const source = await makePdf([100, 200, 300]);
    const other = await makePdf([1001]);
    const out = await edit.editPdf(source, { deleteSpec: '1', insert: { bytes: other, spec: '1', after: 0 } });
    // 원래 1쪽(100)이 지워지고, 새로 넣은 쪽은 지워지지 않습니다.
    assert.deepEqual(await widthsOf(out), [1001, 200, 300]);
  });

  test(`${name}: 모든 쪽을 지우려 하면 거부한다`, async () => {
    const source = await makePdf([100, 200, 300, 400, 500]);
    await assert.rejects(() => edit.editPdf(source, { deleteSpec: '1-5' }), /모든 쪽을 지울 수는 없습니다/);
  });

  test(`${name}: 원래 쪽을 모두 지워도 다른 PDF의 쪽이 들어오면 남는 쪽이 있으므로 허용한다`, async () => {
    const source = await makePdf([100, 200]);
    const other = await makePdf([1001, 1002]);
    const out = await edit.editPdf(source, { deleteSpec: '1-2', insert: { bytes: other, spec: '', after: 2 } });
    assert.deepEqual(await widthsOf(out), [1001, 1002]);
  });

  test(`${name}: 범위를 벗어났거나 형식이 잘못된 쪽은 거부한다`, async () => {
    const source = await makePdf([100, 200, 300, 400, 500]);
    const other = await makePdf([1001, 1002]);

    // 지울 쪽
    for (const bad of ['6', '0', '3-2', '1-9', 'abc', '2,x']) {
      await assert.rejects(() => edit.editPdf(source, { deleteSpec: bad }), /쪽 범위/, `지울 쪽 "${bad}"`);
    }
    // 가져올 쪽: 가져올 PDF는 2쪽뿐입니다.
    for (const bad of ['3', '0', '2-1']) {
      await assert.rejects(
        () => edit.editPdf(source, { deleteSpec: '', insert: { bytes: other, spec: bad, after: 1 } }),
        /쪽 범위/,
        `가져올 쪽 "${bad}"`,
      );
    }
  });

  test(`${name}: 원본 바이트는 바뀌지 않는다`, async () => {
    const source = await makePdf([100, 200, 300]);
    const before = sha(source);
    await edit.editPdf(source, { deleteSpec: '2' });
    assert.equal(sha(source), before);
  });

  test(`${name}: parsePageSpec은 범위와 쉼표를 풀고 중복을 없앤다`, () => {
    assert.deepEqual(edit.parsePageSpec('2, 5-7', 9), [2, 5, 6, 7]);
    assert.deepEqual(edit.parsePageSpec('1,1-2,2', 5), [1, 2]);
    assert.deepEqual(edit.parsePageSpec(' 3 ', 5), [3]);
    assert.deepEqual(edit.parsePageSpec('', 5), []);
  });
}

test('두 앱의 편집 결과가 같다 (같은 입력, 같은 쪽 순서)', async () => {
  const source = await makePdf([100, 200, 300, 400, 500]);
  const other = await makePdf([1001, 1002, 1003]);
  const req = { deleteSpec: '2,4', insert: { bytes: other, spec: '1-2', after: 3 } };
  const a = await widthsOf(await androidEdit.editPdf(source, req));
  const d = await widthsOf(await desktopEdit.editPdf(source, req));
  assert.deepEqual(a, d);
});
