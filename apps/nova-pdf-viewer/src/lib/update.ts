import * as Application from 'expo-application';

/**
 * Drive의 nova-pdf-viewer/version.json 파일 ID.
 * 이 파일은 "링크가 있는 모든 사용자"에게 공유되어 있어야 앱이 읽을 수 있습니다.
 * 비어 있으면 업데이트 확인은 설정이 필요하다는 안내만 보여줍니다.
 */
export const VERSION_FILE_ID = '1gwzN7ZMX57IUjsFTY70_-BTzLp6hhqrN';

/** Drive의 nova-pdf-viewer/nova-pdf-viewer.apk 파일 ID (release.config.json과 같은 값). */
export const APK_FILE_ID = '1-hyivOsFm--PAUi5551dTB78xUGv_oGl';

export type RemoteVersion = {
  slug: string;
  versionName: string;
  versionCode: string;
  buildId?: string | null;
  updatedAt?: string;
};

export type UpdateCheck =
  | { status: 'latest'; installed: string; remote: RemoteVersion }
  | { status: 'available'; installed: string; remote: RemoteVersion };

export function installedVersion() {
  return {
    name: Application.nativeApplicationVersion ?? '?',
    code: Application.nativeBuildVersion ?? '0',
    packageName: Application.applicationId ?? '?',
  };
}

/** 설치 APK를 받을 수 있는 Drive 보기 링크. */
export function apkUrl() {
  return `https://drive.google.com/file/d/${APK_FILE_ID}/view`;
}

async function fetchRemoteVersion(): Promise<RemoteVersion> {
  if (!VERSION_FILE_ID) {
    throw new Error('업데이트 정보 주소가 아직 설정되지 않았습니다.\nlib/update.ts의 VERSION_FILE_ID를 넣어 주세요.');
  }
  const res = await fetch(`https://drive.google.com/uc?export=download&id=${VERSION_FILE_ID}`);
  if (!res.ok) throw new Error(`업데이트 정보를 받지 못했습니다 (HTTP ${res.status})`);
  // 공유가 안 된 파일이면 Drive가 JSON 대신 로그인 페이지(HTML)를 돌려줍니다.
  const text = await res.text();
  try {
    return JSON.parse(text) as RemoteVersion;
  } catch {
    throw new Error('버전 정보를 읽을 수 없습니다.\nDrive의 version.json이 "링크가 있는 모든 사용자"로 공유되어 있는지 확인하세요.');
  }
}

/** versionCode는 정수이므로 숫자로 비교합니다. */
function isNewer(remoteCode: string, installedCode: string) {
  return Number(remoteCode) > Number(installedCode);
}

export async function checkForUpdate(): Promise<UpdateCheck> {
  const local = installedVersion();
  const remote = await fetchRemoteVersion();
  const installed = `${local.name} (${local.code})`;
  return isNewer(remote.versionCode, local.code)
    ? { status: 'available', installed, remote }
    : { status: 'latest', installed, remote };
}
