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
