import { Directory, File, Paths } from 'expo-file-system';

/** 앱이 기억하는 PDF 한 건. 파일 자체는 앱 전용 폴더(documents/pdfs)에 복사해 둡니다. */
export type PdfEntry = {
  id: string;
  /** 화면에 보이는 이름. */
  name: string;
  /** 피커가 준 원본 이름. 같은 파일 중복 판별에 씁니다. 예전 항목에는 없을 수 있습니다. */
  sourceName?: string;
  uri: string;
  size: number;
  addedAt: number;
  lastOpenedAt: number;
  lastPage: number;
  pageCount: number | null;
};

const pdfDir = new Directory(Paths.document, 'pdfs');
const indexFile = new File(Paths.document, 'library.json');

function ensureStorage() {
  if (!pdfDir.exists) pdfDir.create({ intermediates: true });
}

/**
 * 문서 제공자가 파일명 대신 내부 ID를 주는 경우(예: "msf:1000011175", "document:1000011175")가 있어
 * 그런 이름은 쓰지 않고 가져온 시각으로 이름을 만듭니다.
 */
export function isReadableName(raw: string) {
  return /\.pdf$/i.test(raw) && !raw.includes(':');
}

function fallbackName(addedAt: number) {
  return `문서 ${formatDate(addedAt)}.pdf`;
}

export async function loadLibrary(): Promise<PdfEntry[]> {
  if (!indexFile.exists) return [];
  try {
    const entries = JSON.parse(await indexFile.text()) as PdfEntry[];
    // 사용자가 저장공간을 정리해 파일이 사라진 경우 목록에서도 뺍니다.
    return entries
      .filter((e) => new File(e.uri).exists)
      .map((e) => ({
        ...e,
        sourceName: e.sourceName ?? e.name,
        // 예전에 저장된 ID형 이름도 목록에서는 읽을 수 있는 이름으로 보여줍니다.
        name: isReadableName(e.name) ? e.name : fallbackName(e.addedAt),
      }));
  } catch {
    return [];
  }
}

async function saveLibrary(entries: PdfEntry[]) {
  if (!indexFile.exists) indexFile.create({ intermediates: true });
  await indexFile.write(JSON.stringify(entries));
}

export function sortByRecent(entries: PdfEntry[]) {
  return [...entries].sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
}

export async function getEntry(id: string) {
  const entries = await loadLibrary();
  return entries.find((e) => e.id === id) ?? null;
}

/**
 * 시스템 파일 선택기로 PDF를 고르고 앱 폴더에 복사합니다.
 * 같은 이름과 크기의 파일이 이미 있으면 새로 복사하지 않고 기존 항목을 돌려줍니다.
 */
export async function pickAndImportPdf(): Promise<PdfEntry | null> {
  const picked = await File.pickFileAsync({ mimeTypes: 'application/pdf' });
  if (picked.canceled) return null;

  const source = picked.result;
  const sourceName = source.name || 'document.pdf';
  const size = source.size ?? 0;

  const entries = await loadLibrary();
  const existing = entries.find((e) => e.sourceName === sourceName && e.size === size);
  if (existing) return existing;

  ensureStorage();
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const target = new File(pdfDir, `${id}.pdf`);
  await source.copy(target);

  const now = Date.now();
  const entry: PdfEntry = {
    id,
    name: isReadableName(sourceName) ? sourceName : fallbackName(now),
    sourceName,
    uri: target.uri,
    size,
    addedAt: now,
    lastOpenedAt: now,
    lastPage: 1,
    pageCount: null,
  };
  await saveLibrary([entry, ...entries]);
  return entry;
}

export async function updateEntry(id: string, patch: Partial<Omit<PdfEntry, 'id' | 'uri'>>) {
  const entries = await loadLibrary();
  await saveLibrary(entries.map((e) => (e.id === id ? { ...e, ...patch } : e)));
}

export async function removeEntry(id: string) {
  const entries = await loadLibrary();
  const target = entries.find((e) => e.id === id);
  if (target) {
    const file = new File(target.uri);
    if (file.exists) file.delete();
  }
  await saveLibrary(entries.filter((e) => e.id !== id));
}

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function formatDate(ms: number) {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
