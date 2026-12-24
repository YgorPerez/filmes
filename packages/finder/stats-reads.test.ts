import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { statsAskOf, statsQuery, type StatsAsk } from './stats-reads.ts'

// The query of the app's Estatísticas (#3195).

const ASKS: readonly StatsAsk[] = [
  { part: 'page', year: null, kind: 'all' },
  { part: 'page', year: 2025, kind: 'anime', person: 'iara' },
  {
    part: 'titles',
    year: null,
    kind: 'shows',
    of: 'lists/Q1/left',
    offset: 60,
  },
  {
    part: 'entries',
    year: 2024,
    kind: 'films',
    of: 'directors',
    order: 'rated',
    offset: 8,
  },
]

await test('the server reads back what a client asks', () => {
  for (const ask of ASKS) assert.deepEqual(statsAskOf(statsQuery(ask)), ask)
})

await test('a query no client sends is refused', () => {
  const page = { como: 'pagina', alvo: 'tudo' }
  assert.ok(statsAskOf(page))
  for (const broken of [
    { ...page, alvo: 'outro' },
    { ...page, como: 'toString' },
    { ...page, ano: '20' },
    { ...page, ano: 2025 },
    { ...page, como: 'titulos' },
    { ...page, como: 'titulos', id: 'total', antes: '-1' },
    { ...page, como: 'lista', id: 'x'.repeat(121) },
  ])
    assert.equal(statsAskOf(broken), null)
})

await test('an installed APK lets every name of the query through', () => {
  const kotlin = readFileSync(
    new URL(
      'modules/finder-device/android/src/main/java/cloud/temestudo/finder/PersonalAccount.kt',
      import.meta.url,
    ),
    'utf8',
  )
  const names = /PERSONAL_QUERY = setOf\(([^)]*)\)/.exec(kotlin)?.[1] ?? ''
  for (const ask of ASKS)
    for (const name of Object.keys(statsQuery(ask)))
      assert.ok(names.includes(`"${name}"`), name)
})
