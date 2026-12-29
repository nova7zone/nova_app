import * as Application from 'expo-application';

/**
 * GitHub 저장소의 버전 정보 파일. 저장소가 공개라서 로그인 없이 읽을 수 있습니다.
 * release 스크립트가 새 버전을 올릴 때 이 파일을 갱신합니다.
 */
export const VERSION_URL =
  'https://raw.githubusercontent.com/nova7zone/nova_app/main/versions/nova-pdf-viewer.json';

/** 다운로드 주소는 이 저장소의 릴리스 파일만 허용합니다. 버전 파일이 바뀌어도 다른 곳으로 보내지 않습니다. */
const DOWNLOAD_PREFIX = 'https://github.com/nova7zone/nova_app/releases/download/';

export type RemoteVersion = {
  slug: string;
  versionName: string;
  versionCode: number | string;
  /** 설치 파일(APK) 다운로드 주소. */
  downloadUrl: string;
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

async function fetchRemoteVersion(): Promise<RemoteVersion> {
  // 주소 끝의 시각 값은 중간 캐시가 오래된 파일을 주지 않게 하기 위한 것입니다.
  const res = await fetch(`${VERSION_URL}?t=${Date.now()}`);
  if (!res.ok) throw new Error(`업데이트 정보를 받지 못했습니다 (HTTP ${res.status})`);
  const text = await res.text();
  let remote: RemoteVersion;
  try {
    remote = JSON.parse(text) as RemoteVersion;
  } catch {
    throw new Error('버전 정보를 읽을 수 없습니다. 파일 형식이 올바르지 않습니다.');
  }
  if (typeof remote.downloadUrl !== 'string' || !remote.downloadUrl.startsWith(DOWNLOAD_PREFIX)) {
    throw new Error('버전 정보의 다운로드 주소가 올바르지 않습니다.');
  }
  return remote;
}

/** versionCode는 정수이므로 숫자로 비교합니다. */
function isNewer(remoteCode: number | string, installedCode: string) {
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
