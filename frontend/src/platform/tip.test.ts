// The Dica's page (#1179): the choices of each step and, with the three
// chosen, one film for the Dono with its cover. Recorded TMDB offers: As
// Horas Lentas is on Netflix.
import { makeEngine } from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture'
import { RECORDED } from '../../../packages/engine/test/sources/support'
import { tipPage } from './tip'

const withEngine =
  (body: (engine: ReturnType<typeof makeEngine>) => Promise<void>) =>
  async () => {
    const engine = makeEngine({ ...useFixture().vars, ...RECORDED })
    try {
      await body(engine)
    } finally {
      await engine.dispose()
    }
  }

test(
  'before the three taps there is no film, only the choices',
  withEngine(async (engine) => {
    const page = await tipPage(engine, 'bruno', {
      tipo: 'filme',
      clima: 'azul',
      onde: 'casa:de-ninguem',
    })

    expect(page.draw).toBeNull()
    expect(page.search).toEqual({ tipo: 'filme' })
    expect(page.moods).toContain('leve')
    expect(page.moods).not.toContain('conhecido')
    // Casa do Bruno has no Serviço: it is not a place to ask for.
    expect(page.households).toEqual([])
  }),
)

test(
  'with the three, one film comes, and "Outra" gives another',
  withEngine(async (engine) => {
    const asked = { tipo: 'filme', clima: 'tanto-faz', onde: 'tanto-faz' }
    const page = await tipPage(engine, 'bruno', { ...asked, tipo: 'filme' })
    const film = page.draw?.film

    expect(film).toMatchObject({
      id: expect.stringMatching(/^tt/),
      title: expect.any(String),
      kind: 'film',
    })
    const other = await tipPage(engine, 'bruno', {
      ...asked,
      tipo: 'filme',
      fora: film!.id,
    })
    expect(other.draw?.after).toEqual([film!.id])
    expect(other.draw?.film?.id).not.toBe(film!.id)
    expect(other.draw?.left).toBe(page.draw!.left - 1)
  }),
)

test(
  'a service keeps only what it has, with where to watch',
  withEngine(async (engine) => {
    const page = await tipPage(engine, 'vera', {
      tipo: 'filme',
      clima: 'tanto-faz',
      onde: '8',
    })

    expect(page.draw?.film?.title).toBe('As Horas Lentas')
    expect(
      page.draw?.film?.providers?.flatrate.map((offer) => offer.name),
    ).toContain('Netflix')
  }),
)
