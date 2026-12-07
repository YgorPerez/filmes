// The Link da Sessão's loaders (#376, #646, #935): the page's title says
// what the link opened (a Presente's films, the picker, "Tenho um código"
// or why it no longer opens), the chat preview names who calls, and the
// films page reads the Quem já viu? grid only before she pressed Pronto.
// The server functions are faked: their own tests run the engine.
import { isRedirect } from '@tanstack/react-router'
import { describe, expect, it, vi } from 'vite-plus/test'
import { Route as QuickReaction } from '#/routes/como-foi/$sessao/$pessoa/index'
import { Route as Participate } from '#/routes/participar'
import { Route as LinkFilms } from '#/routes/participar/index'
import { Route as Vote } from '#/routes/participar/votar'
import { JOIN_CODE } from '#/ui/join-code.copy'
import { QUICK_REACTION } from '#/ui/quick-reaction.copy'
import { PARTICIPATION } from '#/ui/session-link.copy'

const answers = vi.hoisted(() => ({
  link: { link: null, closed: null } as unknown,
  seen: [] as string[],
  deck: [] as string[],
  reaction: { state: 'expired' } as unknown,
}))

vi.mock('#/content/session-link', async (original) => ({
  ...(await original<object>()),
  readSessionLink: () => Promise.resolve(answers.link),
  readLinkSeenCheck: (input: { data: object }) => {
    answers.seen.push(JSON.stringify(input.data))
    return Promise.resolve({ people: [] })
  },
  readVoteDeck: (input: { data: object }) => {
    answers.deck.push(JSON.stringify(input.data))
    return Promise.resolve({ films: [] })
  },
}))
vi.mock('#/content/quick-reaction', async (original) => ({
  ...(await original<object>()),
  readQuickReaction: () => Promise.resolve(answers.reaction),
}))

type Fn = (context: object) => unknown
const option = (route: { options: object }, name: string) =>
  (route.options as Record<string, unknown>)[name] as Fn

const VIEW = {
  session: 's1',
  owner: 'Bruno',
  attendees: [{ name: 'Bruno' }, { name: 'Iara' }],
  selected: null as unknown,
}

describe('the link’s page', () => {
  const titleOf = (context: object) =>
    option(Participate, 'loader')({ context }) as {
      covers: boolean
      title: string
      preview: { title: string; description: string } | null
    }

  it('reads the link before the page, and knows a page with no link at all', async () => {
    answers.link = { link: VIEW, closed: null }
    const context = (await option(
      Participate,
      'beforeLoad',
    )({
      search: { sessao: 's1', chave: 'k' },
      location: { pathname: '/participar' },
    })) as Record<string, unknown>
    expect(context).toMatchObject({ participation: VIEW, typing: false })
    const none = (await option(
      Participate,
      'beforeLoad',
    )({ search: {}, location: { pathname: '/participar' } })) as Record<
      string,
      unknown
    >
    expect(none.typing).toBe(true)
  })

  it('names what it opened, and previews who calls', () => {
    const picker = titleOf({ participation: VIEW, closed: null, typing: false })
    expect(picker.title).toBe(PARTICIPATION.pick)
    expect(picker.covers).toBe(true)
    expect(picker.preview).toEqual(
      PARTICIPATION.preview('Bruno', ['Bruno', 'Iara']),
    )
    const head = option(Participate, 'head')({ loaderData: picker }) as {
      meta: object[]
    }
    expect(head.meta).toHaveLength(3)

    const chosen = titleOf({
      participation: { ...VIEW, selected: { person: 'iara' } },
      closed: null,
      typing: false,
    })
    expect(chosen).toMatchObject({
      title: PARTICIPATION.films,
      covers: false,
    })
  })

  it('says why a link no longer opens, and asks for a code without one', () => {
    const titled = (closed: unknown, typing = false) =>
      titleOf({ participation: null, closed, typing }).title
    expect(titled(null, true)).toBe(JOIN_CODE.title)
    expect(titled('deleted')).toBe(PARTICIPATION.unavailable.deleted)
    expect(titled({ film: 'Cais 3' })).toBe(PARTICIPATION.unavailable.closed)
    expect(titled(null)).toBe(PARTICIPATION.unavailable.broken)
    const head = option(
      Participate,
      'head',
    )({
      loaderData: titleOf({ participation: null, closed: null, typing: false }),
    }) as { meta: object[] }
    expect(head.meta).toEqual([])
  })
})

describe('the link’s films page', () => {
  it('keeps only an answer and a film id it knows', () => {
    const search = option(LinkFilms, 'validateSearch') as (
      search: object,
    ) => Record<string, unknown>
    expect(search({ vistos: 'feito', indicado: 'tt9000301' })).toMatchObject({
      vistos: 'feito',
      indicado: 'tt9000301',
    })
    expect(search({ vistos: 'x', indicado: 'Q1' })).toMatchObject({
      vistos: undefined,
      indicado: undefined,
    })
    expect(
      option(
        LinkFilms,
        'loaderDeps',
      )({
        search: { sessao: 's1', chave: 'k', presente: 'iara', vistos: 'feito' },
      }),
    ).toEqual({ sessao: 's1', chave: 'k', presente: 'iara', vistos: 'feito' })
  })

  it('reads the grid until she pressed Pronto', async () => {
    answers.seen = []
    const load = (vistos?: string) =>
      option(
        LinkFilms,
        'loader',
      )({ deps: { sessao: 's1', chave: 'k', presente: 'iara', vistos } })
    expect(await load()).toEqual({ seenCheck: { people: [] } })
    expect(answers.seen).toEqual([
      JSON.stringify({ sessao: 's1', chave: 'k', presente: 'iara' }),
    ])
    expect(await load('feito')).toEqual({ seenCheck: null })
    expect(answers.seen).toHaveLength(1)
  })
})

describe('the link’s swipe', () => {
  it('goes back to the films once Hoje é este closed the Votos', () => {
    const before = option(Vote, 'beforeLoad')
    let error: unknown
    try {
      before({
        context: {
          participation: { tonight: { confirmed: true } },
          home: '/participar?sessao=s1',
        },
      })
    } catch (thrown) {
      error = thrown
    }
    expect(isRedirect(error)).toBe(true)
    expect(
      before({ context: { participation: { tonight: null }, home: '/x' } }),
    ).toBeUndefined()
  })

  it('reads the deck of the Presente the address names', async () => {
    const search = { sessao: 's1', chave: 'k', presente: 'iara', fora: 'a' }
    const deps = option(Vote, 'loaderDeps')({ search })
    expect(deps).toMatchObject(search)
    expect(await option(Vote, 'loader')({ deps })).toEqual({ films: [] })
    expect(answers.deck).toEqual([JSON.stringify(search)])
  })
})

describe('the Como foi page', () => {
  const load = () =>
    option(
      QuickReaction,
      'loader',
    )({
      params: { sessao: 's1', pessoa: 'iara' },
      deps: { chave: 'k' },
    }) as Promise<{ title: string }>

  it('keeps only the answers it knows', () => {
    const search = option(QuickReaction, 'validateSearch') as (
      search: object,
    ) => Record<string, unknown>
    expect(search({ chave: 'k', mudar: '1', erro: 1 })).toMatchObject({
      chave: 'k',
      mudar: 1,
      erro: 1,
    })
    expect(search({ chave: 3, mudar: 'x', erro: 2 })).toMatchObject({
      chave: undefined,
      mudar: undefined,
      erro: undefined,
    })
    expect(
      option(QuickReaction, 'loaderDeps')({ search: { chave: 'k' } }),
    ).toEqual({ chave: 'k' })
  })

  it('names the film, a link that expired, or no film yet', async () => {
    answers.reaction = { state: 'expired' }
    expect((await load()).title).toBe(QUICK_REACTION.expired)
    answers.reaction = { state: 'no_film' }
    expect((await load()).title).toBe(QUICK_REACTION.noFilm)
    answers.reaction = {
      state: 'film',
      film: { title: 'Cais 3' },
      name: 'Iara',
    }
    expect((await load()).title).toBe(QUICK_REACTION.ask('Cais 3', 'Iara'))
  })
})
