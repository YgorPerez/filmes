import { strict as assert } from 'node:assert'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { viewerTheme, viewingPath, viewingScreen } from './viewer-theme.ts'
import { light, theme, themeResources } from './theme.ts'
import {
  readTokens,
  shadcnWebTheme,
  tokensModule,
  uniwindTheme,
} from './theme-tokens.ts'
import { SHADCN } from './shadcn-tokens.ts'
import { lightVariables } from './theme.ts'
import { cn } from './cn.ts'
import { FACES_SHADE } from './faces-shade.ts'

const here = new URL('.', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, here), 'utf8')
const tokens = read('../../frontend/src/ui/ds/tokens.css')

/** The custom properties declared in one `{ … }` block of tokens.css. */
function declarations(block: string) {
  const values = new Map<string, string>()
  for (const [, name, value] of block.matchAll(/--([\w-]+):\s*([^;]+);/g))
    values.set(name!, value!.trim())
  return values
}
const camel = (name: string) =>
  name.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase())
const staticBlock = declarations(
  tokens.split('@theme static {')[1]!.split('\n}')[0]!,
)
const darkBlock = declarations(
  tokens.split('@variant theme-dark {')[1]!.split('}')[0]!,
)

await test('the quiet line under a face reads over a white picture (#3971)', () => {
  const channels = (hex: string) =>
    [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))
  const luminance = (rgb: number[]) => {
    const [r = 0, g = 0, b = 0] = rgb.map((channel) => {
      const c = channel / 255
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const ground = channels(theme.color.canvas).map(
    (room) => room * FACES_SHADE + 255 * (1 - FACES_SHADE),
  )
  const contrast =
    (luminance(channels(theme.color.fg2)) + 0.05) / (luminance(ground) + 0.05)
  assert.ok(contrast >= 4.5, String(contrast))
})

await test('the viewer returns from the catalog to her own palette', () => {
  assert.equal(light.canvas, '#f6f3f4')
  for (const system of ['light', 'dark'] as const) {
    for (const preference of ['light', 'dark', 'system'] as const) {
      const personal = preference === 'system' ? system : preference
      const journey = [
        '/voce',
        '/',
        '/explorar',
        '/filme/1',
        '/serie/2',
        '/sessoes',
      ]
      assert.deepEqual(
        journey.map(
          (path) => viewerTheme(viewingPath(path), preference) ?? system,
        ),
        [personal, 'dark', 'dark', 'dark', 'dark', personal],
      )
    }
  }
})

await test('phone loading, viewer changes, playback return and TV keep the active palette', () => {
  const journey = [
    { kind: 'start', shape: 'home' },
    { kind: 'shelf' },
    { kind: 'start', shape: 'list' },
    { kind: 'menu' },
    { kind: 'start', shape: 'film' },
    { kind: 'shelf' },
    { kind: 'facet' },
    { kind: 'you' },
  ]
  const palettes = (television: boolean, preference: 'dark' | 'light') =>
    journey.map((screen) =>
      viewerTheme(viewingScreen(television, screen), preference),
    )
  assert.deepEqual(palettes(false, 'light'), [
    'dark',
    'dark',
    'light',
    'light',
    'dark',
    'dark',
    'dark',
    'light',
  ])
  assert.deepEqual(
    palettes(false, 'dark'),
    journey.map(() => 'dark'),
  )
  assert.deepEqual(
    palettes(true, 'light'),
    journey.map(() => 'dark'),
  )
})

await test('the Finder palette is the web dark room, token for token', () => {
  const expected: Record<string, string> = {}
  for (const [name, value] of [...staticBlock, ...darkBlock])
    if (name.startsWith('color-')) expected[camel(name.slice(6))] = value
  assert.deepEqual(theme.color, expected)
  assert.equal(theme.color.canvas, '#130c10')
  assert.equal(theme.color.brand, '#d42855')
})

await test('the Finder type scale and radii are the DS ones', () => {
  for (const [key, style] of Object.entries(theme.text)) {
    const name = key.replace(/[A-Z]/g, (l) => '-' + l.toLowerCase())
    const size = parseFloat(staticBlock.get('text-' + name)!)
    const ratio = parseFloat(staticBlock.get('text-' + name + '--line-height')!)
    assert.equal(style.fontSize, size, key)
    assert.equal(style.lineHeight, Math.round(size * ratio), key)
  }
  assert.equal(theme.text.titleM.fontSize, 20)
  for (const [key, value] of Object.entries(theme.radius))
    assert.equal(value, parseFloat(staticBlock.get('radius-' + key)!), key)
  assert.equal(theme.radius.sm, 8)
})

await test('the rhythm and the control heights are the DS ones, in the three clients', () => {
  assert.deepEqual(theme.spacing, {
    gutter: 16,
    gutterWide: 48,
    section: 32,
    group: 12,
    control: 44,
    controlLg: 52,
  })
  assert.match(read('uniwind-theme.gen.css'), /--spacing-section: 32px;/)
  assert.match(themeResources(), /<dimen name="finder_space_section">32dp</)
  assert.equal(cn('gap-3', 'gap-section'), 'gap-section')
})

await test('the Android resources are the theme, regenerated', () => {
  const xml = read(
    'modules/finder-device/android/src/main/res/values/finder_theme.xml',
  )
  assert.equal(
    xml,
    themeResources(),
    'run: node packages/finder/theme-resources.ts',
  )
  assert.match(xml, /<color name="finder_canvas">#FF130C10<\/color>/)
  assert.match(xml, /<color name="finder_scrim">#B3000000<\/color>/)
  assert.match(xml, /<dimen name="finder_text_title_m">20sp<\/dimen>/)
})

await test('the app theme and the uniwind theme are tokens.css, regenerated', () => {
  const run = 'run: node packages/finder/theme-resources.ts'
  const fresh = readTokens(tokens)
  assert.equal(read('theme.gen.ts'), tokensModule(fresh), run)
  assert.equal(read('uniwind-theme.gen.css'), uniwindTheme(fresh), run)
})

await test('the phone and the TV get the site class names, in the dark room', () => {
  const css = read('uniwind-theme.gen.css')
  assert.match(css, /--color-brand-ink: #ff6f91;/)
  assert.match(css, /--color-fg-2: #b9abb2;/)
  assert.match(css, /--radius-md: 12px;/)
  assert.match(
    css,
    /@utility text-body-l \{\n {2}font-size: 17px;\n {2}line-height: 26px;\n {2}font-family: var\(--font-regular\);\n\}/,
  )
  assert.match(css, /@utility text-title-l \{[^}]*var\(--font-title\)/)
  assert.match(read('global.css'), /@import '.\/uniwind-theme.gen.css';/)
})

await test('web shadcn and the app read the same shadcn variables from tokens.css', () => {
  const css = read('uniwind-theme.gen.css')
  const web = shadcnWebTheme()
  const value = (name: string) =>
    new RegExp(`--${name}: ([^;]+);`).exec(css)?.[1]
  for (const [name, token] of Object.entries(SHADCN)) {
    // The app: the dark room's value; the light room's in the scoped variables.
    assert.equal(value(`color-${name}`), value(`color-${token}`), name)
    assert.equal(
      lightVariables[`--color-${name}`],
      lightVariables[`--color-${token}`],
      name,
    )
    // The web: the token itself, so it follows the site's rooms.
    assert.ok(web.includes(`--color-${name}: var(--color-${token});`), name)
  }
  assert.equal(value('color-primary'), '#d42855')
  assert.equal(value('color-input'), value('color-line-strong'))
  assert.equal(value('radius'), '12px')
  assert.match(web, /--radius: var\(--radius-md\);/)
  // The site imports the same lines (#2747).
  assert.equal(read('../../frontend/src/ui/shadcn/theme.gen.css'), web)
})

await test('cn keeps a size and a colour of the site scale together', () => {
  assert.equal(
    cn('text-title-s text-fg', 'text-on-brand'),
    'text-title-s text-on-brand',
  )
  assert.equal(cn('rounded-full', 'rounded-md'), 'rounded-md')
  assert.equal(cn('text-body-m', 'text-caption'), 'text-caption')
})

const SCREENS = [
  'about-parts.tsx',
  'app-icon.tsx',
  'ask-screen.tsx',
  'ask-form.ts',
  'ask-frame.tsx',
  'ask-lines-view.tsx',
  'ask-pages.tsx',
  'ask-seeds.tsx',
  'about-screen.tsx',
  'access.tsx',
  'card-menu.tsx',
  'cartaz-list.tsx',
  'cinema.tsx',
  'downloads.tsx',
  'index.tsx',
  'app-buttons.tsx',
  'app-pages.tsx',
  'device-screen.tsx',
  'downloads-screen.tsx',
  'error-screen.tsx',
  'explore-screen.tsx',
  'filter-route.tsx',
  'home-downloads.tsx',
  'home-hero.tsx',
  'home-screen.tsx',
  'household-films.tsx',
  'household-screen.tsx',
  'login-screen.tsx',
  'manage-screens.tsx',
  'connect-phone.tsx',
  'account-faces.tsx',
  'you-faces.tsx',
  'tv-bar.tsx',
  'tv-action.tsx',
  'tv-picker.tsx',
  'profiles-screen.tsx',
  'profiles-view.tsx',
  'profile-face.tsx',
  'session-pages.tsx',
  'show-episodes.tsx',
  'title-screen.tsx',
  'title-actions.tsx',
  'title-header.tsx',
  'tv-title-header.tsx',
  'tv-title-list.tsx',
  'tv-you-screens.tsx',
  'you-screen.tsx',
  'platform.native.tsx',
  'screens.tsx',
  'manage.tsx',
  'approval.tsx',
  'administration.tsx',
  'posters.tsx',
]
const MORE_SCREENS = [
  'vote-practice.tsx',
  'vote-stage.tsx',
  'feed-block.tsx',
  'friends-screens.tsx',
  'last-session.tsx',
  'attendee-stars.tsx',
  'session-rows.tsx',
  'sessions-screen.tsx',
  'personal-lists.tsx',
  'new-list.tsx',
  'personal-screens.tsx',
  'personal-stats-screen.tsx',
  'person-stats.tsx',
  'stats-behind.tsx',
  'stats-charts.tsx',
  'stats-most.tsx',
  'stats-rows.tsx',
  'stats-sections.tsx',
  'stats-whole.tsx',
  'social-parts.tsx',
  'social-screens.tsx',
  'tv-social.tsx',
  'settings-screens.tsx',
  'playback-settings.tsx',
  'profile-sections.tsx',
  'visibility.native.tsx',
  'page-skeleton.tsx',
  'explore-chips.tsx',
  'title-sections.tsx',
  'favorites-screen.tsx',
  'profile-top.tsx',
]
const KOTLIN =
  'modules/finder-device/android/src/main/java/cloud/temestudo/finder/'
const CHROME = readdirSync(new URL(KOTLIN, here)).filter((f) =>
  f.endsWith('.kt'),
)
/** The colours a Pessoa picks for her subtitle are data of her profile
 * (DESIGN.md), not of the chrome (#3945). */
const HER_COLOURS = 'SubtitleColors.kt'

await test('the shared text styles and choices are the site classes', () => {
  const byHand =
    /style=\{(ink|muted|heading|body|label|codeStyle)\}|\.\.\.(ink|muted|heading|body|label|codeStyle)\b/
  const found = [...SCREENS, ...MORE_SCREENS].flatMap((file) =>
    read(file)
      .split('\n')
      .flatMap((line, n) => (byHand.test(line) ? [file + ':' + (n + 1)] : [])),
  )
  assert.deepEqual(found, [])
  const choice = read('access.tsx').split('export function Choice')[1]!
  assert.doesNotMatch(choice.split('export ')[0]!, /theme\./)
  assert.doesNotMatch(read('page-skeleton.tsx'), /theme\./)
})

await test('a fixed layout of the personal screens is a class, not a style', () => {
  // A style object whose every value is a literal has a class (ADR 0016); a style stays for runtime values.
  const fixed = /(?:style|Style)=\{\{((?:[^{}]|\{[^{}]*\})*)\}\}/g
  const literal = /^\s*\w+:\s*(-?[\d.]+|'[^']*')\s*$/
  const files = [
    'social-parts.tsx',
    'personal-lists.tsx',
    'tv-social.tsx',
    'page-skeleton.tsx',
    'title-sections.tsx',
    'social-screens.tsx',
    'session-screen.tsx',
    'vote-practice.tsx',
    'vote-stage.tsx',
  ]
  const found = files.flatMap((file) =>
    [...read(file).matchAll(fixed)]
      .filter(([, body]) =>
        body!
          .split(',')
          .filter((part) => part.trim() !== '')
          .every((part) => literal.test(part)),
      )
      .map(([object]) => `${file}: ${object}`),
  )
  assert.deepEqual(found, [])
  assert.doesNotMatch(read('social-parts.tsx'), /cardStyle|theme\./)
})

await test('the playback chrome names only the fonts the APK carries', () => {
  // modules/finder-device/android/build.gradle copies the Archivo files under theme.ts's names.
  const carried = new Set(Object.values(theme.font))
  const named = CHROME.flatMap((file) =>
    [...read(KOTLIN + file).matchAll(/"(archivo-[\w-]+)"/g)].map(
      ([, name]) => name!,
    ),
  )
  assert.ok(named.length > 0)
  assert.deepEqual(
    named.filter((name) => !carried.has(name)),
    [],
  )
})

await test('no Finder screen or playback chrome writes a colour of its own', () => {
  const literal =
    /['"]#[0-9a-fA-F]{3,8}['"]|\b0x[0-9a-fA-F]{8}\b|Color\.(WHITE|BLACK|parseColor|rgb|argb)|'(white|black)'/
  const chrome = CHROME.filter((f) => f !== HER_COLOURS)
  const found = [...SCREENS, ...chrome.map((f) => KOTLIN + f)].flatMap((file) =>
    read(file)
      .split('\n')
      .flatMap((line, n) => (literal.test(line) ? [file + ':' + (n + 1)] : [])),
  )
  assert.deepEqual(found, [])
})
