import './styles.css';
import { invoke } from '@tauri-apps/api/core';
import { message, open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';

import {
  basename,
  formatDate,
  formatSize,
  loadRecent,
  removeRecent,
  touchRecent,
  updateRecent,
  type RecentItem,
} from './library';
import { editPdf, parsePageSpec } from './pdf-edit';
import { printPages } from './print';
import { APP_VERSION, checkForUpdate } from './update';
import { PdfViewer } from './viewer';

const app = document.getElementById('app') as HTMLDivElement;

let viewer: PdfViewer | null = null;
let zoomKeyHandler: ((e: KeyboardEvent) => void) | null = null;
let currentName = '';
let currentBytes: Uint8Array | null = null;
let curPage = 1;

/** 태그와 속성, 자식을 받아 요소를 만듭니다. 파일 이름은 textContent로만 넣습니다. */
function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else node.setAttribute(k, v);
  }
  node.append(...children);
  return node;
}

// 고정된 SVG 문자열이라 사용자 입력이 섞이지 않습니다.
const ICON_PRINT =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><rect x="7" y="14" width="10" height="7"/></svg>';
const ICON_EDIT =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';

/** 아이콘만 보이는 버튼. 마우스를 올리면 이름이 툴팁으로 보입니다. */
function iconButton(label: string, svg: string): HTMLButtonElement {
  const b = h('button', { class: 'icon', title: label, 'aria-label': label });
  b.innerHTML = svg;
  return b;
}

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

async function readBytes(path: string): Promise<Uint8Array> {
  return new Uint8Array(await invoke<ArrayBuffer>('read_file', { path }));
}

async function writeBytes(path: string, bytes: Uint8Array): Promise<void> {
  await invoke('write_file', { path, bytes: Array.from(bytes) });
}

function teardown() {
  viewer?.close();
  viewer = null;
  currentBytes = null;
}

// ---------- 목록 화면 ----------

function recentRow(it: RecentItem): HTMLLIElement {
  const progress = it.pageCount ? ` · ${it.lastPage}/${it.pageCount}쪽` : '';
  const open = h(
    'button',
    { class: 'row-main' },
    h('span', { class: 'row-name' }, it.name),
    h('span', { class: 'row-meta' }, `${formatDate(it.lastOpenedAt)} · ${formatSize(it.size)}${progress}`),
  );
  open.addEventListener('click', () => void openPath(it.path));

  const remove = h('button', { class: 'row-del', title: '목록에서 지우기' }, '✕');
  remove.addEventListener('click', () => {
    removeRecent(it.path);
    renderHome();
  });
  return h('li', { class: 'row' }, open, remove);
}

function renderHome() {
  teardown();

  const menu = h('div', { class: 'menu' });
  menu.hidden = true;
  const mUpdate = h('button', {}, '업데이트 확인');
  const mAbout = h('button', {}, '프로그램 정보');
  menu.append(mUpdate, mAbout);

  const menuBtn = h('button', { class: 'icon', 'aria-label': '메뉴' }, '☰');
  menuBtn.addEventListener('click', () => {
    menu.hidden = !menu.hidden;
  });
  mUpdate.addEventListener('click', () => {
    menu.hidden = true;
    void runUpdateCheck();
  });
  mAbout.addEventListener('click', () => {
    menu.hidden = true;
    void message(
      `버전 ${APP_VERSION}\n\nPDF 뷰어. 원본 파일은 그대로 두고, 편집 결과는 새 파일로 저장합니다.`,
      { title: 'Nova PDF 정보' },
    );
  });

  const openBtn = h('button', { class: 'primary' }, 'PDF 열기');
  openBtn.addEventListener('click', () => void pickAndOpen());

  const top = h(
    'header',
    { class: 'top' },
    menuBtn,
    h('span', { class: 'title' }, 'Nova PDF'),
    h('span', { class: 'spacer' }),
    openBtn,
  );

  const list = h('ul', { class: 'list' });
  const items = loadRecent();
  if (items.length === 0) {
    list.append(h('li', { class: 'empty' }, '아직 연 파일이 없습니다. PDF 열기를 눌러 주세요.'));
  }
  for (const it of items) list.append(recentRow(it));

  app.replaceChildren(top, menu, h('main', { class: 'home' }, h('h2', {}, '최근 파일'), list));
}

async function runUpdateCheck() {
  try {
    const r = await checkForUpdate();
    if (r.status === 'available') {
      await message(`새 버전이 있습니다.\n현재 ${APP_VERSION}, 최신 ${r.remote.versionName}`, { title: '업데이트' });
    } else {
      await message(`최신 버전입니다. (${APP_VERSION})`, { title: '업데이트' });
    }
  } catch (e) {
    await message(errText(e), { title: '업데이트 확인 실패', kind: 'error' });
  }
}

async function pickAndOpen() {
  const picked = await openDialog({
    multiple: false,
    directory: false,
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (typeof picked === 'string') await openPath(picked);
}

async function openPath(path: string) {
  try {
    const bytes = await readBytes(path);
    await showViewer(path, bytes);
  } catch (e) {
    await message(`${errText(e)}\n파일이 이동되었거나 삭제되었을 수 있습니다.`, {
      title: '파일을 열 수 없습니다',
      kind: 'error',
    });
  }
}

// ---------- 뷰어 화면 ----------

async function showViewer(path: string, bytes: Uint8Array, startPage?: number) {
  const item = touchRecent(path, bytes.byteLength);
  teardown();
  currentName = item.name;
  currentBytes = bytes;
  curPage = startPage ?? item.lastPage;

  const back = h('button', { class: 'icon', title: '목록으로' }, '←');
  back.addEventListener('click', () => renderHome());
  const printBtn = iconButton('인쇄', ICON_PRINT);
  const editBtn = iconButton('편집', ICON_EDIT);
  const top = h(
    'header',
    { class: 'top' },
    back,
    h('span', { class: 'title', title: item.name }, item.name),
    h('span', { class: 'spacer' }),
    printBtn,
    editBtn,
  );

  const searchInput = h('input', { type: 'search', placeholder: '내용 검색', class: 'search' });
  const searchBtn = h('button', {}, '검색');
  const clearBtn = h('button', {}, '지우기');
  const hitLabel = h('span', { class: 'muted' });
  const prevBtn = h('button', {}, '◀');
  const nextBtn = h('button', {}, '▶');
  const pageInput = h('input', { type: 'number', min: '1', class: 'page-input' });
  const totalLabel = h('span', { class: 'muted' });
  const zoomOutBtn = h('button', { title: '축소 (Ctrl + -)', 'aria-label': '축소' }, '−');
  const zoomLabel = h('button', { class: 'zoom-label', title: '창 너비에 맞춤 (Ctrl + 0)' }, '100%');
  const zoomInBtn = h('button', { title: '확대 (Ctrl + +)', 'aria-label': '확대' }, '+');
  const toolbar = h(
    'div',
    { class: 'toolbar' },
    searchInput,
    searchBtn,
    clearBtn,
    hitLabel,
    h('span', { class: 'spacer' }),
    zoomOutBtn,
    zoomLabel,
    zoomInBtn,
    h('span', { class: 'sep' }),
    prevBtn,
    pageInput,
    totalLabel,
    nextBtn,
  );

  const results = h('ul', { class: 'results' });
  results.hidden = true;
  const container = h('div', { class: 'viewer' });
  app.replaceChildren(top, toolbar, results, container);

  const v = new PdfViewer(container);
  viewer = v;
  v.onPageChange = (p, total) => {
    curPage = p;
    pageInput.value = String(p);
    totalLabel.textContent = `/ ${total}`;
    updateRecent(path, { lastPage: p, pageCount: total });
  };

  v.onZoomChange = (z) => {
    zoomLabel.textContent = `${Math.round(z * 100)}%`;
  };
  zoomOutBtn.addEventListener('click', () => v.zoomOut());
  zoomInBtn.addEventListener('click', () => v.zoomIn());
  zoomLabel.addEventListener('click', () => v.zoomReset());

  // Ctrl + + / - / 0. 뷰어 화면이 떠 있는 동안에만 동작하도록 이전 핸들러는 지웁니다.
  if (zoomKeyHandler) document.removeEventListener('keydown', zoomKeyHandler);
  zoomKeyHandler = (e: KeyboardEvent) => {
    if (!e.ctrlKey || viewer !== v) return;
    if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      v.zoomIn();
    } else if (e.key === '-') {
      e.preventDefault();
      v.zoomOut();
    } else if (e.key === '0') {
      e.preventDefault();
      v.zoomReset();
    }
  };
  document.addEventListener('keydown', zoomKeyHandler);

  const runSearch = async () => {
    const q = searchInput.value;
    if (!q.trim()) return;
    hitLabel.textContent = '검색 중…';
    const hits = await v.search(q, (done, total) => {
      hitLabel.textContent = `${done}/${total}쪽`;
    });
    hitLabel.textContent = hits.length ? `${hits.length}건` : '없음';
    results.replaceChildren();
    results.hidden = hits.length === 0;
    hits.slice(0, 200).forEach((hit, k) => {
      const li = h(
        'li',
        {},
        h('button', { class: 'res' }, h('b', {}, `${hit.page}쪽`), ` · ${hit.snip}`),
      );
      li.querySelector('button')?.addEventListener('click', () => v.selectHit(k));
      results.append(li);
    });
  };
  searchBtn.addEventListener('click', () => void runSearch());
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void runSearch();
  });
  clearBtn.addEventListener('click', () => {
    searchInput.value = '';
    hitLabel.textContent = '';
    results.hidden = true;
    v.clearSearch();
  });

  prevBtn.addEventListener('click', () => v.goTo(curPage - 1));
  nextBtn.addEventListener('click', () => v.goTo(curPage + 1));
  pageInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') v.goTo(Number(pageInput.value));
  });

  printBtn.addEventListener('click', () => openPrintDialog());
  editBtn.addEventListener('click', () => openEditDialog());

  try {
    await v.open(bytes, curPage);
  } catch (e) {
    container.append(h('p', { class: 'muted' }, `PDF를 표시할 수 없습니다: ${errText(e)}`));
  }
}

// ---------- 인쇄 ----------

function openDialogEl(): HTMLDialogElement {
  const dlg = h('dialog', { class: 'dlg' });
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  return dlg;
}

function openPrintDialog() {
  const doc = viewer?.doc;
  const total = viewer?.pageCount ?? 0;
  if (!doc || total === 0) return;

  const dlg = openDialogEl();
  const input = h('input', { placeholder: `비우면 전체 (1~${total})` });
  const cancel = h('button', {}, '취소');
  const ok = h('button', { class: 'primary' }, '인쇄');
  dlg.append(
    h('h3', {}, '인쇄'),
    h('p', { class: 'muted' }, '쪽 범위를 적으세요. 예: 2, 5-7'),
    input,
    h('div', { class: 'dlg-buttons' }, cancel, ok),
  );
  cancel.addEventListener('click', () => dlg.close());
  ok.addEventListener('click', async () => {
    try {
      const pages = parsePageSpec(input.value.trim() || `1-${total}`, total);
      dlg.close();
      await printPages(doc, pages);
    } catch (e) {
      await message(errText(e), { title: '인쇄 실패', kind: 'error' });
    }
  });
  dlg.showModal();
}

// ---------- 편집 (새 파일로 저장) ----------

function openEditDialog() {
  const bytes = currentBytes;
  if (!bytes) return;

  const dlg = openDialogEl();
  const delInput = h('input', { placeholder: '예: 2, 5-7' });
  let insertBytes: Uint8Array | null = null;
  const insertLabel = h('span', { class: 'muted' }, '가져온 PDF 없음');
  const insertBtn = h('button', {}, '다른 PDF에서 쪽 추가…');
  const insertSpec = h('input', { placeholder: '가져올 쪽 (비우면 전체). 예: 1-3' });
  const cancel = h('button', {}, '취소');
  const save = h('button', { class: 'primary' }, '새 파일로 저장');

  insertBtn.addEventListener('click', async () => {
    const picked = await openDialog({ multiple: false, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (typeof picked === 'string') {
      insertBytes = await readBytes(picked);
      insertLabel.textContent = basename(picked);
    }
  });

  dlg.append(
    h('h3', {}, '페이지 편집'),
    h('p', { class: 'muted' }, '원본은 그대로 두고, 결과를 새 파일로 저장합니다.'),
    h('label', {}, '지울 쪽', delInput),
    h('div', { class: 'row-inline' }, insertBtn, insertLabel),
    h('label', {}, '가져올 쪽', insertSpec),
    h('div', { class: 'dlg-buttons' }, cancel, save),
  );
  cancel.addEventListener('click', () => dlg.close());

  save.addEventListener('click', async () => {
    const del = delInput.value.trim();
    if (!del && !insertBytes) {
      await message('지울 쪽을 적거나 가져올 PDF를 고르세요.', { title: '변경할 내용이 없습니다' });
      return;
    }
    try {
      const out = await editPdf(bytes, {
        deleteSpec: del,
        insert: insertBytes ? { bytes: insertBytes, spec: insertSpec.value, after: curPage } : undefined,
      });
      const target = await saveDialog({
        defaultPath: `${currentName.replace(/\.pdf$/i, '')} (편집).pdf`,
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
      });
      if (!target) return; // 저장을 취소한 경우
      await writeBytes(target, out);
      dlg.close();
      await showViewer(target, out);
    } catch (e) {
      await message(errText(e), { title: '저장하지 못했습니다', kind: 'error' });
    }
  });

  dlg.showModal();
}

// 탐색기에서 PDF로 열었다면 그 파일을 바로 엽니다. 아니면 목록 화면을 보여줍니다.
async function start() {
  renderHome();
  try {
    const launched = await invoke<string | null>('launch_file');
    if (launched) await openPath(launched);
  } catch {
    // 인자를 읽지 못해도 목록 화면은 그대로 씁니다.
  }
}

void start();
