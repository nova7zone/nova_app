/** pdf.js 뷰포트에서 쓰는 부분만 적은 모양. 테스트에서 실제 pdf.js 뷰포트를 그대로 넘길 수 있습니다. */
export type ViewportLike = {
  width: number;
  height: number;
  convertToViewportRectangle(rect: number[]): number[];
};

export type HighlightRect = { x: number; y: number; w: number; h: number };

/**
 * 글자 조각의 일부를 쪽 크기에 대한 비율(0~1) 사각형으로 바꿉니다.
 *
 * - x0, x1: 글자 조각 안에서 일치한 부분의 가로 범위 (PDF 좌표)
 * - y: 글자 기준선, h: 글자 높이 (PDF 좌표, 위쪽이 +)
 *
 * 좌표 변환은 뷰포트가 합니다. 뷰포트는 쪽의 회전(0·90·180·270도)을 이미 반영하고 있어서
 * 회전된 쪽에서도 하이라이트가 글자 위에 놓입니다. 직접 `H - y`로 계산하면 회전된 쪽에서 어긋납니다.
 */
export function highlightRect(vp: ViewportLike, x0: number, x1: number, y: number, h: number): HighlightRect {
  const [a, b, c, d] = vp.convertToViewportRectangle([x0, y, x1, y + h]);
  return {
    x: Math.min(a, c) / vp.width,
    y: Math.min(b, d) / vp.height,
    w: Math.abs(c - a) / vp.width,
    h: Math.abs(d - b) / vp.height,
  };
}
