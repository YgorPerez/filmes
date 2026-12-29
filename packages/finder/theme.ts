// The Finder's theme on the phone and the TV (#1949): the design system's
// tokens (`frontend/src/ui/ds/tokens.css`, DESIGN.md) in both palettes. The values are not copied by hand:
// theme-resources.ts reads tokens.css and writes `theme.gen.ts`, which this
// file shapes for the native code, the uniwind theme, which gives the React
// Native screens the site's Tailwind classes (#2150, ADR 0016), and
// `res/values/finder_theme.xml` for the Kotlin playback chrome. theme.test.ts
// keeps the three equal to tokens.css.
import { tokens } from './theme.gen.ts'
import { SHADCN } from './shadcn-tokens.ts'

const camel = (name: string) =>
  name.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase())
const byCamelName = <T>(values: Record<string, T>) =>
  Object.fromEntries(
    Object.entries(values).map(([name, value]) => [camel(name), value]),
  )

type Camel<S extends string> = S extends `${infer Head}-${infer Tail}`
  ? `${Head}${Capitalize<Camel<Tail>>}`
  : S
type Tokens = typeof tokens
type ColorName = Camel<Extract<keyof Tokens['color'], string>>
type TextName = Camel<Extract<keyof Tokens['text'], string>>

export const light = byCamelName(tokens.light) as Record<ColorName, string>
/** The light room for uniwind's scoped variables: the tokens and the shadcn
 * names of the React Native Reusables (#2748). */
export const lightVariables = Object.fromEntries([
  ...Object.entries(tokens.light).map(([name, value]) => [
    '--color-' + name,
    value,
  ]),
  ...Object.entries(SHADCN).map(([name, token]) => [
    '--color-' + name,
    tokens.light[token],
  ]),
])
const color = byCamelName(tokens.color) as Record<ColorName, string>

/** The native files of the one family: the web's variable Archivo, cut at
 * the weights the scale uses (500, 650, and 800 condensed for titles, as on
 * the web), named by role in the APK (modules/finder-device/android/build.gradle). */
export const font = {
  regular: 'archivo-regular',
  strong: 'archivo-strong',
  title: 'archivo-title',
}

/** The file that draws a weight of the scale. */
export function familyFor(weight: number): keyof typeof font {
  return weight >= 760 ? 'title' : weight >= 580 ? 'strong' : 'regular'
}

type TextStyle = { fontSize: number; lineHeight: number; fontFamily: string }
const text = Object.fromEntries(
  Object.entries(tokens.text).map(([name, t]) => [
    camel(name),
    {
      fontSize: t.size,
      lineHeight: Math.round(t.size * t.lineHeight),
      fontFamily: font[familyFor(t.weight)],
    },
  ]),
) as Record<TextName, TextStyle>

const radius = tokens.radius
const spacing = byCamelName(tokens.spacing) as Record<
  Camel<Extract<keyof Tokens['spacing'], string>>,
  number
>

export const theme = { color, font, text, radius, spacing }

/** The dark room over the picture, `alpha` of it. */
export const dark = (alpha: number) =>
  theme.color.canvas +
  Math.round(alpha * 255)
    .toString(16)
    .padStart(2, '0')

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

/** Colours no Kotlin draws, the Pessoas', the age ratings' and the studio
 * logos': a line more in
 * the resources is native code, and an installed APK takes no update over the
 * air from another (#2757). Take a name out of here when Kotlin needs it. */
const WEB_ONLY = /^(?:on)?(?:person|classind)|^logo(?:Plate|Edge)/i

/** `res/values/finder_theme.xml`: the theme for the Kotlin chrome. */
export function themeResources() {
  const lines = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<!-- Written by packages/finder/theme-resources.ts from theme.ts (#1949). -->',
    '<resources>',
    ...Object.entries(color)
      .filter(([name]) => !WEB_ONLY.test(name))
      .map(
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
    ...Object.entries(spacing).map(
      ([name, value]) =>
        `    <dimen name="finder_space_${snake(name)}">${value}dp</dimen>`,
    ),
    '</resources>',
    '',
  ]
  return lines.join('\n')
}
