// Favoritos (#660): up to 4 films a Pessoa picks, in her order, kept in
// filmes-dados as `favorites/<slug>.json`. They show on her page and never
// reach the Recomendação: no Fato, no Evidência, no semente.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  favoritesSet,
  personCreate,
  personDelete,
  personView,
  recommend,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'

const FAROL = 'tt9000101'
const MARE = 'tt9000102'
const CIDADE = 'tt9000103'
const HORAS = 'tt9000104'
const PORAO = 'tt9001801'

describe('Favoritos', () => {
  test('set, they show on her page in her order, with title and year', async () => {
    const fixture = useFixture()

    const set = await fixture.ok(
      favoritesSet({ person: 'iara', films: [CIDADE, FAROL] }),
    )
    const view = await fixture.ok(personView('iara'))

    const expected = [
      { film: CIDADE, title: 'Cidade de Vidro', year: 2018 },
      { film: FAROL, title: 'O Farol de Areia', year: 2012 },
    ]
    expect(set).toEqual({ person: 'iara', favorites: expected })
    expect(view.favorites).toEqual(expected)
    expect(
      JSON.parse(
        readFileSync(join(fixture.data, 'favorites/iara.json'), 'utf8'),
      ),
    ).toEqual([CIDADE, FAROL])
  })

  test('set again, the new order replaces the old', async () => {
    const fixture = useFixture()
    await fixture.ok(favoritesSet({ person: 'iara', films: [CIDADE, FAROL] }))

    await fixture.ok(
      favoritesSet({ person: 'iara', films: [FAROL, MARE, CIDADE] }),
    )

    expect(
      (await fixture.ok(personView('iara'))).favorites.map((f) => f.film),
    ).toEqual([FAROL, MARE, CIDADE])
  })

  test('an empty list takes them all out', async () => {
    const fixture = useFixture()
    await fixture.ok(favoritesSet({ person: 'iara', films: [CIDADE] }))

    await fixture.ok(favoritesSet({ person: 'iara', films: [] }))

    expect((await fixture.ok(personView('iara'))).favorites).toEqual([])
  })

  test('more than 4 are refused, and the 4 she had stay', async () => {
    const fixture = useFixture()
    const four = [FAROL, MARE, CIDADE, HORAS]
    await fixture.ok(favoritesSet({ person: 'iara', films: four }))

    const five = await fixture.run(
      favoritesSet({ person: 'iara', films: [...four, PORAO] }),
    )

    expect(five.output).toMatchObject({
      error: { code: 'invalid_usage', reason: 'too_many_favorites' },
    })
    expect(
      (await fixture.ok(personView('iara'))).favorites.map((f) => f.film),
    ).toEqual(four)
  })

  test('a film twice or outside the Catálogo is refused', async () => {
    const fixture = useFixture()

    const twice = await fixture.run(
      favoritesSet({ person: 'iara', films: [FAROL, FAROL] }),
    )
    const unknown = await fixture.run(
      favoritesSet({ person: 'iara', films: ['tt0000001'] }),
    )

    expect(twice.output).toMatchObject({ error: { code: 'invalid_usage' } })
    expect(unknown.output).toMatchObject({
      error: { code: 'unknown_target' },
    })
  })

  test('they do not change her Recomendação', async () => {
    const fixture = useFixture()
    const before = await fixture.ok(recommend({ attendees: ['dono'] }))

    await fixture.ok(
      favoritesSet({ person: 'dono', films: [PORAO, 'tt9000601'] }),
    )

    expect(await fixture.ok(recommend({ attendees: ['dono'] }))).toEqual(before)
  })
  test('a Pessoa taken out takes her Favoritos with her', async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Zeca', aliases: [], owner: false }))
    await fixture.ok(favoritesSet({ person: 'zeca', films: [FAROL] }))

    await fixture.ok(personDelete({ person: 'zeca' }))

    expect(existsSync(join(fixture.data, 'favorites/zeca.json'))).toBe(false)
  })
})
