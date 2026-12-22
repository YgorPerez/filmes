// What the Finder's local module cannot say for the generated app (#2754):
// the application's icon, theme and network security, MainActivity as it
// was, Gradle's memory and ABIs, the Maven Central mirror, and the app's own
// Gradle settings in finder-app.gradle.
const {
  AndroidConfig,
  withAndroidManifest,
  withAndroidStyles,
  withAppBuildGradle,
  withGradleProperties,
  withProjectBuildGradle,
} = require('expo/config-plugins')

// Google's mirror of Maven Central comes first: repo.maven.apache.org answers
// 429 to GitHub's shared runner IPs. Maven Central stays as the fallback.
const MIRROR =
  "maven { url 'https://maven-central.storage-download.googleapis.com/maven2/' }"

const GRADLE_PROPERTIES = {
  'org.gradle.jvmargs': '-Xmx3g -XX:MaxMetaspaceSize=1g',
  // The APK carries ARM; an emulator build adds -PreactNativeArchitectures=x86_64.
  reactNativeArchitectures: 'armeabi-v7a,arm64-v8a',
  // As before Expo: no R8 over Media3's and the FFmpeg decoder's reflection.
  'android.enableMinifyInReleaseBuilds': 'false',
  // No GIF or WebP decoders: the artwork is JPEG and PNG.
  'expo.gif.enabled': 'false',
  'expo.webp.enabled': 'false',
}

function withManifest(config) {
  return withAndroidManifest(config, (config) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(
      config.modResults,
    )
    Object.assign(application.$, {
      'android:networkSecurityConfig': '${networkSecurity}',
      'android:allowBackup': 'false',
      'android:icon': '@drawable/finder_icon',
      'android:roundIcon': '@drawable/finder_icon',
      'android:banner': '@drawable/finder_banner',
    })
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(
      config.modResults,
    )
    // No splash theme and no resize for the keyboard: the activity as it was.
    activity.$['android:theme'] = '@style/AppTheme'
    activity.$['android:configChanges'] =
      'keyboard|keyboardHidden|orientation|screenSize|uiMode'
    delete activity.$['android:windowSoftInputMode']
    return config
  })
}

function withTheme(config) {
  return withAndroidStyles(config, (config) => {
    const theme = config.modResults.resources.style?.find(
      (style) => style.$.name === 'AppTheme',
    )
    // Dark, as Theme.AppCompat.NoActionBar was: the player and its dialogs
    // inherit it.
    if (theme) theme.$.parent = 'Theme.AppCompat.NoActionBar'
    return config
  })
}

function withGradle(config) {
  config = withGradleProperties(config, (config) => {
    for (const [key, value] of Object.entries(GRADLE_PROPERTIES)) {
      const found = config.modResults.find(
        (item) => item.type === 'property' && item.key === key,
      )
      if (found) found.value = value
      else config.modResults.push({ type: 'property', key, value })
    }
    return config
  })
  config = withProjectBuildGradle(config, (config) => {
    if (!config.modResults.contents.includes(MIRROR))
      config.modResults.contents = config.modResults.contents.replace(
        /mavenCentral\(\)/g,
        `${MIRROR}\n    mavenCentral()`,
      )
    return config
  })
  return withAppBuildGradle(config, (config) => {
    const line =
      "apply from: new File(projectDir, '../../plugins/finder-app.gradle')"
    if (!config.modResults.contents.includes(line))
      config.modResults.contents += `\n${line}\n`
    return config
  })
}

module.exports = (config) => withGradle(withTheme(withManifest(config)))
