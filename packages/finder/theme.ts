// The Finder's theme on the phone and the TV (#1949): the design system's
// tokens (`frontend/src/ui/ds/tokens.css`, DESIGN.md) in the dark room, where
// the Finder is always used. The web page gets the same values from the CSS;
// the React Native screens read this object, and the Kotlin playback chrome
// reads `res/values/finder_theme.xml`, which `themeResources` writes from it.
// theme.test.ts keeps the three equal to tokens.css.

const color = {
  canvas: '#130c10',
  raised: '#1d151a',
  sunken: '#2a1f25',
  lifted: '#46363f',
  fg: '#f6eff2',
  fg2: '#b9abb2',
  line: '#382a32',
  lineStrong: '#7e6d76',
  brand: '#d42855',
  onBrand: '#ffffff',
  brandInk: '#ff6f91',
  brandTint: '#3a1724',
  logoFront: '#a80f3a',
  logoFold: '#d42855',
  logoShade: '#130c10',
  mark: '#ffb547',
  onMark: '#130c10',
  markInk: '#ffb547',
  excluded: '#f6eff2',
  onExcluded: '#130c10',
  error: '#ff8a5c',
  ok: '#6fd39a',
  scrim: 'rgb(0 0 0 / 0.7)',
  swipeNo: '#ff7a6e',
  onSwipeNo: '#130c10',
  swipeYes: '#6fd39a',
  onSwipeYes: '#130c10',
  swipeLike: '#7fb2ff',
  onSwipeLike: '#130c10',
  swipeDislike: '#f59a3c',
  onSwipeDislike: '#130c10',
  subtitleWhite: '#ffffff',
  subtitleYellow: '#ffeb3b',
  subtitleCyan: '#4dd0e1',
  subtitleGreen: '#8bc34a',
  subtitleEdge: '#000000',
}

/** The native files of the one family: the web's variable Archivo, cut at
 * the weights the scale uses, condensed for titles as on the web. */
const font = {
  regular: 'archivo-latin-500',
  strong: 'archivo-latin-650',
  title: 'archivo-condensed-latin-800',
}

function type(size: number, lineHeight: number, weight: number) {
  return {
    fontSize: size,
    lineHeight: Math.round(size * lineHeight),
    fontFamily:
      weight >= 760 ? font.title : weight >= 580 ? font.strong : font.regular,
  }
}

const text = {
  display: type(34, 1.04, 800),
  titleL: type(26, 1.1, 760),
  titleM: type(20, 1.2, 700),
  titleS: type(16, 1.25, 650),
  bodyL: type(17, 1.5, 400),
  bodyM: type(15, 1.45, 400),
  controlM: type(15, 1.1, 620),
  controlS: type(14, 1.1, 580),
  caption: type(12.5, 1.3, 500),
  overline: type(11.5, 1.2, 650),
  displayWide: type(48, 1.02, 800),
}

const radius = { xs: 4, sm: 8, md: 12, lg: 20 }

export const theme = { color, font, text, radius }

const snake = (name: string) =>
  name.replace(/[A-Z]/g, (letter) => '_' + letter.toLowerCase())

/** A CSS colour as Android's `#AARRGGBB`. */
function androidColor(value: string) {
  const hex = (n: number) => n.toString(16).padStart(2, '0')
  const rgb = /^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/.exec(value)
  const argb = rgb
    ? hex(Math.round(Number(rgb[4]) * 255)) +
      [rgb[1], rgb[2], rgb[3]].map((n) => hex(Number(n))).join('')
    : 'ff' + value.slice(1)
  return ('#' + argb).toUpperCase()
}

/** `res/values/finder_theme.xml`: the theme for the Kotlin chrome. */
export function themeResources() {
  const lines = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<!-- Written by packages/finder/theme-resources.ts from theme.ts (#1949). -->',
    '<resources>',
    ...Object.entries(color).map(
      ([name, value]) =>
        `    <color name="finder_${snake(name)}">${androidColor(value)}</color>`,
    ),
    ...Object.entries(text).map(
      ([name, style]) =>
        `    <dimen name="finder_text_${snake(name)}">${style.fontSize}sp</dimen>`,
    ),
    ...Object.entries(radius).map(
      ([name, value]) =>
        `    <dimen name="finder_radius_${name}">${value}dp</dimen>`,
    ),
    '</resources>',
    '',
  ]
  return lines.join('\n')
}
