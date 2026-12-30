import { fetch as tauriFetch } from '@tauri-apps/plugin-http';

/** 이 Windows 앱의 버전. 릴리스할 때 tauri.conf.json과 같이 올립니다. */
export const APP_VERSION = '0.1.5';
export const APP_VERSION_CODE = 7;

/**
 * GitHub 저장소의 버전 정보 파일. 저장소가 공개라서 로그인 없이 읽을 수 있습니다.
 * release 스크립트가 새 버전을 올릴 때 이 파일을 갱신합니다.
 */
export const VERSION_URL =
  'https://raw.githubusercontent.com/nova7zone/nova_app/main/versions/nova-pdf-desktop.json';

/** 다운로드 주소는 이 저장소의 릴리스 파일만 허용합니다. 버전 파일이 바뀌어도 다른 곳으로 보내지 않습니다. */
const DOWNLOAD_PREFIX = 'https://github.com/nova7zone/nova_app/releases/download/';

export type RemoteVersion = {
  slug: string;
  versionName: string;
  versionCode: number | string;
  /** 설치 파일 다운로드 주소. */
  downloadUrl: string;
  updatedAt?: string;
};

export type UpdateCheck =
  | { status: 'latest'; remote: RemoteVersion }
  | { status: 'available'; remote: RemoteVersion };

export async function checkForUpdate(): Promise<UpdateCheck> {
  // 웹 화면의 fetch는 CORS에 막히므로 Tauri HTTP 플러그인으로 요청합니다.
  // 주소 끝의 시각 값은 중간 캐시가 오래된 파일을 주지 않게 하기 위한 것입니다.
  const res = await tauriFetch(`${VERSION_URL}?t=${Date.now()}`);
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
  return Number(remote.versionCode) > APP_VERSION_CODE
    ? { status: 'available', remote }
    : { status: 'latest', remote };
}
