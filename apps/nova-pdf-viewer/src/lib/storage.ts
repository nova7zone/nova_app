import ReactNativeBlobUtil from 'react-native-blob-util';
import { Linking } from 'react-native';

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

/** 저장소 최상위 폴더가 보이면 모든 파일 접근 권한이 있는 것으로 봅니다. */
export async function hasAllFilesAccess(): Promise<boolean> {
  try {
    const names = await ReactNativeBlobUtil.fs.ls(ROOT_PATH);
    return names.length > 0;
  } catch {
    return false;
  }
}

/** 이 앱의 "모든 파일 접근" 설정 화면을 엽니다. */
export async function openAllFilesSettings(applicationId: string) {
  await Linking.sendIntent('android.settings.MANAGE_APP_ALL_FILES_ACCESS_PERMISSION', [
    { key: 'package', value: applicationId },
  ]);
}
