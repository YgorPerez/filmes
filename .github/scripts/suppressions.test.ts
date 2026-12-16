import { describe, expect, it } from 'vite-plus/test'
import {
  raisedQueryCeilings,
  countInGrep,
  findDirective,
  judge,
  readDiff,
} from './suppressions.ts'

// The directives are assembled in pieces: written whole, this file would be
// read as a suppression by the auditor itself (and by Oxlint).
const OX = 'oxlint' + '-disable'
const TS = '@ts-' + 'expect-error'
const MEMO = "'use no " + "memo'"

describe('findDirective', () => {
  it('finds the directive that opens a comment and says whether it has a reason', () => {
    expect(
      findDirective(`  // ${OX}-next-line no-console -- the CLI log`),
    ).toEqual({
      name: 'oxlint-disable',
      hasReason: true,
    })
    expect(findDirective(`/* ${OX} no-console */`)).toEqual({
      name: 'oxlint-disable',
      hasReason: false,
    })
    expect(findDirective(`  // ${TS} the package type is wrong`)).toEqual({
      name: '@ts-expect-error',
      hasReason: true,
    })
    expect(findDirective(`  // ${TS}`)).toEqual({
      name: '@ts-expect-error',
      hasReason: false,
    })
  })

  it('`use no memo` wants the reason in a comment on the same line', () => {
    expect(
      findDirective(`  ${MEMO} // the compiler breaks the effect`),
    ).toEqual({
      name: 'use no memo',
      hasReason: true,
    })
    expect(findDirective(`  ${MEMO}`)).toEqual({
      name: 'use no memo',
      hasReason: false,
    })
  })

  it('a directive quoted mid-sentence turns nothing off', () => {
    expect(findDirective(`const text = 'use ${OX} with a reason'`)).toBeNull()
    expect(findDirective('// nothing here')).toBeNull()
  })
})

const diff = (file: string, ...lines: string[]) =>
  [
    `diff --git a/${file} b/${file}`,
    `--- a/${file}`,
    `+++ b/${file}`,
    '@@ -1,0 +10,3 @@',
    ...lines,
  ].join('\n')

describe('readDiff', () => {
  it('flags a raised SQLite query ceiling', () => {
    const file = '.github/query-budget.json'
    const lines = ['-    "filmesQueries": 10,', '+    "filmesQueries": 11,']
    expect(readDiff(diff(file, ...lines)).configuration.get(file)).toEqual(
      lines,
    )
  })

  it('splits the new ones with and without a reason, with the line of each', () => {
    const read = readDiff(
      diff(
        'frontend/src/ui/profile.tsx',
        '+const a = 1',
        `+// ${OX}-next-line no-alert -- the alert is the screen`,
        `+// ${TS}`,
      ),
    )
    expect(read.withReason).toEqual([
      expect.objectContaining({
        file: 'frontend/src/ui/profile.tsx',
        line: 11,
        name: 'oxlint-disable',
      }),
    ])
    expect(read.withoutReason).toEqual([
      expect.objectContaining({ line: 12, name: '@ts-expect-error' }),
    ])
  })

  it('does not read documentation, vendored code or the auditor itself', () => {
    const read = readDiff(
      [
        diff('docs/agents/integration.md', `+// ${OX}`),
        diff('.agents/skills/x/a.ts', `+// ${OX}`),
        diff('.github/scripts/suppressions.test.ts', `+// ${OX}`),
      ].join('\n'),
    )
    expect(read.withoutReason).toEqual([])
  })

  it('lists each changed auditor configuration', () => {
    const read = readDiff(
      [
        diff('frontend/doctor.config.ts', '+      files: ["x"],'),
        diff('frontend/package.json', '+    "react": "^19.4.0",'),
        diff(
          'packages/rules/package.json',
          '+    "fallow": "fallow health --min-score 50",',
        ),
        diff('.github/suppression-ceiling.json', '+    "fallow-ignore": 1,'),
        diff('.github/test-ceiling.json', '+    "frontend/src/a.test.ts": 9,'),
        diff('.github/code-budget.json', '+      "loc": 160000,'),
      ].join('\n'),
    )
    expect([...read.configuration.keys()]).toEqual([
      'frontend/doctor.config.ts',
      'packages/rules/package.json',
      '.github/suppression-ceiling.json',
      '.github/test-ceiling.json',
      '.github/code-budget.json',
    ])
  })
  it('a deleted auditor configuration is listed too', () => {
    const read = readDiff(
      [
        'diff --git a/frontend/.fallowrc.jsonc b/frontend/.fallowrc.jsonc',
        '--- a/frontend/.fallowrc.jsonc',
        '+++ /dev/null',
        '@@ -1,1 +0,0 @@',
        '-{ "ignore": [] }',
      ].join('\n'),
    )
    expect([...read.configuration.keys()]).toEqual(['frontend/.fallowrc.jsonc'])
  })

  it('flags ceiling increases in bundle-budget.json and network-budget.json', () => {
    const read = readDiff(
      [
        diff(
          '.github/bundle-budget.json',
          '-    "totalJsRaw": 500000,',
          '+    "totalJsRaw": 520000,',
        ),
        diff(
          '.github/network-budget.json',
          '-      "requests": 12,',
          '+      "requests": 14,',
        ),
      ].join('\n'),
    )
    expect([...read.configuration.keys()]).toEqual([
      '.github/bundle-budget.json',
      '.github/network-budget.json',
    ])
    expect(read.configuration.get('.github/bundle-budget.json')).toEqual([
      '-    "totalJsRaw": 500000,',
      '+    "totalJsRaw": 520000,',
    ])
  })

  it('does not flag tightening (lowering) or seeding budget ceilings', () => {
    const read = readDiff(
      [
        diff(
          '.github/bundle-budget.json',
          '-    "totalJsRaw": 500000,',
          '+    "totalJsRaw": 450000,',
        ),
        [
          'diff --git a/.github/network-budget.json b/.github/network-budget.json',
          '--- /dev/null',
          '+++ b/.github/network-budget.json',
          '@@ -0,0 +1,3 @@',
          '+{',
          '+  "requests": 12',
          '+}',
        ].join('\n'),
      ].join('\n'),
    )
    expect([...read.configuration.keys()]).toEqual([])
  })

  it('flags deleting a budget file or removing a ceiling entry', () => {
    const read = readDiff(
      [
        [
          'diff --git a/.github/bundle-budget.json b/.github/bundle-budget.json',
          '--- a/.github/bundle-budget.json',
          '+++ /dev/null',
          '@@ -1,1 +0,0 @@',
          '-{ "totalJsRaw": 500000 }',
        ].join('\n'),
        diff('.github/network-budget.json', '-      "jsBytes": 100000,'),
      ].join('\n'),
    )
    expect([...read.configuration.keys()]).toEqual([
      '.github/bundle-budget.json',
      '.github/network-budget.json',
    ])
  })
})

describe('countInGrep', () => {
  it('counts each directive in the tree, from the `git grep` output', () => {
    const output = [
      `abc:frontend/src/ui/a.tsx:3:// ${OX}-next-line x -- reason`,
      `abc:frontend/src/ui/b.tsx:9:  // ${OX} y -- reason`,
      `abc:frontend/src/ui/b.tsx:20:const t = "text that quotes ${OX}"`,
      `abc:packages/content/src/c.ts:1:// ${TS} reason`,
      `abc:frontend/src/routeTree.gen.ts:3:// @ts-${'nocheck'}`,
      `abc:docs/x.md:1:// ${OX}`,
    ].join('\n')
    expect(countInGrep(output)).toEqual({
      'oxlint-disable': 2,
      '@ts-expect-error': 1,
    })
  })
})

describe('judge', () => {
  const nothing = {
    withoutReason: [],
    withReason: [],
    configuration: new Map<string, string[]>(),
  }
  const finding = {
    file: 'frontend/src/ui/a.tsx',
    line: 3,
    name: 'oxlint-disable',
    text: '// …',
  }

  it('with nothing new and at the ceiling, passes', () => {
    const { passes } = judge({
      ...nothing,
      count: {},
      ceiling: {},
    })
    expect(passes).toBe(true)
  })

  it('above the ceiling fails', () => {
    const { passes, lines } = judge({
      ...nothing,
      withReason: [finding],
      count: { 'oxlint-disable': 1 },
      ceiling: { 'oxlint-disable': 0 },
    })
    expect(passes).toBe(false)
    expect(lines.join('\n')).toContain(
      'oxlint-disable: 1, and the ceiling is 0',
    )
  })

  it('without a reason always fails', () => {
    const { passes } = judge({
      ...nothing,
      withoutReason: [finding],
      count: { 'oxlint-disable': 1 },
      ceiling: { 'oxlint-disable': 1 },
    })
    expect(passes).toBe(false)
  })

  it('with a reason and at the ceiling, passes and lists it', () => {
    const { passes, lines } = judge({
      ...nothing,
      withReason: [finding],
      count: { 'oxlint-disable': 1 },
      ceiling: { 'oxlint-disable': 1 },
    })
    expect(passes).toBe(true)
    expect(lines.join('\n')).toContain('### New suppressions')
  })

  it('below the ceiling passes and asks to lower it', () => {
    const { passes, lines } = judge({
      ...nothing,
      count: {},
      ceiling: { '@ts-expect-error': 2 },
    })
    expect(passes).toBe(true)
    expect(lines.join('\n')).toContain('lower in')
  })
})

it('names each raised ceiling even when other operations get cheaper', () => {
  expect(
    raisedQueryCeilings(
      { home: { usersOpens: 9, filmesQueries: 10 }, feed: { usersOpens: 1 } },
      { home: { usersOpens: 10, filmesQueries: 9 }, feed: { usersOpens: 0 } },
    ),
  ).toEqual(['home.usersOpens: 9 → 10'])
})
