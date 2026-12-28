import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy } from 'pdfjs-dist';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/** 하이라이트 사각형. 좌표는 쪽 크기에 대한 비율(0~1)이라 화면 크기가 바뀌어도 맞습니다. */
type Rect = { x: number; y: number; w: number; h: number; mi: number };

export type SearchHit = { page: number; mi: number; snip: string };

type TextItemLike = { str: string; hasEOL: boolean; transform: number[]; width: number; height: number };

/** 스크롤되는 쪽 목록을 그리고, 검색 결과를 하이라이트합니다. */
export class PdfViewer {
  doc: PDFDocumentProxy | null = null;
  hits: SearchHit[] = [];
  onPageChange: ((page: number, total: number) => void) | null = null;

  private scale = 1;
  private pageEls: HTMLDivElement[] = [];
  private rendered = new Set<number>();
  private pageHl = new Map<number, Rect[]>();
  private currentIdx = -1;
  private observer: IntersectionObserver;
  private lastReported = 0;

  constructor(private container: HTMLElement) {
    this.observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) void this.renderPage(Number((e.target as HTMLElement).dataset.n));
        }
      },
      { root: container, rootMargin: '300% 0px' },
    );
    container.addEventListener('scroll', () => this.reportPage(), { passive: true });
  }

  async open(bytes: Uint8Array, page = 1): Promise<void> {
    this.close();
    this.doc = await pdfjs.getDocument({ data: bytes }).promise;
    const first = await this.doc.getPage(1);
    const base = first.getViewport({ scale: 1 });
    // 창 너비에 맞춥니다. 쪽마다 크기가 달라도 그릴 때 실제 크기로 다시 잡습니다.
    this.scale = Math.max(0.2, (this.container.clientWidth - 32) / base.width);
    const w = base.width * this.scale;
    const h = base.height * this.scale;
    for (let i = 1; i <= this.doc.numPages; i++) {
      const el = document.createElement('div');
      el.className = 'pdf-page';
      el.dataset.n = String(i);
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
      this.container.appendChild(el);
      this.pageEls.push(el);
      this.observer.observe(el);
    }
    this.goTo(page, true);
  }

  close() {
    this.observer.disconnect();
    this.container.replaceChildren();
    this.doc = null;
    this.pageEls = [];
    this.rendered = new Set();
    this.pageHl = new Map();
    this.hits = [];
    this.currentIdx = -1;
    this.lastReported = 0;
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
    const page = await this.doc.getPage(n);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vp = page.getViewport({ scale: this.scale * dpr });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(vp.width);
    canvas.height = Math.floor(vp.height);
    canvas.style.width = `${vp.width / dpr}px`;
    canvas.style.height = `${vp.height / dpr}px`;
    const holder = this.pageEls[n - 1];
    holder.style.width = `${vp.width / dpr}px`;
    holder.style.height = `${vp.height / dpr}px`;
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
