// The ids of the catalog additions, read by the engine from a filmes-dados.
import { expect, it } from 'vite-plus/test'
import { readAdditions } from './catalog-additions.ts'
import { useFixture } from '../../packages/engine/test/fixture.ts'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const LINE = {
  tconst: 'tt4242',
  tmdbId: 7,
  addedOn: '2026-11-19',
  title: 'A Title',
  originalTitle: 'A Title',
  year: 2026,
  poster: null,
}

async function reading(
  { data, vars }: ReturnType<typeof useFixture>,
  lines?: string,
) {
  if (lines !== undefined) {
    mkdirSync(join(data, 'catalog'), { recursive: true })
    writeFileSync(join(data, 'catalog/additions.jsonl'), lines)
  }
  const printed: string[] = []
  const code = await readAdditions(vars, (text) => printed.push(text))
  return { code, output: JSON.parse(printed.join('')) as unknown }
}

it('gives the ids alone, and none without the list', async () => {
  expect(await reading(useFixture())).toEqual({
    code: 0,
    output: { added: [] },
  })
  expect(await reading(useFixture(), `${JSON.stringify(LINE)}\n`)).toEqual({
    code: 0,
    output: { added: ['tt4242'] },
  })
})

it('fails on a list the engine cannot read', async () => {
  expect(await reading(useFixture(), 'nothing\n')).toMatchObject({
    code: 1,
    output: { error: { code: 'invalid_data' } },
  })
})
