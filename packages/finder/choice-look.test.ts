import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { choiceLook, type ChoiceVariant } from './choice-look.ts'

// The web's buttons are the source of truth (DESIGN.md, The One Velvet
// Rule; #2719): each native variant draws the same colours as its web
// variant in `button-class.ts`.
const web = readFileSync(
  new URL('../../frontend/src/ui/ds/button-class.ts', import.meta.url),
  'utf8',
)

/** The colour classes of a web variant at rest: no hover, disabled or
 * width, only `bg-*`, `text-*` and `border-*` that name a colour. */
function webColours(variant: ChoiceVariant) {
  // Its classes are written on the spot or in a constant above.
  const name = web.match(new RegExp(`\\n  ${variant}: ([A-Z_]+),`))?.[1]
  const start = name ? `const ${name} =` : `\\n  ${variant}:`
  const line = web.match(new RegExp(`${start}\\s*'([^']+)'`))
  assert.ok(line, `web variant ${variant}`)
  return line[1]!
    .split(/\s+/)
    .filter((word) => /^(bg|text|border)-[a-z]/.test(word))
    .filter((word) => !/^text-control|^border-\(/.test(word))
}

const plain = { compact: false, quiet: false, card: false, primary: false }

await test('each native variant draws the colours of the same web button', () => {
  const looks: Record<ChoiceVariant, ReturnType<typeof choiceLook>> = {
    primary: choiceLook({ ...plain, primary: true }),
    secondary: choiceLook(plain),
    danger: choiceLook({ ...plain, danger: true }),
    quiet: choiceLook({ ...plain, quiet: true }),
  }
  for (const variant of ['primary', 'secondary', 'danger'] as const) {
    const drawn = [
      looks[variant].box,
      looks[variant].face,
      looks[variant].label,
    ]
      .join(' ')
      .split(/\s+/)
    for (const colour of webColours(variant))
      assert.ok(drawn.includes(colour), `${variant} lacks ${colour}`)
  }
  assert.equal(looks.quiet.face, undefined)
  assert.match(looks.quiet.box, /\bbg-transparent\b/)
})

await test('a secondary choice is an outline, never the grey fill', () => {
  const look = choiceLook(plain)
  assert.doesNotMatch(look.box, /\bbg-sunken\b/)
  assert.match(look.face ?? '', /\bborder-line-strong\b/)
})

await test('the velvet stays filled without an outline, and danger is no fill', () => {
  assert.doesNotMatch(
    choiceLook({ ...plain, primary: true }).face ?? '',
    /border/,
  )
  assert.doesNotMatch(
    choiceLook({ ...plain, danger: true }).box,
    /\bbg-error\b/,
  )
})

await test('only focus draws the ring, in every variant', () => {
  for (const kind of [
    plain,
    { ...plain, primary: true },
    { ...plain, danger: true },
    { ...plain, quiet: true },
  ])
    assert.match(
      choiceLook(kind).box,
      /\bborder-transparent\b.*\bfocus:border-fg\b/,
    )
})

await test('a selected choice is the velvet outline over the light velvet', () => {
  for (const extra of [
    {},
    { compact: true },
    { quiet: true },
    { card: true },
  ]) {
    const look = choiceLook({ ...plain, ...extra, selected: true })
    assert.match(look.face ?? '', /\bborder-brand\b.*\bbg-brand-tint\b/)
    assert.match(look.box, /\bbg-transparent\b/)
  }
})

await test('a disabled choice is neutral, never a faded velvet', () => {
  for (const extra of [{}, { primary: true }, { danger: true }]) {
    const look = choiceLook({ ...plain, ...extra, disabled: true })
    assert.match(look.face ?? '', /\bbg-sunken\b/)
    assert.doesNotMatch(look.face ?? '', /brand|error/)
    assert.match(look.label, /\btext-fg-2\b/)
  }
})

await test('a choice in a row keeps its height whatever its state', () => {
  const height = (kind: object) =>
    choiceLook({ ...plain, ...kind }).box.match(/min-h-\[\d+px\]/)?.[0]
  for (const compact of [false, true])
    for (const extra of [
      { selected: true },
      { excluded: true },
      { primary: true },
      { disabled: true },
    ])
      assert.equal(height({ compact, ...extra }), height({ compact }))
})

await test('a filter chip is a seat in every state', () => {
  for (const state of [
    {},
    { selected: true },
    { excluded: true },
    { disabled: true },
  ]) {
    const look = choiceLook({ ...plain, shape: 'seat', ...state })
    assert.match(look.face ?? '', /\brounded-t-md rounded-b-\[5px\]/)
    assert.match(look.box, /\bmin-h-\[50px\]/)
  }
})

await test('the Reusables Button keeps every class of a choice through cn', async () => {
  // ui/button.tsx joins the look with `cn` (#2748): tailwind-merge must not
  // drop a class of the site's scale it does not know.
  const { cn } = await import('./cn.ts')
  for (const compact of [false, true])
    for (const extra of [
      {},
      { primary: true },
      { danger: true },
      { quiet: true },
      { card: true },
      { selected: true },
      { excluded: true },
      { disabled: true },
      { disabled: true, selected: true },
      { shape: 'row' as const },
      { shape: 'field' as const },
      { shape: 'seat' as const },
      { shape: 'seat' as const, selected: true },
    ]) {
      const look = choiceLook({ ...plain, compact, ...extra })
      for (const part of [look.box, look.face ?? '', look.label])
        assert.equal(cn(part), part.replace(/\s+/g, ' ').trim())
    }
})
