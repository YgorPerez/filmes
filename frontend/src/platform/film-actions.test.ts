import { filmActionInput } from '#/content/catalog-inputs'
import { command } from '../../test/domain-command'
// The film page's actions (#473) on the real engine fixture: each form
// posts as the logged-in Dono, and the page reads the change back.
import { makeEngine, type Engine } from '@filmes/engine'
import { describe, expect, it } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { filmAction } from './film-actions'
import { filmPageFor } from './film-page'
import type { Owner } from './owners'
import { peopleFromEngine } from './people'

const BRUNO: Owner = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
  admin: false,
}
const ORIGIN = 'http://localhost'
// Porão Escuro: in the Catálogo, and Bruno never saw it.
const FILM = 'tt9001801'

const post = (fields: Record<string, string>, origin = ORIGIN) => {
  const body = new URLSearchParams(fields)
  return command(filmActionInput, {
    headers: { Origin: origin },
    fields: body,
  })
}

/** Posts each form in turn on one engine and gives where each went, and
 * the viewer's part of the page after them. */
const act = async (fixture: Fixture, ...forms: Record<string, string>[]) => {
  const engine: Engine = makeEngine(fixture.vars)
  try {
    const people = peopleFromEngine(engine)
    const locations: (string | undefined)[] = []
    for (const fields of forms) {
      const response = await filmAction(
        post(fields),
        FILM,
        BRUNO,
        people,
        ORIGIN,
      )
      locations.push(response.to)
    }
    const page = await filmPageFor(engine.run, FILM, BRUNO.person)
    if (page === null || page === 'unknown') throw new Error('no page')
    return { locations, viewer: page.viewer }
  } finally {
    await engine.dispose()
  }
}

describe('filmAction', () => {
  it('gives a Nota, and a second one changes it in place', async () => {
    const first = await act(useFixture(), { acao: 'nota', nota: '6' })
    expect(first.locations).toEqual([`/filme/${FILM}?feito=nota`])
    expect(first.viewer?.rating).toMatchObject({ value: 6 })

    const changed = await act(
      useFixture(),
      { acao: 'nota', nota: '6' },
      // The page sends the current Nota's fato_id with the new one.
      { acao: 'nota', nota: '9', substitui: first.viewer!.rating!.id },
    )
    expect(changed.locations[1]).toBe(`/filme/${FILM}?feito=nota`)
    expect(changed.viewer?.rating).toMatchObject({ value: 9 })
  })

  it('a Nota is a watch of today; the watch form changes its day, what she thought and "só eu" and keeps its id (#1742)', async () => {
    const fixture = useFixture()
    const rated = await act(fixture, { acao: 'nota', nota: '8' })
    const id = rated.viewer!.rating!.id
    expect(rated.viewer?.rating?.watch).toEqual({
      watched: '2026-11-20',
      text: null,
      spoiler: false,
      private: false,
      rewatch: false,
    })

    const changed = await act(fixture, {
      acao: 'vez',
      id,
      dia: '15/11/2026',
      achou: 'Lindo até o fim.',
      spoiler: 'sim',
      'so-eu': 'sim',
      revisto: 'sim',
    })
    expect(changed.locations).toEqual([`/filme/${FILM}?feito=vez`])
    expect(changed.viewer?.rating).toMatchObject({
      id,
      value: 8,
      watch: {
        watched: '2026-11-15',
        text: 'Lindo até o fim.',
        spoiler: true,
        private: true,
        rewatch: true,
      },
    })

    const forgot = await act(fixture, {
      acao: 'vez',
      id,
      'nao-lembro': 'sim',
    })
    expect(forgot.viewer?.rating?.watch).toEqual({
      watched: null,
      text: null,
      spoiler: false,
      private: false,
      rewatch: false,
    })
  })

  it('refuses a watch day out of the calendar or still to come', async () => {
    const fixture = useFixture()
    const rated = await act(fixture, { acao: 'nota', nota: '8' })
    const id = rated.viewer!.rating!.id

    const { locations } = await act(
      fixture,
      { acao: 'vez', id, dia: '31/02/2026' },
      { acao: 'vez', id, dia: '21/11/2026' },
    )
    expect(locations).toEqual([
      `/filme/${FILM}?erro=pedido`,
      `/filme/${FILM}?erro=pedido`,
    ])
  })

  it('no longer records a Já vi with no Nota nor a Já vi mas reveria: only the swipe does (#1542)', async () => {
    const { locations, viewer } = await act(
      useFixture(),
      { acao: 'visto' },
      { acao: 'reveria' },
    )
    expect(locations).toEqual([
      `/filme/${FILM}?erro=pedido`,
      `/filme/${FILM}?erro=pedido`,
    ])
    expect(viewer?.seen).toBeNull()
  })

  it('vetoes the film, "nunca mais" by default, and takes the Veto out', async () => {
    const vetoed = await act(useFixture(), { acao: 'vetar', texto: '' })
    expect(vetoed.locations).toEqual([`/filme/${FILM}?feito=vetado`])
    const [veto] = vetoed.viewer!.vetoes
    expect(veto).toMatchObject({ text: 'nunca mais', onFilm: true })

    const removed = await act(
      useFixture(),
      { acao: 'vetar', texto: '' },
      { acao: 'remover-veto', id: veto!.id },
    )
    expect(removed.locations[1]).toBe(`/filme/${FILM}?feito=veto-removido`)
    expect(removed.viewer?.vetoes).toEqual([])
  })
})

describe('filmAction declarations', () => {
  it('records a Declarado on the film, for or against', async () => {
    const stated = await act(useFixture(), {
      acao: 'declarar',
      texto: 'odiei o final',
      lado: 'contra',
    })
    expect(stated.locations).toEqual([`/filme/${FILM}?feito=declarado`])
    expect(stated.viewer?.statements).toMatchObject([
      { text: 'odiei o final', reaction: 'dislike' },
    ])
  })

  it('records the misto with no side, and Editar changes the Declarado in place (#1542)', async () => {
    const misto = await act(useFixture(), {
      acao: 'declarar',
      texto: 'bonito, mas longo',
      lado: 'misto',
    })
    expect(misto.locations).toEqual([`/filme/${FILM}?feito=declarado`])
    const [said] = misto.viewer!.statements
    expect(said).toMatchObject({ text: 'bonito, mas longo', reaction: null })

    const edited = await act(
      useFixture(),
      { acao: 'declarar', texto: 'bonito, mas longo', lado: 'misto' },
      {
        acao: 'declarar',
        texto: 'longo, e valeu cada minuto',
        lado: 'a-favor',
        substitui: said!.id,
      },
    )
    expect(edited.locations[1]).toBe(`/filme/${FILM}?feito=declarado`)
    expect(edited.viewer?.statements).toMatchObject([
      { text: 'longo, e valeu cada minuto', reaction: 'like' },
    ])
  })
})

describe('filmAction watchlist', () => {
  it('puts the film on her Lista do filmes, again changes nothing, and takes it off (#970)', async () => {
    const listed = await act(
      useFixture(),
      { acao: 'quero-ver' },
      { acao: 'quero-ver' },
    )
    expect(listed.locations).toEqual([
      `/filme/${FILM}?feito=na-lista`,
      `/filme/${FILM}?feito=igual`,
    ])
    expect(listed.viewer?.watchlist).toMatchObject({ source: 'filmes' })

    const off = await act(
      useFixture(),
      { acao: 'quero-ver' },
      { acao: 'tirar-da-lista' },
      { acao: 'tirar-da-lista' },
    )
    expect(off.locations.slice(1)).toEqual([
      `/filme/${FILM}?feito=fora-da-lista`,
      // Off every list of hers already.
      `/filme/${FILM}?erro=item`,
    ])
    expect(off.viewer?.watchlist).toBeNull()
  })
})

describe('filmAction invalid requests', () => {
  it('refuses a form the page never sends, and a Veto already gone', async () => {
    const { locations } = await act(
      useFixture(),
      { acao: 'nota', nota: '11' },
      { acao: 'declarar', texto: 'bom' },
      { acao: 'remover-veto', id: 'vetos:000000000000' },
    )
    expect(locations).toEqual([
      `/filme/${FILM}?erro=pedido`,
      `/filme/${FILM}?erro=pedido`,
      `/filme/${FILM}?erro=item`,
    ])
  })

  it('sends whoever is not a Dono to the login, and refuses another site', async () => {
    const people = peopleFromEngine(makeEngine({}))
    const login = await filmAction(
      post({ acao: 'quero-ver' }),
      FILM,
      null,
      people,
      ORIGIN,
    )
    const other = await filmAction(
      post({ acao: 'quero-ver' }, 'https://outro.example'),
      FILM,
      BRUNO,
      people,
      ORIGIN,
    )
    expect(login.to).toBe('/entrar')
    expect(other.status).toBe(403)
  })
})
