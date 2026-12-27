import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { compilerSkips, offTheList } from './compiler-skips.ts'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'

/** A fake repository, with the given files. */
function repository(files: Record<string, string>) {
  const root = tempFolder('compiler-skips')
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

/** A component the compiler takes. */
const TAKEN = `export function Taken({ name }: { name: string }) {
  return <p>{name}</p>
}
`

/** What the compiler does not take yet: a `??` inside a `try`. */
const TRY = `try { localStorage.setItem('a', saved ?? '') } catch { return }`

describe('compilerSkips', () => {
  it('names each function skipped on both sides, with where and why', () => {
    const root = repository({
      'frontend/src/ui/page.tsx': `${TAKEN}
export function Skipped({ saved }: { saved?: string }) {
  function keep() {
    ${TRY}
  }
  return <button onClick={keep} />
}
`,
      'packages/finder/use-kept.ts': `import { useState } from 'react'
export function useKept(saved?: string) {
  const [kept] = useState(() => {
    ${TRY}
  })
  return kept
}
`,
    })
    const reason = expect.stringContaining('within a try/catch statement')
    expect(compilerSkips(root)).toEqual([
      { file: 'frontend/src/ui/page.tsx', name: 'Skipped', line: 5, reason },
      { file: 'packages/finder/use-kept.ts', name: 'useKept', line: 2, reason },
    ])
  })
  it('names a function by what holds it', () => {
    const root = repository({
      'packages/finder/rows.tsx': `import { memo } from 'react'
const Arrow = ({ saved }: { saved?: string }) => {
  const keep = () => { ${TRY} }
  return <i onClick={keep} />
}
export const Row = memo(({ saved }: { saved?: string }) => {
  const keep = () => { ${TRY} }
  return <Arrow saved={saved} onClick={keep} />
})
`,
    })
    expect(compilerSkips(root).map(({ name }) => name)).toEqual([
      'Arrow',
      'Row',
    ])
  })

  it('a directive that turns the compiler off is a skip too', () => {
    const root = repository({
      'packages/finder/one.tsx': `${TAKEN}
export function Off() {
  'use no memo' // source of a fake repository: the directive is what this test is about
  return <p />
}
`,
      'packages/finder/whole.tsx': `'use no memo'
${TAKEN}`,
    })
    const reason = expect.stringContaining('directive')
    expect(compilerSkips(root)).toMatchObject([
      { name: 'Off', reason },
      { name: 'Taken', reason },
    ])
  })

  it('leaves out what neither side compiles: tests, stories, the statistics report, the pages of text', () => {
    const skipped = `export function Skipped({ saved }: { saved?: string }) {
  const keep = () => { ${TRY} }
  return <i onClick={keep} />
}
`
    const root = repository({
      'frontend/src/ui/page.test.tsx': skipped,
      'frontend/src/ui/stats.tsx': skipped,
      'frontend/src/ui/stats-group.tsx': skipped,
      'frontend/src/ui/terms.tsx': skipped,
      'frontend/src/platform/storybook/stand-in.tsx': skipped,
      'packages/finder/page.stories.tsx': skipped,
      'packages/finder/story-frame.tsx': skipped,
      'packages/finder/node_modules/other/index.tsx': skipped,
    })
    expect(compilerSkips(root)).toEqual([])
  })
})

describe('offTheList', () => {
  const skip = {
    file: 'packages/finder/use-app.ts',
    name: 'useApp',
    line: 176,
    reason: 'Unsupported declaration type for hoisting',
  }

  it('nothing, when each skip is on the list with its reason or ticket', () => {
    expect(offTheList([skip], { [skip.file]: { useApp: '#3477' } })).toEqual([])
  })

  it('a new skip, in a file with others on the list or not, with why', () => {
    expect(offTheList([skip], { [skip.file]: { useOther: '#1' } })[0]).toMatch(
      /use-app\.ts:176 useApp.*Unsupported declaration type for hoisting/,
    )
    expect(offTheList([skip], {})).toHaveLength(1)
  })

  it('one on the list that the compiler takes now', () => {
    const list = { [skip.file]: { useApp: '#3477', useGone: '#3478' } }
    expect(offTheList([skip], list)).toEqual([
      expect.stringMatching(/use-app\.ts useGone.*take it out/i),
    ])
  })

  it('one on the list with neither a reason nor a ticket', () => {
    expect(offTheList([skip], { [skip.file]: { useApp: ' ' } })).toEqual([
      expect.stringMatching(/use-app\.ts useApp.*reason/),
    ])
  })
})
