import { expect, it } from 'vite-plus/test'
import { compareInventories } from './episode-inventory.ts'

const query = {
  provider: 901,
  scope: 902,
  variant: 'canonical' as const,
  complete: true,
}
const first = { pack: 904, fileIdx: 0 }
const next = { pack: 904, fileIdx: 1 }

it('replays 27 displayed rows without collapsing pack indices or losing provider counts', () => {
  const other = { ...query, provider: 905 }
  const report = compareInventories(
    [
      { ...query, rows: [first] },
      { ...other, rows: [] },
    ],
    [
      { ...query, rows: [...Array.from({ length: 25 }, () => first), next] },
      { ...other, rows: [first] },
    ],
  )
  expect(report).toMatchObject({
    shared: 1,
    finderOnly: 0,
    stremioOnly: 1,
    stremio: { displayed: 27, files: 2, providerFiles: 3 },
  })
  expect(JSON.stringify(report)).not.toMatch(/90[1-5]/)
})

it.each([{ scope: 906 }, { provider: 906 }, { variant: 'mapped' as const }])(
  'keeps identical file keys inconclusive across incompatible queries %o',
  (change) => {
    const snapshot = { ...query, rows: [first] }
    expect(
      compareInventories([snapshot], [{ ...snapshot, ...change }]),
    ).toMatchObject({
      shared: 0,
      finderOnly: 0,
      stremioOnly: 0,
      indeterminate: { scope: 2 },
    })
  },
)

it('counts unknown rows separately and leaves possible counterparts unresolved', () => {
  const unknown = { ...first, fileIdx: null }
  expect(
    compareInventories(
      [{ ...query, rows: [unknown, unknown] }],
      [{ ...query, rows: [unknown, first] }],
    ),
  ).toMatchObject({
    shared: 0,
    stremioOnly: 0,
    indeterminate: { unidentifiedRows: 3, possibleMatch: 1 },
  })
})

it('keeps positive matches in a partial listing and requires coverage only for absence', () => {
  expect(
    compareInventories(
      [{ ...query, complete: false, rows: [first, next] }],
      [{ ...query, rows: [first, { ...first, pack: 907 }] }],
    ),
  ).toMatchObject({
    shared: 1,
    finderOnly: 1,
    stremioOnly: 0,
    indeterminate: { partial: 1 },
  })
})

it('attributes an exclusive file once to its earliest observed loss and never guesses a stage', () => {
  const other = { ...query, provider: 905 }
  const report = compareInventories(
    [
      {
        ...query,
        rows: [
          { ...first, loss: 'selection' },
          { ...next, loss: 'filter' },
        ],
      },
      { ...other, rows: [{ ...first, loss: 'admission' }, next] },
    ],
    [
      { ...query, rows: [first, next, { ...first, pack: 908 }] },
      { ...other, rows: [] },
    ],
  )
  expect(report).toMatchObject({
    shared: 1,
    crossProviderOnly: 1,
    stremioOnly: 2,
    finder: { displayed: 1, losses: { admission: 1, unknown: 1 } },
  })
  expect(Object.keys(report.finder.losses).sort()).toEqual([
    'admission',
    'unknown',
  ])
})

it('does not infer a loss from 27 cold and 26 warm rows with unverified settings or timing', () => {
  const rows = Array.from({ length: 27 }, (_, fileIdx) => ({
    pack: 904,
    fileIdx,
  }))
  const unknown = { ...query, scope: null }
  const report = compareInventories(
    [{ ...unknown, rows: rows.slice(1) }],
    [{ ...unknown, rows }],
  )
  expect(report).toMatchObject({
    shared: 0,
    finderOnly: 0,
    stremioOnly: 0,
    indeterminate: { scope: 53 },
  })
  expect(report.finder.losses).toEqual({})
})

it('only shares a file when its observations overlap in scope', () => {
  const one = { ...query, scope: 1, rows: [{ pack: 1, fileIdx: 0 }] }
  const two = { ...one, scope: 2 }
  const left = [one, { ...two, rows: [] }]
  const right = [{ ...one, rows: [] }, two]
  for (const report of [
    compareInventories(left, right),
    compareInventories(right, left),
  ]) {
    expect(report).toMatchObject({
      shared: 0,
      crossProviderOnly: 0,
      finderOnly: 0,
      stremioOnly: 0,
      indeterminate: { scope: 2 },
    })
    expect(JSON.stringify(report)).not.toMatch(/901|provider"|"pack"|"fileIdx"/)
  }
  expect(compareInventories(left, left)).toMatchObject({
    shared: 1,
    indeterminate: { scope: 0 },
  })
})

it('attributes losses only within the scope that displayed the file', () => {
  const other = { ...query, scope: 906 }
  const report = compareInventories(
    [
      { ...query, rows: [first, next] },
      { ...other, rows: [] },
    ],
    [
      { ...query, rows: [{ ...first, loss: 'selection' }] },
      {
        ...other,
        rows: [
          { ...first, loss: 'filter' },
          { ...next, loss: 'filter' },
        ],
      },
    ],
  )
  expect(report.stremio.losses).toEqual({ selection: 1, unknown: 1 })
  expect(JSON.stringify(report)).not.toMatch(/90[1-6]/)
})
