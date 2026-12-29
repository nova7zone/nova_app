/**
 * pdf.js 기반 뷰어 화면(HTML)을 만듭니다. WebView에 그대로 넣어 씁니다.
 *
 * - lib: pdf.js 라이브러리(pdf.min.txt) 소스 텍스트
 * - worker: pdf.js 워커(pdf.worker.min.txt) 소스 텍스트
 *
 * 앱 쪽에서 호출하는 전역 함수:
 *   openPdf(base64, page)  PDF 데이터를 열고 해당 쪽으로 이동
 *   submitPassword(pw)     암호를 입력해 다시 열기 시도
 *   cancelPassword()       암호 입력을 취소(열기 중단)
 *   goToPage(page)         쪽 이동
 *
 * WebView가 앱에 보내는 메시지(JSON):
 *   { type: 'ready' }                  화면 준비 완료. 이때 앱이 openPdf를 호출합니다.
 *   { type: 'password', wrong }        암호가 필요함(wrong이면 입력한 암호가 틀림). 앱이 submitPassword/cancelPassword를 호출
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
  .page { background: #fff; position: relative; }
  canvas { display: block; max-width: 100%; }
  .hl-layer { position: absolute; left: 0; top: 0; right: 0; bottom: 0; pointer-events: none; }
  .hl { position: absolute; background: rgba(255, 230, 0, 0.4); }
  .hl.cur { background: rgba(255, 140, 0, 0.6); }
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
  // 쪽 번호 -> 하이라이트 사각형 목록. 좌표는 쪽 크기에 대한 비율(0~1)입니다.
  let pageHl = new Map();
  // 지금 선택된 검색 결과의 번호(results의 mi). 선택 전이면 -1.
  let currentIdx = -1;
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

  // 쪽 번호 -> 지금 진행 중인 그리기 작업의 표시. 비워졌거나 다시 시작된 작업의 늦은 결과를 걸러내는 데 씁니다.
  let renderTokens = new Map();
  // 쪽 번호 -> pdf.js 그리기 작업. 쪽을 비울 때 취소합니다.
  const renderTasks = new Map();

  async function renderPage(n) {
    if (rendered.has(n) || !doc) return;
    rendered.add(n);
    const token = {};
    renderTokens.set(n, token);
    const currentDoc = doc;
    // 쪽이 비워졌거나 다시 그리기가 시작됐거나 문서가 바뀌었으면 이 작업의 결과는 버립니다.
    const stale = () => renderTokens.get(n) !== token || currentDoc !== doc;
    try {
      const page = await currentDoc.getPage(n);
      if (stale()) return;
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
      const task = page.render({ canvasContext: canvas.getContext('2d'), viewport: vp });
      renderTasks.set(n, task);
      await task.promise;
      if (stale()) return;
      renderTasks.delete(n);
      paintPage(n);
    } catch (e) {
      // 그리기에 실패하면 표시를 지워서, 다음에 화면에 다시 들어올 때 다시 시도하게 합니다.
      // 비우면서 취소된 경우(stale)는 이미 정리되어 있으므로 건드리지 않습니다.
      if (!stale()) {
        rendered.delete(n);
        renderTokens.delete(n);
        renderTasks.delete(n);
        pageEls[n - 1]?.replaceChildren();
      }
    }
  }

  // 화면에서 멀어진 쪽의 그림(캔버스)을 비워 메모리를 아낍니다. 쪽 자리의 크기는 그대로 두어서
  // 스크롤 위치가 움직이지 않습니다. 다시 가까워지면 renderPage가 새로 그립니다.
  function unloadPage(n) {
    if (!rendered.has(n)) return;
    rendered.delete(n);
    renderTokens.delete(n);
    const task = renderTasks.get(n);
    if (task) task.cancel();
    renderTasks.delete(n);
    const el = pageEls[n - 1];
    if (el) el.replaceChildren();
  }

  // 쪽 위에 검색 하이라이트를 그립니다. 선택된 결과는 주황색으로 표시합니다.
  function paintPage(n) {
    const el = pageEls[n - 1];
    if (!el) return;
    el.querySelector('.hl-layer')?.remove();
    const rects = pageHl.get(n);
    if (!rects || !el.querySelector('canvas')) return;
    const layer = document.createElement('div');
    layer.className = 'hl-layer';
    for (const r of rects) {
      const d = document.createElement('div');
      d.className = r.mi === currentIdx ? 'hl cur' : 'hl';
      d.style.left = (r.x * 100) + '%';
      d.style.top = (r.y * 100) + '%';
      d.style.width = (r.w * 100) + '%';
      d.style.height = (r.h * 100) + '%';
      layer.appendChild(d);
    }
    el.appendChild(layer);
  }

  function repaintAll() {
    for (let n = 1; n <= pageEls.length; n++) paintPage(n);
  }

  const observer = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const n = Number(e.target.dataset.n);
      if (e.isIntersecting) renderPage(n);
      else unloadPage(n);
    }
  }, { rootMargin: '150% 0px' });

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

  // 암호가 걸린 PDF: pdf.js가 암호를 요구하면 앱에 알리고, 앱이 submitPassword로 입력값을 돌려줍니다.
  let loadingTask = null;
  let updatePassword = null;
  let passwordCancelled = false;

  window.submitPassword = (pw) => {
    if (updatePassword) updatePassword(pw);
  };

  window.cancelPassword = () => {
    passwordCancelled = true;
    if (loadingTask) loadingTask.destroy();
  };

  window.openPdf = async (b64, page) => {
    try {
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      passwordCancelled = false;
      loadingTask = pdfjs.getDocument({ data: bin });
      loadingTask.onPassword = (update, reason) => {
        updatePassword = update;
        // reason 1 = 암호 필요, 2 = 암호가 틀림
        post({ type: 'password', wrong: reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD });
      };
      doc = await loadingTask.promise;
      const first = await doc.getPage(1);
      scale = (window.innerWidth - 16) / first.getViewport({ scale: 1 }).width;
      const h = first.getViewport({ scale }).height;
      pagesEl.replaceChildren();
      rendered = new Set();
      renderTokens = new Map();
      renderTasks.clear();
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
      // 암호 입력을 취소해서 생긴 오류는 앱이 이미 알고 있으므로 따로 알리지 않습니다.
      if (passwordCancelled) return;
      post({ type: 'error', message: e.message || String(e) });
    }
  };

  window.goToPage = (n, instant) => {
    const el = pageEls[Math.max(0, Math.min(n, pageEls.length) - 1)];
    if (el) el.scrollIntoView({ behavior: instant ? 'auto' : 'smooth', block: 'start' });
    resultsEl.style.display = 'none';
  };

  // 검색 결과를 골라 해당 쪽으로 가고, 그 결과를 주황색으로 강조합니다.
  function selectResult(k) {
    const r = results[k];
    if (!r) return;
    currentIdx = r.mi;
    statusEl.textContent = (k + 1) + '/' + results.length;
    repaintAll();
    window.goToPage(r.page);
  }

  // hlRect:begin
  // 글자 조각의 일부(x0~x1, 기준선 y, 높이 h; PDF 좌표)를 쪽 크기에 대한 비율(0~1) 사각형으로 바꿉니다.
  // 좌표 변환은 뷰포트가 합니다. 뷰포트는 쪽의 회전(0, 90, 180, 270도)을 이미 반영하고 있어서
  // 회전된 쪽에서도 하이라이트가 글자 위에 놓입니다. 직접 H - y로 계산하면 회전된 쪽에서 어긋납니다.
  function hlRect(vp, x0, x1, y, h) {
    const r = vp.convertToViewportRectangle([x0, y, x1, y + h]);
    return {
      x: Math.min(r[0], r[2]) / vp.width,
      y: Math.min(r[1], r[3]) / vp.height,
      w: Math.abs(r[2] - r[0]) / vp.width,
      h: Math.abs(r[3] - r[1]) / vp.height,
    };
  }
  // hlRect:end

  // 검색을 시작할 때마다 올라갑니다. 진행 중인 앞선 검색을 알아보고 멈추는 데 씁니다.
  let searchSeq = 0;

  async function search(query) {
    if (!doc) return;
    // 검색마다 번호를 매겨서, 번호가 바뀌면 앞선 검색인 줄 압니다.
    const seq = ++searchSeq;
    const needle = query.trim().toLowerCase();
    results = [];
    pageHl = new Map();
    currentIdx = -1;
    resultsEl.style.display = 'block';
    resultsEl.innerHTML = '';
    if (!needle) {
      statusEl.textContent = '';
      resultsEl.style.display = 'none';
      repaintAll();
      return;
    }
    // 이 검색의 결과는 지역 변수에 모았다가, 끝까지 가서 번호가 같을 때만 반영합니다.
    const found = [];
    const foundHl = new Map();
    for (let i = 1; i <= doc.numPages; i++) {
      if (seq !== searchSeq) return;
      statusEl.textContent = i + '/' + doc.numPages;
      const pg = await doc.getPage(i);
      if (seq !== searchSeq) return;
      const vp1 = pg.getViewport({ scale: 1 });
      const tc = await pg.getTextContent();
      if (seq !== searchSeq) return;

      // 각 텍스트 조각이 전체 문자열의 어디에 있는지와 화면상 위치를 기록합니다.
      const items = [];
      let text = '';
      for (const it of tc.items) {
        items.push({ start: text.length, str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: it.height });
        text += it.str + (it.hasEOL ? '\\n' : '');
      }

      const lower = text.toLowerCase();
      let idx = lower.indexOf(needle);
      while (idx >= 0) {
        const mi = found.length;
        const end = idx + needle.length;
        for (const it of items) {
          const len = it.str.length;
          const s = Math.max(idx, it.start) - it.start;
          const e = Math.min(end, it.start + len) - it.start;
          if (len === 0 || e <= s) continue;
          // 글자 수에 비례해 폭을 나눠서, 일치한 글자 부분만 사각형으로 만듭니다.
          const x0 = it.x + it.w * (s / len);
          const x1 = it.x + it.w * (e / len);
          const rect = hlRect(vp1, x0, x1, it.y, it.h);
          rect.mi = mi;
          const list = foundHl.get(i) || [];
          list.push(rect);
          foundHl.set(i, list);
        }
        found.push({ page: i, mi, snip: text.slice(Math.max(0, idx - 25), end + 25).replace(/\\s+/g, ' ') });
        idx = lower.indexOf(needle, end);
      }
    }
    if (seq !== searchSeq) return;
    results = found;
    pageHl = foundHl;
    statusEl.textContent = results.length ? results.length + '건' : '없음';
    repaintAll();
    if (!results.length) {
      resultsEl.innerHTML = '<div class="res">검색 결과가 없습니다.</div>';
      return;
    }
    // 목록은 앞의 200건만 보여줍니다. 하이라이트는 전부 표시됩니다.
    results.slice(0, 200).forEach((r, k) => {
      const div = document.createElement('div');
      div.className = 'res';
      div.innerHTML = '<b>' + r.page + '쪽</b> · ' + escapeHtml(r.snip);
      div.onclick = () => selectResult(k);
      resultsEl.appendChild(div);
    });
  }

  function escapeHtml(s) {
    return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  document.getElementById('go').onclick = () => search(document.getElementById('q').value);
  document.getElementById('q').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') search(e.target.value);
  });
  document.getElementById('close').onclick = () => {
    // 검색 도중에 닫으면 그 검색을 멈춥니다. 멈춘 검색은 결과와 하이라이트를 다시 내보내지 않습니다.
    searchSeq++;
    resultsEl.style.display = 'none';
    statusEl.textContent = '';
    repaintAll();
  };
</script>
</body>
</html>`;
}
