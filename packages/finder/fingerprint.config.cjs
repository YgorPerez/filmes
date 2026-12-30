// What the runtime version hashes (`runtimeVersion: fingerprint` in
// app.config.ts, #2867). An update reaches the APKs of its runtime version, so
// what an APK compiles or carries must move it, and nothing else may: a new
// test once cut the installed APKs off from the updates. The APK's build and
// `.github/workflows/app-update.yml` both read this file.
//
// Expo already hashes the packages and modules it links, the torrent engine's
// folder with its patches among them, `patches/` here and the config plugins'
// code. Left out on purpose: app-version.json, since a new version number alone
// takes the same updates, and LICENSE and NOTICE, which no code reads.
const { existsSync, readFileSync, readdirSync } = require('node:fs')
const path = require('node:path')
const { DEFAULT_SOURCE_SKIPS, SourceSkips } = require('expo/fingerprint')

const FONTS = '../../frontend/src/fonts'
const DRAWING = '../../frontend/scripts/finder-assets.ts'
const read = (file) => readFileSync(path.join(__dirname, file), 'utf8')

/** The site's icons that finder-assets.ts draws into the APK, and not the rest
 * of icons.tsx, which changes with the site. The script takes the first icon
 * of a name. */
function drawnIcons() {
  const drawing = read(DRAWING)
  return [
    ...read('../../frontend/src/ui/ds/icons.tsx').matchAll(
      /^ {2}(\w+): (?:\(\s*)?(?:<>([\s\S]*?)<\/>|(<path [^>]*\/>))/gm,
    ),
  ]
    .filter(
      ([, name], at, all) =>
        drawing.includes(`'${name}'`) &&
        all.findIndex((other) => other[1] === name) === at,
    )
    .map(([, name, paths, path]) => ({ name, paths: paths ?? path }))
}

const file = (filePath) => ({ type: 'file', filePath, reasons: ['native'] })
const dir = (filePath) => ({ type: 'dir', filePath, reasons: ['native'] })

/** @type {import('expo/fingerprint').Config} */
module.exports = {
  // These replace the defaults, so the defaults come along.
  sourceSkips:
    DEFAULT_SOURCE_SKIPS |
    SourceSkips.PackageJsonScriptsAll |
    SourceSkips.GitIgnore,
  ignorePaths: ['modules/*/android/src/test/**'],
  extraSources: [
    // What the config plugins apply by name, as finder-app.gradle.
    dir('plugins'),
    // The certificate the APK checks its updates with.
    dir('certs'),
    // What modules/finder-device/android/build.gradle reads from outside it.
    file('download-options.json'),
    file('language-flags.json'),
    file('seals.json'),
    file('player-timing.json'),
    file('search-reasons.json'),
    ...readdirSync(path.join(__dirname, FONTS))
      .filter((name) => /^archivo-.*\.ttf$/.test(name))
      .sort()
      .map((name) => file(`${FONTS}/${name}`)),
    file(DRAWING),
    file('player-drawable.ts'),
    file('../../frontend/public/brand/finder.svg'),
    dir('../../frontend/public/flags'),
    {
      type: 'contents',
      id: 'finderIcons',
      contents: JSON.stringify(drawnIcons()),
      reasons: ['native'],
    },
    // pnpm's patches, which keep a package's name and version.
    ...(existsSync(path.join(__dirname, '../../patches'))
      ? [dir('../../patches')]
      : []),
  ],
}
