import type { PDFDocumentProxy } from 'pdfjs-dist';

/**
 * 고른 쪽을 고해상도 이미지로 그려 Windows 인쇄 대화상자를 띄웁니다.
 * 화면용 캔버스보다 해상도를 높여서 인쇄 글자가 흐리지 않게 합니다.
 */
export async function printPages(doc: PDFDocumentProxy, pages: number[]): Promise<void> {
  if (pages.length === 0) throw new Error('인쇄할 쪽이 없습니다.');

  const PRINT_DPI = 200;
  const images: string[] = [];
  for (const n of pages) {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: PRINT_DPI / 72 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(vp.width);
    canvas.height = Math.floor(vp.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('인쇄 이미지를 만들지 못했습니다.');
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    images.push(canvas.toDataURL('image/jpeg', 0.92));
  }

  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    @page { margin: 0; }
    html, body { margin: 0; padding: 0; }
    img { display: block; width: 100%; height: auto; page-break-after: always; break-after: page; }
    img:last-child { page-break-after: auto; break-after: auto; }
  </style></head><body>${images.map((src) => `<img src="${src}">`).join('')}</body></html>`;

  const frame = document.createElement('iframe');
  frame.style.position = 'fixed';
  frame.style.right = '0';
  frame.style.bottom = '0';
  frame.style.width = '0';
  frame.style.height = '0';
  frame.style.border = '0';
  document.body.appendChild(frame);

  const fdoc = frame.contentDocument;
  const win = frame.contentWindow;
  if (!fdoc || !win) {
    frame.remove();
    throw new Error('인쇄 화면을 만들지 못했습니다.');
  }
  fdoc.open();
  fdoc.write(html);
  fdoc.close();

  // 이미지가 모두 그려진 뒤에 인쇄해야 빈 페이지가 나오지 않습니다.
  await Promise.all(Array.from(fdoc.images).map((img) => img.decode().catch(() => undefined)));
  win.focus();
  win.print();
  // 인쇄 대화상자가 닫힐 시간을 두고 정리합니다.
  setTimeout(() => frame.remove(), 60_000);
}
