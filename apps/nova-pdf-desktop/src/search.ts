import type { PDFDocumentProxy } from 'pdfjs-dist';

// 확장자(.ts)를 붙여야 Node에서 이 모듈을 바로 불러와 시험할 수 있습니다. Vite는 그대로 처리합니다.
import { highlightRect } from './highlight.ts';

/** 하이라이트 사각형. 좌표는 쪽 크기에 대한 비율(0~1)이라 화면 크기가 바뀌어도 맞습니다. */
export type Rect = { x: number; y: number; w: number; h: number; mi: number };

export type SearchHit = { page: number; mi: number; snip: string };

type TextItemLike = { str: string; hasEOL: boolean; transform: number[]; width: number; height: number };

export type SearchResult = { hits: SearchHit[]; hl: Map<number, Rect[]> };

/**
 * 문서 전체에서 needle(소문자로 맞춘 검색어)이 들어간 곳을 모두 찾습니다. 화면과 무관해서 Node에서도 시험할 수 있습니다.
 *
 * isCurrent는 이 검색이 아직 유효한지 알려 주는 함수입니다. 쪽마다 기다릴 때마다 확인하고,
 * false가 되면(검색을 다시 시작했거나 지웠거나 문서를 닫음) 아무것도 돌려주지 않고 null로 끝냅니다.
 * 결과는 지역 변수에 모아서 돌려주므로, 멈춘 검색이 공용 상태를 건드리는 일이 없습니다.
 */
export async function searchDocument(
  doc: PDFDocumentProxy,
  needle: string,
  isCurrent: () => boolean,
  onProgress?: (done: number, total: number) => void,
): Promise<SearchResult | null> {
  const hits: SearchHit[] = [];
  const hl = new Map<number, Rect[]>();

  for (let i = 1; i <= doc.numPages; i++) {
    if (!isCurrent()) return null;
    onProgress?.(i, doc.numPages);
    const pg = await doc.getPage(i);
    if (!isCurrent()) return null;
    const vp1 = pg.getViewport({ scale: 1 });
    const tc = await pg.getTextContent();
    if (!isCurrent()) return null;

    // 각 텍스트 조각이 전체 문자열의 어디에 있는지와 화면상 위치를 기록합니다.
    const items: { start: number; item: TextItemLike }[] = [];
    let text = '';
    for (const raw of tc.items) {
      if (!('str' in raw)) continue;
      const item = raw as unknown as TextItemLike;
      items.push({ start: text.length, item });
      text += item.str + (item.hasEOL ? '\n' : '');
    }

    const lower = text.toLowerCase();
    let idx = lower.indexOf(needle);
    while (idx >= 0) {
      const mi = hits.length;
      const end = idx + needle.length;
      for (const { start, item } of items) {
        const len = item.str.length;
        const s = Math.max(idx, start) - start;
        const e = Math.min(end, start + len) - start;
        if (len === 0 || e <= s) continue;
        // 글자 수에 비례해 폭을 나눠, 일치한 글자 부분만 사각형으로 만듭니다.
        const x0 = item.transform[4] + item.width * (s / len);
        const x1 = item.transform[4] + item.width * (e / len);
        // 회전된 쪽에서도 맞도록 좌표 변환은 뷰포트에 맡깁니다.
        const rect: Rect = { ...highlightRect(vp1, x0, x1, item.transform[5], item.height), mi };
        const list = hl.get(i) ?? [];
        list.push(rect);
        hl.set(i, list);
      }
      hits.push({
        page: i,
        mi,
        snip: text.slice(Math.max(0, idx - 25), end + 25).replace(/\s+/g, ' '),
      });
      idx = lower.indexOf(needle, end);
    }
  }
  return isCurrent() ? { hits, hl } : null;
}
