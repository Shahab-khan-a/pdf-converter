const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// pdfjs-dist ships CommonJS worker files; let Metro resolve them as assets.
config.resolver.assetExts.push('cjs');

module.exports = config;
