import { Directory, File, Paths } from 'expo-file-system';
import ReactNativeBlobUtil from 'react-native-blob-util';

/** 앱이 기억하는 PDF 한 건. 파일 자체는 앱 전용 폴더(documents/pdfs)에 복사해 둡니다. */
export type PdfEntry = {
  id: string;
  /** 화면에 보이는 이름. */
  name: string;
  /** 피커가 준 원본 이름. 예전 항목의 중복 판별에 씁니다. 예전 항목에는 없을 수 있습니다. */
  sourceName?: string;
  /** 가져온 원본 파일의 경로. 중복 판별에 씁니다. 예전 항목에는 없습니다. */
  sourcePath?: string;
  /** 사용자가 직접 정한 이름. 있으면 항상 이 이름을 씁니다. */
  customName?: string;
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
        // 사용자가 정한 이름이 있으면 그것을, 없으면 ID형 이름을 읽을 수 있는 이름으로 바꿔 보여줍니다.
        name: e.customName ?? (isReadableName(e.name) ? e.name : fallbackName(e.addedAt)),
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
 * 저장소에서 고른 PDF를 앱 폴더에 복사하고 목록에 넣습니다.
 * 같은 이름과 크기의 파일이 이미 있으면 새로 복사하지 않고 기존 항목을 돌려줍니다.
 */
type SourceInfo = { sourcePath: string; sourceName: string; size: number };

/**
 * 원본을 앱 폴더로 복사하고 목록에 넣습니다. 같은 경로·같은 크기면 새로 복사하지 않고 기존 항목을 돌려줍니다.
 * 경로 정보가 없는 예전 항목은 이름으로 비교합니다.
 */
async function addEntry(source: SourceInfo, copy: (target: File) => Promise<void>): Promise<PdfEntry> {
  const entries = await loadLibrary();
  const existing = entries.find(
    (e) =>
      e.size === source.size &&
      (e.sourcePath ? e.sourcePath === source.sourcePath : e.sourceName === source.sourceName),
  );
  if (existing) return existing;

  ensureStorage();
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const target = new File(pdfDir, `${id}.pdf`);
  try {
    await copy(target);
  } catch (e) {
    // 복사가 중간에 실패하면 불완전한 파일을 남기지 않습니다.
    if (target.exists) target.delete();
    throw e;
  }

  const now = Date.now();
  const entry: PdfEntry = {
    id,
    name: isReadableName(source.sourceName) ? source.sourceName : fallbackName(now),
    sourceName: source.sourceName,
    sourcePath: source.sourcePath,
    uri: target.uri,
    size: source.size,
    addedAt: now,
    lastOpenedAt: now,
    lastPage: 1,
    pageCount: null,
  };
  await saveLibrary([entry, ...entries]);
  return entry;
}

/**
 * 편집한 PDF를 새 항목으로 저장합니다. 원본은 그대로 둡니다.
 * 이름은 "원래 이름 (편집).pdf"입니다. 같은 이름이 있어도 항상 새 파일을 만듭니다.
 */
export async function saveEditedEntry(base: PdfEntry, bytes: Uint8Array): Promise<PdfEntry> {
  const entries = await loadLibrary();
  ensureStorage();
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const target = new File(pdfDir, `${id}.pdf`);
  target.create({ intermediates: true });
  await target.write(bytes);

  const now = Date.now();
  const stem = (base.customName ?? base.name).replace(/\.pdf$/i, '');
  const name = `${stem} (편집).pdf`;
  const entry: PdfEntry = {
    id,
    name,
    sourceName: name,
    uri: target.uri,
    size: bytes.byteLength,
    addedAt: now,
    lastOpenedAt: now,
    lastPage: 1,
    pageCount: null,
  };
  await saveLibrary([entry, ...entries]);
  return entry;
}

/** 저장소 탐색기에서 고른 파일(절대 경로)을 가져옵니다. */
export async function importPdf(source: { path: string; name: string; size: number }): Promise<PdfEntry> {
  return addEntry({ sourcePath: source.path, sourceName: source.name, size: source.size }, async (target) => {
    // ReactNativeBlobUtil은 file:// 를 뗀 절대 경로를 씁니다.
    await ReactNativeBlobUtil.fs.cp(source.path, decodeURI(target.uri).replace(/^file:\/\//, ''));
  });
}

/** 다른 앱이 "PDF로 열기"로 넘긴 content:// 또는 file:// 주소를 가져옵니다. */
export async function importPdfFromUri(uri: string): Promise<PdfEntry> {
  const src = new File(uri);
  return addEntry(
    { sourcePath: uri, sourceName: src.name || 'document.pdf', size: src.size ?? 0 },
    (target) => src.copy(target),
  );
}

export async function updateEntry(id: string, patch: Partial<Omit<PdfEntry, 'id' | 'uri'>>) {
  const entries = await loadLibrary();
  await saveLibrary(entries.map((e) => (e.id === id ? { ...e, ...patch } : e)));
}

/** 사용자가 정한 이름을 저장합니다. 빈 이름이면 자동 이름으로 되돌립니다. */
export async function renameEntry(id: string, name: string) {
  const trimmed = name.trim();
  await updateEntry(id, { customName: trimmed || undefined });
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
