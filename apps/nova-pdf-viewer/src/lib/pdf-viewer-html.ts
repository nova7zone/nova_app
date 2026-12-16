/**
 * pdf.js 기반 뷰어 화면(HTML)을 만듭니다. WebView에 그대로 넣어 씁니다.
 *
 * - lib: pdf.js 라이브러리(pdf.min.mjs) 소스 텍스트
 * - worker: pdf.js 워커(pdf.worker.min.mjs) 소스 텍스트
 *
 * 앱 쪽에서 호출하는 전역 함수:
 *   openPdf(base64, page)  PDF 데이터를 열고 해당 쪽으로 이동
 *   goToPage(page)         쪽 이동
 *
 * WebView가 앱에 보내는 메시지(JSON):
 *   { type: 'ready' }                  화면 준비 완료. 이때 앱이 openPdf를 호출합니다.
 *   { type: 'page', page, total }      현재 보고 있는 쪽
 *   { type: 'error', message }         PDF를 열지 못함
 */
export function buildViewerHtml(lib: string, worker: string): string {
  // 스크립트 안에 넣을 문자열을 안전하게 만듭니다. </script> 같은 문자열이 HTML을 끊지 않도록 합니다.
  const embed = (s: string) => JSON.stringify(s).replace(/<\//g, '<\\/');

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=5,user-scalable=yes" />
<style>
  html, body { margin: 0; height: 100%; background: #202124; color: #eee; font-family: sans-serif; }
  #bar { position: fixed; top: 0; left: 0; right: 0; z-index: 5; background: #111; padding: 6px;
         display: flex; gap: 6px; align-items: center; }
  #q { flex: 1; min-width: 0; padding: 8px; border-radius: 6px; border: 1px solid #444;
       background: #222; color: #eee; font-size: 16px; }
  button { padding: 8px 10px; border-radius: 6px; border: 0; background: #2e3135; color: #eee; font-size: 14px; }
  #status { font-size: 12px; color: #aaa; min-width: 56px; text-align: center; }
  #results { position: fixed; top: 52px; left: 0; right: 0; max-height: 45%; overflow: auto;
             background: #1c1c1e; z-index: 4; display: none; border-bottom: 1px solid #333; }
  .res { padding: 10px; border-bottom: 1px solid #333; font-size: 14px; }
  .res b { color: #8ab4f8; }
  #pages { padding: 56px 0 24px; display: flex; flex-direction: column; align-items: center; gap: 10px; }
  .page { background: #fff; }
  canvas { display: block; max-width: 100%; }
</style>
</head>
<body>
<div id="bar">
  <input id="q" type="search" placeholder="내용 검색" enterkeyhint="search" />
  <button id="go">검색</button>
  <span id="status"></span>
  <button id="close">닫기</button>
</div>
<div id="results"></div>
<div id="pages"></div>
<script type="module">
  const post = (o) => window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(o));
  const blobUrl = (src) => URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));

  let pdfjs = null;
  let doc = null;
  let scale = 1;
  let pageEls = [];
  let rendered = new Set();
  let results = [];
  const pagesEl = document.getElementById('pages');
  const resultsEl = document.getElementById('results');
  const statusEl = document.getElementById('status');

  try {
    pdfjs = await import(blobUrl(${embed(lib)}));
    pdfjs.GlobalWorkerOptions.workerSrc = blobUrl(${embed(worker)});
    post({ type: 'ready' });
  } catch (e) {
    post({ type: 'error', message: 'pdf.js를 불러오지 못했습니다: ' + e.message });
  }

  async function renderPage(n) {
    if (rendered.has(n) || !doc) return;
    rendered.add(n);
    const page = await doc.getPage(n);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vp = page.getViewport({ scale: scale * dpr });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(vp.width);
    canvas.height = Math.floor(vp.height);
    canvas.style.width = (vp.width / dpr) + 'px';
    canvas.style.height = (vp.height / dpr) + 'px';
    const holder = pageEls[n - 1];
    holder.style.width = (vp.width / dpr) + 'px';
    holder.style.height = (vp.height / dpr) + 'px';
    holder.replaceChildren(canvas);
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
  }

  const observer = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) renderPage(Number(e.target.dataset.n));
  }, { rootMargin: '300% 0px' });

  function currentPage() {
    let best = 1, bestDist = Infinity;
    const mid = window.innerHeight / 3;
    pageEls.forEach((el, i) => {
      const r = el.getBoundingClientRect();
      const dist = Math.abs(r.top - mid);
      if (dist < bestDist) { bestDist = dist; best = i + 1; }
    });
    return best;
  }

  let lastReported = 0;
  window.addEventListener('scroll', () => {
    const p = currentPage();
    if (p !== lastReported && doc) {
      lastReported = p;
      post({ type: 'page', page: p, total: doc.numPages });
    }
  }, { passive: true });

  window.openPdf = async (b64, page) => {
    try {
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      doc = await pdfjs.getDocument({ data: bin }).promise;
      const first = await doc.getPage(1);
      scale = (window.innerWidth - 16) / first.getViewport({ scale: 1 }).width;
      const h = first.getViewport({ scale }).height;
      pagesEl.replaceChildren();
      rendered = new Set();
      pageEls = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const el = document.createElement('div');
        el.className = 'page';
        el.dataset.n = i;
        el.style.height = h + 'px';
        el.style.width = (first.getViewport({ scale }).width) + 'px';
        pagesEl.appendChild(el);
        pageEls.push(el);
        observer.observe(el);
      }
      window.goToPage(page || 1, true);
    } catch (e) {
      post({ type: 'error', message: e.message || String(e) });
    }
  };

  window.goToPage = (n, instant) => {
    const el = pageEls[Math.max(0, Math.min(n, pageEls.length) - 1)];
    if (el) el.scrollIntoView({ behavior: instant ? 'auto' : 'smooth', block: 'start' });
    resultsEl.style.display = 'none';
  };

  async function search(query) {
    if (!doc) return;
    const needle = query.trim().toLowerCase();
    results = [];
    resultsEl.style.display = 'block';
    resultsEl.innerHTML = '';
    if (!needle) { statusEl.textContent = ''; resultsEl.style.display = 'none'; return; }
    for (let i = 1; i <= doc.numPages; i++) {
      statusEl.textContent = i + '/' + doc.numPages;
      const tc = await (await doc.getPage(i)).getTextContent();
      const text = tc.items.map((it) => it.str + (it.hasEOL ? '\\n' : '')).join('');
      const lower = text.toLowerCase();
      let idx = lower.indexOf(needle);
      let count = 0;
      while (idx >= 0 && count < 5) {
        results.push({ page: i, snip: text.slice(Math.max(0, idx - 25), idx + needle.length + 25).replace(/\\s+/g, ' ') });
        idx = lower.indexOf(needle, idx + needle.length);
        count++;
      }
    }
    statusEl.textContent = results.length ? results.length + '건' : '없음';
    if (!results.length) {
      resultsEl.innerHTML = '<div class="res">검색 결과가 없습니다.</div>';
      return;
    }
    for (const r of results) {
      const div = document.createElement('div');
      div.className = 'res';
      div.innerHTML = '<b>' + r.page + '쪽</b> · ' + escapeHtml(r.snip);
      div.onclick = () => window.goToPage(r.page);
      resultsEl.appendChild(div);
    }
  }

  function escapeHtml(s) {
    return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  document.getElementById('go').onclick = () => search(document.getElementById('q').value);
  document.getElementById('q').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') search(e.target.value);
  });
  document.getElementById('close').onclick = () => {
    resultsEl.style.display = 'none';
    statusEl.textContent = '';
  };
</script>
</body>
</html>`;
}
