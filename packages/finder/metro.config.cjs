const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config')
const { withUniwindConfig } = require('uniwind/metro')
const path = require('node:path')
const config = mergeConfig(getDefaultConfig(__dirname), {
  watchFolders: [path.resolve(__dirname, '../../node_modules')],
  maxWorkers: 2,
  resolver: {
    resolveRequest(context, name, platform) {
      // RN's renderer requires the exact React build. The site has its own.
      if (name === 'react' || name.startsWith('react/'))
        return {
          type: 'sourceFile',
          filePath: require.resolve(name.replace(/^react/, 'native-react')),
        }
      // The path alias of components.json and tsconfig.json (#2748): the
      // React Native Reusables pieces import `@/cn` and `@/ui/text`.
      if (name.startsWith('@/'))
        return context.resolveRequest(
          context,
          path.join(__dirname, name.slice(2)),
          platform,
        )
      return context.resolveRequest(context, name, platform)
    },
  },
})
// The site's Tailwind classes on the phone and the TV (#2150, ADR 0016).
// uniwind wraps the whole config, the resolver above included.
module.exports = withUniwindConfig(config, {
  cssEntryFile: './global.css',
  dtsFile: './uniwind-types.d.ts',
})
