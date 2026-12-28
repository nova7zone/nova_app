import { fetch as tauriFetch } from '@tauri-apps/plugin-http';

/** 이 Windows 앱의 버전. 릴리스할 때 tauri.conf.json과 같이 올립니다. */
export const APP_VERSION = '0.1.3';
export const APP_VERSION_CODE = 5;

/**
 * Drive에 올린 desktop version.json의 공유 주소.
 * 비어 있으면 업데이트 확인은 설정이 필요하다는 안내만 보여줍니다.
 */
export const VERSION_URL =
  'https://drive.google.com/uc?export=download&id=1XTaItZsycj0FfjR1rlcQ5ghp3VBRjCby';

export type RemoteVersion = {
  slug: string;
  versionName: string;
  versionCode: number | string;
  updatedAt?: string;
};

export type UpdateCheck =
  | { status: 'latest'; remote: RemoteVersion }
  | { status: 'available'; remote: RemoteVersion };

export async function checkForUpdate(): Promise<UpdateCheck> {
  if (!VERSION_URL) {
    throw new Error('업데이트 정보 주소가 아직 설정되지 않았습니다. update.ts의 VERSION_URL을 넣어 주세요.');
  }
  // 웹 화면의 fetch는 CORS에 막히므로 Tauri HTTP 플러그인으로 요청합니다.
  const res = await tauriFetch(VERSION_URL);
  if (!res.ok) throw new Error(`업데이트 정보를 받지 못했습니다 (HTTP ${res.status})`);
  const text = await res.text();
  let remote: RemoteVersion;
  try {
    remote = JSON.parse(text) as RemoteVersion;
  } catch {
    throw new Error('버전 정보를 읽을 수 없습니다. 파일이 "링크가 있는 모든 사용자"로 공유되어 있는지 확인하세요.');
  }
  return Number(remote.versionCode) > APP_VERSION_CODE
    ? { status: 'available', remote }
    : { status: 'latest', remote };
}
