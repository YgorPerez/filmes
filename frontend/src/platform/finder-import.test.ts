import { expect, test } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { protectedPair } from '../../test/finder'

test('TV cannot resolve an import shared with a locked profile (#2372)', async () => {
  const { api, partial, complete } = await protectedPair(useFixture())
  const both = await complete('0456')
  const apply = async (person: string, token: string) => {
    const result = await api('importar', token, {
      person,
      action: 'apply',
      original: 'view.csv',
      content: Buffer.from('Title,Date\nReprise,02/02/2025\n').toString(
        'base64',
      ),
    })
    expect(result.status).toBe(200)
    const { queue } = (await result.json()) as { queue: { id: string }[] }
    return queue[0]!.id
  }
  const id = await apply('bruno', partial)
  expect(await apply('iara', both)).toBe(id)
  const decision = await api('importar', partial, {
    person: 'bruno',
    action: 'resolve',
    id,
    film: 'tt9012601',
  })
  expect(decision.status).toBe(403)
  for (const person of ['bruno', 'iara']) {
    const result = await api('importar', both, { person, action: 'queue' })
    expect(await result.json()).toMatchObject({ queue: [{ id }] })
  }
})
