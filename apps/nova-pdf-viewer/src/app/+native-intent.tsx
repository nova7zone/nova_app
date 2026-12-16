/**
 * 다른 앱에서 "PDF로 열기"를 누르면 content:// 또는 file:// 주소가 들어옵니다.
 * 그 주소를 가져오기 화면(/import)으로 보냅니다. 나머지 주소는 그대로 둡니다.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  const match = path.match(/(?:content|file):\/\/.+/);
  if (match) return `/import?uri=${encodeURIComponent(match[0])}`;
  return path;
}
