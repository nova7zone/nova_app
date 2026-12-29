/** 최근 파일 한 건. PDF 원본은 그대로 두고 경로만 기억합니다. */
export type RecentItem = {
  path: string;
  name: string;
  size: number;
  lastPage: number;
  pageCount: number | null;
  lastOpenedAt: number;
};

const KEY = 'nova-pdf-desktop.recent';

export function loadRecent(): RecentItem[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as RecentItem[]) : [];
    return [...list].sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
  } catch {
    return [];
  }
}

function saveRecent(list: RecentItem[]) {
  localStorage.setItem(KEY, JSON.stringify(list));
}

/** Windows 경로는 대소문자와 구분자(\ 와 /)를 구분하지 않으므로, 같은 파일인지 비교할 때 맞춥니다. */
export function samePath(a: string, b: string): boolean {
  const norm = (p: string) => p.replace(/\//g, '\\').toLowerCase();
  return norm(a) === norm(b);
}

/**
 * 저장하려는 경로가 덮어쓰면 안 되는 파일(원본, 쪽 추가에 쓴 파일)과 같은지 찾습니다.
 * 같은 파일이 있으면 그 경로를, 없으면 null을 돌려줍니다. 대소문자와 구분자 차이는 무시합니다.
 */
export function findProtectedPath(target: string, protectedPaths: (string | null)[]): string | null {
  for (const p of protectedPaths) {
    if (p && samePath(p, target)) return p;
  }
  return null;
}

export function basename(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

/** 파일을 열 때 목록 맨 위로 올립니다. 같은 경로면 기존 기록(마지막 쪽)을 이어 씁니다. */
export function touchRecent(path: string, size: number): RecentItem {
  const list = loadRecent();
  const found = list.find((e) => samePath(e.path, path));
  const item: RecentItem = {
    path,
    name: basename(path),
    size,
    lastPage: found?.lastPage ?? 1,
    pageCount: found?.pageCount ?? null,
    lastOpenedAt: Date.now(),
  };
  saveRecent([item, ...list.filter((e) => !samePath(e.path, path))]);
  return item;
}

export function updateRecent(path: string, patch: Partial<RecentItem>) {
  saveRecent(loadRecent().map((e) => (samePath(e.path, path) ? { ...e, ...patch } : e)));
}

export function removeRecent(path: string) {
  saveRecent(loadRecent().filter((e) => !samePath(e.path, path)));
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function formatDate(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
