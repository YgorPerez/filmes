// The Finder app for phone and TV (#2754): `expo prebuild` writes android/
// from this, the plugins in plugins/ and the local modules in modules/.
import type { ExpoConfig } from 'expo/config'
import version from './app-version.json' with { type: 'json' }

const link = (host: string, path?: string) => ({
  action: 'VIEW',
  category: ['DEFAULT', 'BROWSABLE'],
  data: [{ scheme: 'finder', host, ...(path && { pathPrefix: path }) }],
})

const config: ExpoConfig = {
  name: 'Finder',
  slug: 'finder',
  version: version.name,
  platforms: ['android'],
  experiments: { reactCompiler: true },
  android: {
    package: 'cloud.temestudo.finder',
    versionCode: version.code,
    // The rest come from modules/finder-device's manifest.
    permissions: [],
    blockedPermissions: [
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.VIBRATE',
    ],
    intentFilters: [
      link('play', '/'),
      {
        ...link('participar'),
        data: [
          { scheme: 'finder', host: 'participar' },
          { scheme: 'finder', host: 'como-foi' },
        ],
      },
      // The browser hands the phone back after pairing (#2099).
      link('conectado'),
    ],
  },
  plugins: [
    // One APK for phone and TV: the leanback launcher, no touchscreen required.
    ['@react-native-tvos/config-tv', { isTV: true }],
    './plugins/with-finder-android.cjs',
  ],
}

export default config
