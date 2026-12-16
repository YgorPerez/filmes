import { strict as assert } from 'node:assert'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { theme, themeResources } from './theme.ts'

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

await test('the Android resources are the theme, regenerated', () => {
  const xml = read('android/src/main/res/values/finder_theme.xml')
  assert.equal(
    xml,
    themeResources(),
    'run: node packages/finder/theme.ts > packages/finder/android/src/main/res/values/finder_theme.xml',
  )
  assert.match(xml, /<color name="finder_canvas">#FF130C10<\/color>/)
  assert.match(xml, /<color name="finder_scrim">#B3000000<\/color>/)
  assert.match(xml, /<dimen name="finder_text_title_m">20sp<\/dimen>/)
})

const SCREENS = [
  'access.tsx',
  'cinema.tsx',
  'downloads.tsx',
  'index.tsx',
  'platform.native.tsx',
  'screens.tsx',
  'manage.tsx',
  'casting.tsx',
  'approval.tsx',
  'administration.tsx',
  'posters.tsx',
]
const KOTLIN = 'android/src/main/java/cloud/temestudo/finder/'
const CHROME = readdirSync(new URL(KOTLIN, here)).filter((f) =>
  f.endsWith('.kt'),
)

await test('no Finder screen or playback chrome writes a colour of its own', () => {
  const literal =
    /['"]#[0-9a-fA-F]{3,8}['"]|\b0x[0-9a-fA-F]{8}\b|Color\.(WHITE|BLACK|parseColor|rgb|argb)|'(white|black)'/
  const found = [...SCREENS, ...CHROME.map((f) => KOTLIN + f)].flatMap((file) =>
    read(file)
      .split('\n')
      .flatMap((line, n) => (literal.test(line) ? [file + ':' + (n + 1)] : [])),
  )
  assert.deepEqual(found, [])
})
