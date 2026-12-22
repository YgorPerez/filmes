const { getDefaultConfig } = require('expo/metro-config')
const { withUniwindConfig } = require('uniwind/metro')

// Expo's Metro (#2754), which finds the workspace root and pnpm's links.
const config = getDefaultConfig(__dirname)
config.maxWorkers = 2
// React Native's own Metro inlined requires, so a module loads on first use.
// Some build Intl objects Hermes lacks (subtitles.ts) when they load.
config.transformer.getTransformOptions = async () => ({
  transform: { experimentalImportSupport: false, inlineRequires: true },
})
// The site's Tailwind classes on the phone and the TV (#2150, ADR 0016),
// with `tv:` variants on Android TV.
module.exports = withUniwindConfig(config, {
  cssEntryFile: './global.css',
  dtsFile: './uniwind-types.d.ts',
  isTV: true,
})
