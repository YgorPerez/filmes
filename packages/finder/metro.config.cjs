const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config')
const path = require('node:path')
module.exports = mergeConfig(getDefaultConfig(__dirname), {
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
      return context.resolveRequest(context, name, platform)
    },
  },
})
