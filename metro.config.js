const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// Ensure .cjs files (e.g. docx's dist/index.umd.cjs) are bundled as JS modules, not static assets.
config.resolver.assetExts = config.resolver.assetExts.filter((ext) => ext !== 'cjs');
if (!config.resolver.sourceExts.includes('cjs')) {
  config.resolver.sourceExts.push('cjs');
}

// Force single instances of React, renderers, and navigation/safe-area contexts
// so nested node_modules copies cannot trigger duplicate-renderer warnings.
const SINGLETON_PACKAGES = [
  'react',
  'react-dom',
  'react-native',
  'react-native-web',
  'react-native-safe-area-context',
  '@react-navigation/native',
  '@react-navigation/native-stack',
  '@react-navigation/elements',
];

config.resolver.extraNodeModules = {
  ...config.resolver.extraNodeModules,
  ...Object.fromEntries(
    SINGLETON_PACKAGES.map((pkg) => [pkg, path.resolve(__dirname, 'node_modules', pkg)])
  ),
};

const upstreamResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const isSingleton = SINGLETON_PACKAGES.some(
    (pkg) => moduleName === pkg || moduleName.startsWith(`${pkg}/`)
  );
  const nextContext = isSingleton
    ? { ...context, originModulePath: path.join(__dirname, 'index.js') }
    : context;

  if (upstreamResolveRequest) {
    return upstreamResolveRequest(nextContext, moduleName, platform);
  }
  return nextContext.resolveRequest(nextContext, moduleName, platform);
};

module.exports = config;
