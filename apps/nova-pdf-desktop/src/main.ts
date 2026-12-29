import './styles.css';
import './tabs.css';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { ask, message, open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';
import { openUrl } from '@tauri-apps/plugin-opener';

import {
  basename,
  findProtectedPath,
  formatDate,
  formatSize,
  loadRecent,
  removeRecent,
  samePath,
  touchRecent,
  updateRecent,
  type RecentItem,
} from './library';
import { editPdf, parsePageSpec } from './pdf-edit';
import { printPages } from './print';
import { APP_VERSION, checkForUpdate } from './update';
import { PasswordCancelledError, PdfViewer } from './viewer';

const app = document.getElementById('app') as HTMLDivElement;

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

// ---------- 탭 상태 ----------

type Tab = {
  id: number;
  path: string;
  name: string;
  bytes: Uint8Array;
  viewer: PdfViewer;
  pane: HTMLDivElement;
  tabEl: HTMLDivElement;
  page: number;
  /** 사용자가 탭을 닫았는지. 열기가 끝나기 전에 닫은 경우를 구분하는 데 씁니다. */
  closed: boolean;
};

/** 지금 떠 있는 암호 입력 창. 그 탭을 닫으면 함께 닫습니다. */
let pendingPassword: { tabId: number; dlg: HTMLDialogElement } | null = null;

const tabs: Tab[] = [];
/** null이면 "최근 파일" 탭이 활성입니다. */
let activeId: number | null = null;
let nextId = 1;

// 화면 뼈대는 한 번만 만들고, 탭을 열고 닫을 때 필요한 부분만 바꿉니다.
const tabStrip = h('div', { class: 'tabs' });
const homeTab = h('div', { class: 'tab home-tab' }, h('span', { class: 'tab-name' }, '최근 파일'));
const panes = h('div', { class: 'panes' });
const homePane = h('div', { class: 'pane home-pane' });
const printBtn = iconButton('인쇄', ICON_PRINT);
const editBtn = iconButton('편집', ICON_EDIT);
const menu = h('div', { class: 'menu' });

function activeTab(): Tab | null {
  return tabs.find((t) => t.id === activeId) ?? null;
}

function activate(id: number | null) {
  activeId = id;
  homeTab.classList.toggle('active', id === null);
  homePane.classList.toggle('hidden', id !== null);
  for (const t of tabs) {
    const on = t.id === id;
    t.tabEl.classList.toggle('active', on);
    t.pane.classList.toggle('hidden', !on);
  }
  const hasDoc = id !== null;
  printBtn.disabled = !hasDoc;
  editBtn.disabled = !hasDoc;
  if (id === null) renderHome();
  else tabs.find((t) => t.id === id)?.tabEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function closeTab(id: number) {
  const idx = tabs.findIndex((t) => t.id === id);
  if (idx < 0) return;
  const [tab] = tabs.splice(idx, 1);
  tab.closed = true;
  // 이 탭의 암호 창이 떠 있다면 닫아서 입력 대기를 끝냅니다. (취소로 처리됩니다)
  if (pendingPassword?.tabId === id) pendingPassword.dlg.close();
  tab.viewer.close();
  tab.pane.remove();
  tab.tabEl.remove();
  if (activeId === id) {
    // 오른쪽 탭, 없으면 왼쪽 탭, 그것도 없으면 최근 파일로 갑니다.
    const next = tabs[idx] ?? tabs[idx - 1] ?? null;
    activate(next ? next.id : null);
  }
}

function cycleTab(delta: number) {
  const order: (number | null)[] = [null, ...tabs.map((t) => t.id)];
  const cur = order.indexOf(activeId);
  activate(order[(cur + delta + order.length) % order.length]);
}

// ---------- 목록(최근 파일) 화면 ----------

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
  const list = h('ul', { class: 'list' });
  const items = loadRecent();
  if (items.length === 0) {
    list.append(h('li', { class: 'empty' }, '아직 연 파일이 없습니다. PDF 열기를 눌러 주세요.'));
  }
  for (const it of items) list.append(recentRow(it));
  homePane.replaceChildren(h('main', { class: 'home' }, h('h2', {}, '최근 파일'), list));
}

async function runUpdateCheck() {
  try {
    const r = await checkForUpdate();
    if (r.status === 'available') {
      const download = await ask(
        `새 버전이 있습니다.\n현재 ${APP_VERSION}, 최신 ${r.remote.versionName}\n\n설치 파일을 받으시겠습니까? (브라우저가 열립니다)`,
        { title: '업데이트', okLabel: '다운로드', cancelLabel: '나중에' },
      );
      if (download) await openUrl(r.remote.downloadUrl);
    } else {
      await message(`최신 버전입니다. (${APP_VERSION})`, { title: '업데이트' });
    }
  } catch (e) {
    await message(errText(e), { title: '업데이트 확인 실패', kind: 'error' });
  }
}

async function pickAndOpen() {
  const picked = await openDialog({
    multiple: true,
    directory: false,
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  // 여러 파일을 고르면 각각 탭으로 엽니다.
  const paths = Array.isArray(picked) ? picked : typeof picked === 'string' ? [picked] : [];
  for (const p of paths) await openPath(p);
}

/** 파일을 새 탭으로 엽니다. 이미 열려 있으면 그 탭으로 이동합니다. */
async function openPath(path: string) {
  const existing = tabs.find((t) => samePath(t.path, path));
  if (existing) {
    activate(existing.id);
    return;
  }
  try {
    const bytes = await readBytes(path);
    await openTab(path, bytes);
  } catch (e) {
    if (e instanceof PasswordCancelledError) return;
    await message(`${errText(e)}\n파일이 이동되었거나 삭제되었을 수 있습니다.`, {
      title: '파일을 열 수 없습니다',
      kind: 'error',
    });
  }
}

// ---------- 암호 입력 ----------

/** 암호를 묻는 창. 취소하면 null을 돌려줍니다. */
function askPassword(tabId: number, fileName: string, wrong: boolean): Promise<string | null> {
  return new Promise((resolve) => {
    const dlg = openDialogEl();
    pendingPassword = { tabId, dlg };
    const input = h('input', { type: 'password', placeholder: '암호', autocomplete: 'off' });
    const cancel = h('button', {}, '취소');
    const ok = h('button', { class: 'primary' }, '열기');
    let result: string | null = null;
    dlg.append(
      h('h3', {}, '암호가 필요합니다'),
      h('p', { class: 'muted' }, fileName),
      wrong ? h('p', { class: 'error' }, '암호가 맞지 않습니다. 다시 입력해 주세요.') : h('span'),
      input,
      h('div', { class: 'dlg-buttons' }, cancel, ok),
    );
    const submit = () => {
      result = input.value;
      dlg.close();
    };
    cancel.addEventListener('click', () => dlg.close());
    ok.addEventListener('click', submit);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submit();
    });
    // Esc로 닫거나 취소해도 close 이벤트에서 결과를 돌려줍니다.
    dlg.addEventListener('close', () => {
      if (pendingPassword?.dlg === dlg) pendingPassword = null;
      resolve(result);
    });
    dlg.showModal();
    input.focus();
  });
}

// ---------- 뷰어 탭 ----------

async function openTab(path: string, bytes: Uint8Array) {
  const item = touchRecent(path, bytes.byteLength);
  const id = nextId++;

  // ---- 탭 머리 ----
  const label = h('span', { class: 'tab-name', title: item.name }, item.name);
  const closeBtn = h('button', { class: 'tab-close', title: '탭 닫기 (Ctrl+W)', 'aria-label': '탭 닫기' }, '✕');
  const tabEl = h('div', { class: 'tab' }, label, closeBtn);
  tabEl.addEventListener('click', () => activate(id));
  // 가운데 버튼(휠 클릭)으로도 닫습니다.
  tabEl.addEventListener('auxclick', (e) => {
    if (e.button === 1) closeTab(id);
  });
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    closeTab(id);
  });

  // ---- 탭 내용: 검색·확대·쪽 이동 도구줄, 검색 결과, 쪽 목록 ----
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
  const pane = h('div', { class: 'pane hidden' }, toolbar, results, container);
  panes.append(pane);
  tabStrip.append(tabEl);

  const v = new PdfViewer(container);
  const tab: Tab = { id, path, name: item.name, bytes, viewer: v, pane, tabEl, page: item.lastPage, closed: false };
  tabs.push(tab);
  // 쪽 크기를 창 너비에 맞추려면 열기 전에 화면에 보여야 합니다.
  activate(id);

  v.onPageChange = (p, total) => {
    tab.page = p;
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

  const runSearch = async () => {
    const q = searchInput.value;
    if (!q.trim()) return;
    hitLabel.textContent = '검색 중…';
    const hits = await v.search(q, (done, total) => {
      hitLabel.textContent = `${done}/${total}쪽`;
    });
    // 검색 도중에 다시 검색했거나 지웠다면 이 검색은 멈춘 것입니다. 목록과 건수를 건드리지 않습니다.
    if (hits === null) return;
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
  prevBtn.addEventListener('click', () => v.goTo(tab.page - 1));
  nextBtn.addEventListener('click', () => v.goTo(tab.page + 1));
  pageInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') v.goTo(Number(pageInput.value));
  });

  try {
    await v.open(bytes, item.lastPage, (wrong) => askPassword(id, item.name, wrong));
  } catch (e) {
    if (e instanceof PasswordCancelledError) {
      // 사용자가 이미 탭을 닫았다면 기록은 그대로 둡니다. 암호 창에서 취소한 경우에만 정리합니다.
      if (!tab.closed) {
        closeTab(id);
        removeRecent(path);
      }
      throw e;
    }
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
  const tab = activeTab();
  const doc = tab?.viewer.doc;
  const total = tab?.viewer.pageCount ?? 0;
  if (!tab || !doc || total === 0) return;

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

async function openEditDialog() {
  const tab = activeTab();
  if (!tab) return;
  if (tab.viewer.encrypted) {
    await message('암호가 걸린 PDF는 편집할 수 없습니다. 암호를 해제한 파일로 다시 열어 주세요.', {
      title: '편집할 수 없습니다',
    });
    return;
  }

  const dlg = openDialogEl();
  const delInput = h('input', { placeholder: '예: 2, 5-7' });
  let insertBytes: Uint8Array | null = null;
  // 쪽을 가져온 파일의 경로. 저장할 때 이 파일을 덮어쓰지 않게 비교하는 데 씁니다.
  let insertPath: string | null = null;
  const insertLabel = h('span', { class: 'muted' }, '가져온 PDF 없음');
  const insertBtn = h('button', {}, '다른 PDF에서 쪽 추가…');
  const insertSpec = h('input', { placeholder: '가져올 쪽 (비우면 전체). 예: 1-3' });
  const cancel = h('button', {}, '취소');
  const save = h('button', { class: 'primary' }, '새 파일로 저장');

  insertBtn.addEventListener('click', async () => {
    const picked = await openDialog({ multiple: false, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (typeof picked === 'string') {
      insertBytes = await readBytes(picked);
      insertPath = picked;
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
      const out = await editPdf(tab.bytes, {
        deleteSpec: del,
        insert: insertBytes ? { bytes: insertBytes, spec: insertSpec.value, after: tab.page } : undefined,
      });
      const target = await saveDialog({
        defaultPath: `${tab.name.replace(/\.pdf$/i, '')} (편집).pdf`,
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
      });
      if (!target) return; // 저장을 취소한 경우

      // "원본은 그대로 둔다"는 약속을 지킵니다. 원본이나 쪽을 가져온 파일을 고르면 저장하지 않습니다.
      const blocked = findProtectedPath(target, [tab.path, insertPath]);
      if (blocked) {
        const what = samePath(blocked, tab.path) ? '원본 파일' : '쪽을 가져온 파일';
        await message(`${what}에는 저장할 수 없습니다.\n다른 이름을 골라 다시 저장해 주세요.`, {
          title: '저장하지 않았습니다',
        });
        return; // 편집 창은 그대로 두어, 바로 다시 저장할 수 있게 합니다.
      }

      await writeBytes(target, out);
      dlg.close();
      // 저장한 파일은 원본 탭을 그대로 두고 새 탭으로 엽니다.
      const same = tabs.find((t) => samePath(t.path, target));
      if (same) closeTab(same.id);
      await openTab(target, out);
    } catch (e) {
      await message(errText(e), { title: '저장하지 못했습니다', kind: 'error' });
    }
  });

  dlg.showModal();
}

// ---------- 화면 뼈대와 시작 ----------

function buildShell() {
  const mUpdate = h('button', {}, '업데이트 확인');
  const mAbout = h('button', {}, '프로그램 정보');
  menu.append(mUpdate, mAbout);
  menu.hidden = true;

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
  // 메뉴 밖을 누르면 닫습니다.
  document.addEventListener('click', (e) => {
    if (!menu.hidden && !menu.contains(e.target as Node) && e.target !== menuBtn) menu.hidden = true;
  });

  homeTab.addEventListener('click', () => activate(null));
  tabStrip.append(homeTab);

  const openBtn = h('button', { class: 'primary' }, 'PDF 열기');
  openBtn.addEventListener('click', () => void pickAndOpen());
  printBtn.addEventListener('click', () => openPrintDialog());
  editBtn.addEventListener('click', () => void openEditDialog());

  const top = h('header', { class: 'top' }, menuBtn, tabStrip, printBtn, editBtn, openBtn);
  panes.append(homePane);
  app.replaceChildren(top, menu, panes);

  // 단축키: Ctrl+W 탭 닫기, Ctrl+Tab(+Shift) 탭 이동, Ctrl + + / - / 0 확대·축소
  document.addEventListener('keydown', (e) => {
    if (!e.ctrlKey) return;
    // 암호·인쇄·편집 창이 떠 있는 동안에는 탭 단축키를 막습니다.
    if (document.querySelector('dialog[open]')) return;
    const tab = activeTab();
    if (e.key === 'w' || e.key === 'W') {
      if (tab) {
        e.preventDefault();
        closeTab(tab.id);
      }
    } else if (e.key === 'Tab') {
      e.preventDefault();
      cycleTab(e.shiftKey ? -1 : 1);
    } else if (tab && (e.key === '+' || e.key === '=')) {
      e.preventDefault();
      tab.viewer.zoomIn();
    } else if (tab && e.key === '-') {
      e.preventDefault();
      tab.viewer.zoomOut();
    } else if (tab && e.key === '0') {
      e.preventDefault();
      tab.viewer.zoomReset();
    }
  });
}

async function start() {
  buildShell();
  activate(null);

  // 이미 실행 중일 때 다른 PDF를 열면 Rust 쪽이 이 이벤트로 경로를 보내 줍니다.
  // 등록에 실패해도 처음 실행으로 넘어온 파일은 열려야 하므로 따로 감쌉니다.
  try {
    await listen<string>('open-file', (e) => void openPath(e.payload));
  } catch {
    // 이벤트를 못 받으면 두 번째로 연 파일만 탭으로 열리지 않습니다.
  }

  try {
    const launched = await invoke<string | null>('launch_file');
    if (launched) await openPath(launched);
  } catch {
    // 인자를 읽지 못해도 목록 화면은 그대로 씁니다.
  }
}

void start();
