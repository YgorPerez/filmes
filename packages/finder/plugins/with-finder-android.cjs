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
  withMainActivity,
  withProjectBuildGradle,
} = require('expo/config-plugins')

// Google's mirror of Maven Central comes first: repo.maven.apache.org answers
// 429 to GitHub's shared runner IPs. Maven Central stays as the fallback.
const MIRROR =
  "maven { url 'https://maven-central.storage-download.googleapis.com/maven2/' }"

const GRADLE_PROPERTIES = {
  'org.gradle.jvmargs': '-Xmx3g -XX:MaxMetaspaceSize=1g',
  // The APK carries ARM; -PfinderEmulator builds for x86_64 (EMULATOR below).
  reactNativeArchitectures: 'armeabi-v7a,arm64-v8a',
  // As before Expo: no R8 over Media3's and the FFmpeg decoder's reflection.
  'android.enableMinifyInReleaseBuilds': 'false',
  // No GIF or WebP decoders: the artwork is JPEG and PNG.
  'expo.gif.enabled': 'false',
  'expo.webp.enabled': 'false',
}

// An emulator build (-PfinderEmulator) builds every native library for
// x86_64, the ABI its APK lists: with ARM ones only, libworklets.so was
// missing and the app crashed at launch (#2788). Libraries read the
// architectures through project.property, which the extra property wins.
const EMULATOR = `if (hasProperty('finderEmulator')) {
    allprojects { ext.reactNativeArchitectures = 'x86_64' }
}`

// The shelves' posters on the TV are expo-image's (#3480), and its Glide module
// keeps up to 250 MB of them on disk. Glide takes one such module in the app,
// by a class its processor writes: PosterGlide.kt's, under the app's own
// limit. So the processor stays out of expo-image, which is built from its
// source for it (`buildFromSource` in package.json). Its own switch,
// `excludeAppGlideModule`, does nothing: it filters the Java source set, whose
// folders alone reach Kotlin and KSP.
const GLIDE = `project(':expo-image') {
    configurations.configureEach {
        if (name.startsWith('ksp')) exclude group: 'com.github.bumptech.glide', module: 'ksp'
    }
}`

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
    // Nor a new activity for the font or the display's size (#2885): React
    // Native re-lays the page out, and what she had open stays.
    activity.$['android:configChanges'] =
      'keyboard|keyboardHidden|orientation|screenSize|smallestScreenSize|screenLayout|fontScale|density|uiMode'
    delete activity.$['android:windowSoftInputMode']
    return config
  })
}

// The browser's return from her sign-in, before Expo is up (#3198): the module
// says why (`keepSignInReturn`). The Link da Casa comes the same way (#3206).
const NEW_INTENT = `
  override fun onNewIntent(intent: android.content.Intent) {
    keepSignInReturn(intent)
    keepHouseholdLink(intent)
    super.onNewIntent(intent)
  }
`

function withSignInReturn(config) {
  return withMainActivity(config, (config) => {
    const top = 'class MainActivity : ReactActivity() {\n'
    if (!config.modResults.contents.includes(top))
      throw new Error(`MainActivity.kt lacks ${top}`)
    if (!config.modResults.contents.includes(NEW_INTENT))
      config.modResults.contents = config.modResults.contents.replace(
        top,
        `${top}${NEW_INTENT}\n`,
      )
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
    // Before the root plugins, which have the app evaluated.
    const root = 'apply plugin: "expo-root-project"'
    for (const own of [EMULATOR, GLIDE]) {
      if (config.modResults.contents.includes(own)) continue
      if (!config.modResults.contents.includes(root))
        throw new Error(`android/build.gradle lacks ${root}`)
      config.modResults.contents = config.modResults.contents.replace(
        root,
        `${own}\n\n${root}`,
      )
    }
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

module.exports = (config) =>
  withGradle(withTheme(withSignInReturn(withManifest(config))))
