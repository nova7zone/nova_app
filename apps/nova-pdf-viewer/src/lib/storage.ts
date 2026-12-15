import * as IntentLauncher from 'expo-intent-launcher';
import ReactNativeBlobUtil from 'react-native-blob-util';

/** 내장 저장소 최상위 경로. */
export const ROOT_PATH = '/storage/emulated/0';

export type StorageItem = {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  lastModified: number;
};

/** 파일 탐색기 시작 폴더. 다운로드 폴더에서 시작합니다. */
export const START_PATH = `${ROOT_PATH}/Download`;

/**
 * 폴더 안의 폴더와 PDF를 가져옵니다. 폴더가 먼저, 그다음 이름순입니다.
 * 모든 파일 접근 권한이 없으면 목록이 비거나 오류가 납니다.
 */
export async function listFolder(path: string): Promise<StorageItem[]> {
  const stats = await ReactNativeBlobUtil.fs.ls(path, { stats: true });
  return stats
    .map((s) => ({
      name: s.filename,
      path: s.path,
      isDirectory: s.type === 'directory',
      size: s.size,
      lastModified: s.lastModified,
    }))
    .filter((item) => item.isDirectory || /\.pdf$/i.test(item.name))
    .sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return a.name.localeCompare(b.name, 'ko');
    });
}

/** 상위 폴더 경로. 최상위(ROOT_PATH)에서는 null입니다. */
export function parentOf(path: string): string | null {
  if (path === ROOT_PATH || !path.startsWith(ROOT_PATH)) return null;
  const idx = path.lastIndexOf('/');
  return idx <= ROOT_PATH.length ? ROOT_PATH : path.slice(0, idx);
}

/**
 * 이 앱의 "모든 파일 접근" 설정 화면을 엽니다.
 * 앱은 data(package:<앱 패키지>)로 지정해야 해당 앱의 설정 화면이 열립니다.
 */
export async function openAllFilesSettings(applicationId: string) {
  await IntentLauncher.startActivityAsync('android.settings.MANAGE_APP_ALL_FILES_ACCESS_PERMISSION', {
    data: `package:${applicationId}`,
  });
}
