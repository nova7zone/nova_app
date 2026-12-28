import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy } from 'pdfjs-dist';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/** 하이라이트 사각형. 좌표는 쪽 크기에 대한 비율(0~1)이라 화면 크기가 바뀌어도 맞습니다. */
type Rect = { x: number; y: number; w: number; h: number; mi: number };

export type SearchHit = { page: number; mi: number; snip: string };

type TextItemLike = { str: string; hasEOL: boolean; transform: number[]; width: number; height: number };

/** 암호 입력을 취소해서 PDF를 열지 못했을 때 던집니다. */
export class PasswordCancelledError extends Error {
  constructor() {
    super('암호 입력을 취소했습니다.');
    this.name = 'PasswordCancelledError';
  }
}

/** 스크롤되는 쪽 목록을 그리고, 검색 결과를 하이라이트합니다. */
export class PdfViewer {
  private cancelled = false;
  /** close()가 불릴 때마다 올라갑니다. 열기 도중에 닫혔는지 알아내는 데 씁니다. */
  private generation = 0;
  private loadingTask: ReturnType<typeof pdfjs.getDocument> | null = null;
  doc: PDFDocumentProxy | null = null;
  hits: SearchHit[] = [];
  onPageChange: ((page: number, total: number) => void) | null = null;

  /** 확대 비율이 바뀔 때 호출됩니다. 1 = 창 너비에 맞춘 크기(100%). */
  onZoomChange: ((zoom: number) => void) | null = null;

  static readonly MIN_ZOOM = 0.5;
  static readonly MAX_ZOOM = 3;
  /** 캔버스 한 장의 최대 픽셀 수. 확대해도 메모리가 폭주하지 않게 해상도를 낮춥니다. */
  private static readonly MAX_CANVAS_PIXELS = 16_000_000;

  private fitScale = 1;
  private zoom = 1;
  private pageEls: HTMLDivElement[] = [];
  /** 쪽별 원래 크기(배율 1). 쪽 크기가 달라도 확대 후 자리 높이를 맞추는 데 씁니다. */
  private dims = new Map<number, { w: number; h: number }>();
  private rendered = new Set<number>();
  private pageHl = new Map<number, Rect[]>();
  private currentIdx = -1;
  private observer: IntersectionObserver;
  private lastReported = 0;

  private get scale(): number {
    return this.fitScale * this.zoom;
  }

  get zoomLevel(): number {
    return this.zoom;
  }

  constructor(private container: HTMLElement) {
    this.observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const n = Number((e.target as HTMLElement).dataset.n);
          if (e.isIntersecting) void this.renderPage(n);
          else this.unloadPage(n);
        }
      },
      { root: container, rootMargin: '150% 0px' },
    );
    container.addEventListener('scroll', () => this.reportPage(), { passive: true });
    // Ctrl + 마우스 휠로 확대·축소합니다. 브라우저 기본 확대는 막습니다.
    container.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        this.setZoom(this.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
      },
      { passive: false },
    );
  }

  /** 암호가 필요했던 PDF인지. 이런 PDF는 편집(pdf-lib)을 할 수 없습니다. */
  encrypted = false;

  /**
   * PDF를 엽니다. 암호가 필요하면 askPassword를 호출해 입력을 받습니다.
   * askPassword가 null을 돌려주면(취소) PasswordCancelledError를 던집니다.
   */
  async open(
    bytes: Uint8Array,
    page = 1,
    askPassword?: (wrong: boolean) => Promise<string | null>,
  ): Promise<void> {
    this.close();
    this.encrypted = false;
    // 열기가 끝나기 전에 close()가 불리면 이 번호가 달라져서, 이후 단계를 멈춥니다.
    const gen = this.generation;
    // pdf.js는 넘겨받은 배열을 워커로 이동시켜 원본이 비워지므로, 복사본을 넘깁니다.
    const task = pdfjs.getDocument({ data: bytes.slice() });
    this.loadingTask = task;
    task.onPassword = (updatePassword: (password: string) => void, reason: number) => {
      this.encrypted = true;
      if (!askPassword) {
        void task.destroy();
        return;
      }
      // reason: 1 = 암호 필요, 2 = 암호가 틀림
      void askPassword(reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD).then((pw) => {
        if (pw === null) {
          this.cancelled = true;
          void task.destroy();
        } else {
          updatePassword(pw);
        }
      });
    };
    this.cancelled = false;
    let loaded: PDFDocumentProxy;
    try {
      loaded = await task.promise;
    } catch (e) {
      // 탭을 닫아서 취소된 경우와 암호 입력을 취소한 경우 모두 "취소"로 다룹니다.
      if (this.cancelled || gen !== this.generation) throw new PasswordCancelledError();
      throw e;
    }
    this.loadingTask = null;
    if (gen !== this.generation) {
      // 로딩 중에 닫혔다면 읽어 온 문서를 바로 버립니다.
      void loaded.destroy();
      throw new PasswordCancelledError();
    }
    this.doc = loaded;
    const first = await this.doc.getPage(1);
    const base = first.getViewport({ scale: 1 });
    this.dims.set(1, { w: base.width, h: base.height });
    // 창 너비에 맞춥니다. 쪽마다 크기가 달라도 그릴 때 실제 크기로 다시 잡습니다.
    this.fitScale = Math.max(0.2, (this.container.clientWidth - 32) / base.width);
    this.zoom = 1;
    this.onZoomChange?.(1);
    for (let i = 1; i <= this.doc.numPages; i++) {
      const el = document.createElement('div');
      el.className = 'pdf-page';
      el.dataset.n = String(i);
      this.container.appendChild(el);
      this.pageEls.push(el);
      this.sizePage(i);
      this.observer.observe(el);
    }
    this.goTo(page, true);
  }

  close() {
    this.generation++;
    // 아직 읽는 중이면 취소하고, 열려 있던 문서는 pdf.js 워커의 메모리까지 해제합니다.
    void this.loadingTask?.destroy();
    this.loadingTask = null;
    void this.doc?.destroy();
    this.observer.disconnect();
    this.container.replaceChildren();
    this.doc = null;
    this.pageEls = [];
    this.dims = new Map();
    this.rendered = new Set();
    this.pageHl = new Map();
    this.hits = [];
    this.currentIdx = -1;
    this.lastReported = 0;
  }

  /** 쪽 자리(빈 상자)의 크기를 현재 배율에 맞춥니다. 아직 모르는 쪽은 첫 쪽 크기를 씁니다. */
  private sizePage(n: number) {
    const d = this.dims.get(n) ?? this.dims.get(1);
    const el = this.pageEls[n - 1];
    if (!d || !el) return;
    el.style.width = `${d.w * this.scale}px`;
    el.style.height = `${d.h * this.scale}px`;
  }

  /** 화면에서 멀어진 쪽의 그림을 비워 메모리를 아낍니다. 자리 크기는 그대로 둡니다. */
  private unloadPage(n: number) {
    if (!this.rendered.has(n)) return;
    this.rendered.delete(n);
    this.pageEls[n - 1]?.replaceChildren();
  }

  /** 확대 비율을 바꿉니다(1 = 창 너비 맞춤). 보던 위치는 유지합니다. */
  setZoom(next: number) {
    if (!this.doc) return;
    const z = Math.min(PdfViewer.MAX_ZOOM, Math.max(PdfViewer.MIN_ZOOM, next));
    if (Math.abs(z - this.zoom) < 0.001) return;

    // 모든 쪽이 같은 비율로 커지므로, 스크롤 위치를 전체 높이에 대한 비율로 기억했다가 되돌립니다.
    const c = this.container;
    const ratio = c.scrollHeight > 0 ? c.scrollTop / c.scrollHeight : 0;

    this.zoom = z;
    this.rendered = new Set();
    this.pageEls.forEach((el, i) => {
      el.replaceChildren();
      this.sizePage(i + 1);
      // 다시 관찰해야 화면 안의 쪽이 새 배율로 다시 그려집니다.
      this.observer.unobserve(el);
      this.observer.observe(el);
    });
    c.scrollTop = ratio * c.scrollHeight;
    this.onZoomChange?.(z);
  }

  zoomIn() {
    this.setZoom(this.zoom * 1.25);
  }

  zoomOut() {
    this.setZoom(this.zoom / 1.25);
  }

  zoomReset() {
    this.setZoom(1);
  }

  get pageCount(): number {
    return this.pageEls.length;
  }

  goTo(n: number, instant = false) {
    const idx = Math.max(0, Math.min(n, this.pageEls.length) - 1);
    this.pageEls[idx]?.scrollIntoView({ behavior: instant ? 'auto' : 'smooth', block: 'start' });
  }

  private async renderPage(n: number) {
    if (!this.doc || this.rendered.has(n)) return;
    this.rendered.add(n);
    const scaleAtStart = this.scale;
    const page = await this.doc.getPage(n);
    const base = page.getViewport({ scale: 1 });
    this.dims.set(n, { w: base.width, h: base.height });

    // 화면 크기(CSS px). 확대해도 이 크기는 배율을 그대로 따릅니다.
    const cssW = base.width * scaleAtStart;
    const cssH = base.height * scaleAtStart;
    // 선명도를 위해 해상도를 높이되, 캔버스가 너무 커지면 낮춥니다.
    const dpr = Math.min(
      window.devicePixelRatio || 1,
      2,
      Math.sqrt(PdfViewer.MAX_CANVAS_PIXELS / (cssW * cssH)),
    );
    const vp = page.getViewport({ scale: scaleAtStart * dpr });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(vp.width));
    canvas.height = Math.max(1, Math.floor(vp.height));
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;

    // 그리는 동안 확대 비율이 바뀌었거나 쪽이 비워졌으면 이 결과는 버립니다.
    if (scaleAtStart !== this.scale || !this.rendered.has(n)) return;
    const holder = this.pageEls[n - 1];
    holder.style.width = `${cssW}px`;
    holder.style.height = `${cssH}px`;
    holder.replaceChildren(canvas);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    this.paintPage(n);
  }

  /** 쪽 위에 검색 하이라이트를 그립니다. 선택한 결과는 주황색입니다. */
  private paintPage(n: number) {
    const el = this.pageEls[n - 1];
    if (!el) return;
    el.querySelector('.hl-layer')?.remove();
    const rects = this.pageHl.get(n);
    if (!rects || !el.querySelector('canvas')) return;
    const layer = document.createElement('div');
    layer.className = 'hl-layer';
    for (const r of rects) {
      const d = document.createElement('div');
      d.className = r.mi === this.currentIdx ? 'hl cur' : 'hl';
      d.style.left = `${r.x * 100}%`;
      d.style.top = `${r.y * 100}%`;
      d.style.width = `${r.w * 100}%`;
      d.style.height = `${r.h * 100}%`;
      layer.appendChild(d);
    }
    el.appendChild(layer);
  }

  private repaintAll() {
    for (let n = 1; n <= this.pageEls.length; n++) this.paintPage(n);
  }

  clearSearch() {
    this.pageHl = new Map();
    this.hits = [];
    this.currentIdx = -1;
    this.repaintAll();
  }

  /** 검색어가 들어간 모든 곳을 찾아 하이라이트합니다. 결과 목록을 돌려줍니다. */
  async search(query: string, onProgress?: (done: number, total: number) => void): Promise<SearchHit[]> {
    const doc = this.doc;
    this.pageHl = new Map();
    this.hits = [];
    this.currentIdx = -1;
    const needle = query.trim().toLowerCase();
    if (!doc || !needle) {
      this.repaintAll();
      return [];
    }

    for (let i = 1; i <= doc.numPages; i++) {
      onProgress?.(i, doc.numPages);
      const pg = await doc.getPage(i);
      const vp1 = pg.getViewport({ scale: 1 });
      const W = vp1.width;
      const H = vp1.height;
      const tc = await pg.getTextContent();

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
        const mi = this.hits.length;
        const end = idx + needle.length;
        for (const { start, item } of items) {
          const len = item.str.length;
          const s = Math.max(idx, start) - start;
          const e = Math.min(end, start + len) - start;
          if (len === 0 || e <= s) continue;
          // 글자 수에 비례해 폭을 나눠, 일치한 글자 부분만 사각형으로 만듭니다.
          const x0 = item.transform[4] + item.width * (s / len);
          const x1 = item.transform[4] + item.width * (e / len);
          const rect: Rect = {
            x: x0 / W,
            y: (H - (item.transform[5] + item.height)) / H,
            w: (x1 - x0) / W,
            h: item.height / H,
            mi,
          };
          const list = this.pageHl.get(i) ?? [];
          list.push(rect);
          this.pageHl.set(i, list);
        }
        this.hits.push({
          page: i,
          mi,
          snip: text.slice(Math.max(0, idx - 25), end + 25).replace(/\s+/g, ' '),
        });
        idx = lower.indexOf(needle, end);
      }
    }
    this.repaintAll();
    return this.hits;
  }

  /** 검색 결과 하나를 골라 그 쪽으로 가고, 해당 결과를 강조합니다. */
  selectHit(k: number) {
    const hit = this.hits[k];
    if (!hit) return;
    this.currentIdx = hit.mi;
    this.repaintAll();
    this.goTo(hit.page);
  }

  private reportPage() {
    if (!this.doc) return;
    const mid = this.container.getBoundingClientRect().top + this.container.clientHeight / 3;
    let best = 1;
    let bestDist = Infinity;
    this.pageEls.forEach((el, i) => {
      const dist = Math.abs(el.getBoundingClientRect().top - mid);
      if (dist < bestDist) {
        bestDist = dist;
        best = i + 1;
      }
    });
    if (best !== this.lastReported) {
      this.lastReported = best;
      this.onPageChange?.(best, this.pageEls.length);
    }
  }
}
