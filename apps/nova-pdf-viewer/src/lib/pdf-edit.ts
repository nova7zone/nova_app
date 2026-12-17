import { PDFDocument } from 'pdf-lib';

/**
 * 쪽 범위 문자열을 1부터 시작하는 쪽 번호 목록으로 바꿉니다.
 * 예: "2, 5-7" → [2, 5, 6, 7]. 범위를 벗어나면 오류를 던집니다.
 */
export function parsePageSpec(spec: string, max: number): number[] {
  const out = new Set<number>();
  for (const raw of spec.split(',')) {
    const part = raw.trim();
    if (!part) continue;
    const m = part.match(/^(\d+)\s*(?:-\s*(\d+))?$/);
    if (!m) throw new Error(`쪽 범위를 알 수 없습니다: ${part}`);
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    if (a < 1 || b > max || a > b) throw new Error(`쪽 범위가 맞지 않습니다: ${part} (1~${max})`);
    for (let p = a; p <= b; p++) out.add(p);
  }
  return [...out].sort((x, y) => x - y);
}

export type EditRequest = {
  /** 지울 쪽 범위. 비어 있으면 지우지 않습니다. */
  deleteSpec: string;
  /** 다른 PDF에서 가져올 쪽. insert.after 뒤에 넣습니다. */
  insert?: { bytes: Uint8Array; spec: string; after: number };
};

/**
 * 원본 바이트에 요청한 변경을 적용하고 새 PDF 바이트를 돌려줍니다. 원본은 바꾸지 않습니다.
 * 추가는 원래 쪽 번호 기준으로 after 뒤에 넣고, 지우기는 원래 쪽 번호 기준으로 처리합니다.
 */
export async function editPdf(source: Uint8Array, req: EditRequest): Promise<Uint8Array> {
  const doc = await PDFDocument.load(source);
  const total = doc.getPageCount();

  let insertAt = total; // 추가하지 않으면 아래 계산에서 영향이 없도록 끝으로 둡니다.
  let insertedCount = 0;
  if (req.insert) {
    const other = await PDFDocument.load(req.insert.bytes);
    // 쪽 범위를 비우면 가져올 PDF의 전체 쪽을 넣습니다.
    const spec = req.insert.spec.trim() || `1-${other.getPageCount()}`;
    const pages = parsePageSpec(spec, other.getPageCount());
    const copied = await doc.copyPages(
      other,
      pages.map((p) => p - 1),
    );
    insertAt = Math.max(0, Math.min(req.insert.after, total));
    copied.forEach((page, i) => doc.insertPage(insertAt + i, page));
    insertedCount = copied.length;
  }

  // 원래 쪽 번호(1부터)를 지금 문서의 인덱스(0부터)로 바꿉니다. 추가된 쪽만큼 뒤로 밀립니다.
  const toIndex = (orig: number) => (orig - 1 < insertAt ? orig - 1 : orig - 1 + insertedCount);

  if (req.deleteSpec.trim()) {
    const dels = parsePageSpec(req.deleteSpec, total).map(toIndex).sort((a, b) => b - a);
    if (dels.length >= doc.getPageCount()) throw new Error('모든 쪽을 지울 수는 없습니다.');
    for (const i of dels) doc.removePage(i);
  }

  if (doc.getPageCount() === 0) throw new Error('저장할 쪽이 없습니다.');
  return doc.save();
}
