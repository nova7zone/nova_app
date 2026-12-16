const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// pdf.js 파일(.mjs)을 앱에 자산으로 넣어 WebView에서 읽을 수 있게 합니다.
config.resolver.assetExts.push('mjs');

module.exports = config;