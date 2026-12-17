const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// pdf.js 파일은 .txt 자산으로 넣습니다. JS 모듈로 실행되지 않고 텍스트로만 읽힙니다.
config.resolver.assetExts.push('txt');

module.exports = config;
