import { expect, onTestFinished, test } from 'vite-plus/test'
import { makeEngine, statsTitles } from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { comparePage } from './stats'

test('Comparar o gosto brings the titles behind what it opens on, each from the Estatísticas of who they are of (#3196)', async () => {
  const engine = makeEngine(useFixture().vars)
  onTestFinished(engine.dispose)
  const page = await comparePage(engine, 'bruno', 'iara')
  if (page === null || page === 'unknown') throw new Error('no comparison')
  const opened = Object.entries(page.opening)
  expect(new Set(opened.map(([key]) => key.split(' ')[0]))).toEqual(
    new Set(['@bruno', '@iara']),
  )
  for (const [key, posters] of opened) {
    const [person, ...of] = key.slice(1).split(' ')
    const list = await engine.run(
      statsTitles({
        person: person!,
        of: of.join(' '),
        period: 'all',
        kind: 'films',
      }),
    )
    if (list.exitCode !== 0) throw new Error('no titles')
    expect(posters.total).toBe(list.output.total)
    expect(posters.titles.length).toBeGreaterThan(0)
  }
})
