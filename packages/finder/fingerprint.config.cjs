// What the runtime version ignores (`runtimeVersion: fingerprint` in
// app.config.ts): tests and scripts, which no APK carries. Hashing them, a new
// test cut the installed APKs off from the updates (#2867). The APK's build
// and `.github/workflows/app-update.yml` both read this file.
const { DEFAULT_SOURCE_SKIPS, SourceSkips } = require('expo/fingerprint')

/** @type {import('expo/fingerprint').Config} */
module.exports = {
  // These replace the defaults, so the defaults come along.
  sourceSkips: DEFAULT_SOURCE_SKIPS | SourceSkips.PackageJsonScriptsAll,
  ignorePaths: ['modules/*/android/src/test/**'],
}
