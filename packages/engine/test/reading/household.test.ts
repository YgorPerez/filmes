// Leitura do pedido of a Casa (#489): its name, or "lá em casa" for the
// Dono's one Casa.
import { expect, test } from 'vite-plus/test'
import { createHousehold, readRequest } from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const read = (fixture: Fixture, text: string, owner = 'bruno') =>
  fixture.ok(readRequest({ text }), {}, { owner })

test("a Casa's name reads as the Casa, the longest name winning over a Pessoa's", async () => {
  const reading = await read(useFixture(), 'comédia na Casa do Bruno')
  expect(reading.request).toMatchObject({ household: 'casa-do-bruno' })
  expect(reading.request.attendees).toBeUndefined()
  expect(reading.understood).toContainEqual(
    expect.objectContaining({
      field: 'household',
      words: 'Casa do Bruno',
      label: 'Casa: Casa do Bruno',
    }),
  )
})

test('"lá em casa" is the Dono\'s one Casa; with several, each to pick', async () => {
  const fixture = useFixture()
  expect((await read(fixture, 'algo leve lá em casa')).request).toMatchObject({
    household: 'casa-do-bruno',
  })
  await fixture.ok(createHousehold({ name: 'Sítio' }), undefined, {
    owner: 'bruno',
  })
  const reading = await read(fixture, 'algo leve lá em casa')
  expect(reading.request.household).toBeUndefined()
  expect(reading.ambiguities).toEqual([
    {
      field: 'household',
      words: 'lá em casa',
      candidates: [
        { id: 'casa-do-bruno', label: 'Casa do Bruno' },
        { id: 'sitio', label: 'Sítio' },
      ],
    },
  ])
})

test('a Casa the Dono is not in does not read', async () => {
  const reading = await read(useFixture(), 'na Casa do Bruno', 'vera')
  expect(reading.request.household).toBeUndefined()
  expect(
    (await read(useFixture(), 'lá em casa', 'vera')).request.household,
  ).toBeUndefined()
})
