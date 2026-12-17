import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system/legacy';

// metro.config.js에서 .txt를 자산으로 등록했으므로 JS로 실행되지 않고 번들에 텍스트로 들어갑니다.
const libModule: number = require('../../assets/pdfjs/pdf.min.txt');
const workerModule: number = require('../../assets/pdfjs/pdf.worker.min.txt');

async function readAssetText(module: number): Promise<string> {
  const asset = Asset.fromModule(module);
  await asset.downloadAsync();
  if (!asset.localUri) throw new Error('pdf.js 파일을 찾지 못했습니다.');
  return FileSystem.readAsStringAsync(asset.localUri);
}

let cache: Promise<{ lib: string; worker: string }> | null = null;

/** pdf.js 라이브러리와 워커 소스를 한 번만 읽어 둡니다. 실패하면 다음 호출에서 다시 읽습니다. */
export function loadViewerSources() {
  if (!cache) {
    cache = Promise.all([readAssetText(libModule), readAssetText(workerModule)])
      .then(([lib, worker]) => ({ lib, worker }))
      .catch((e) => {
        cache = null;
        throw e;
      });
  }
  return cache;
}
