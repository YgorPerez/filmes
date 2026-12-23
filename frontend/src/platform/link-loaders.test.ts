// The Link da Sessão's loaders (#376, #646, #935): the page's title says what the link opened (a Presente's films,
// the picker, "Tenho um código" or why it no longer opens), the chat preview names who calls, and the films page
// reads the Quem já viu? grid apart (#1059), on the server, only before she pressed Pronto. The server functions are
// faked: their own tests run the engine.
import { QueryClient } from '@tanstack/react-query'
import { isRedirect } from '@tanstack/react-router'
import { describe, expect, it, vi } from 'vite-plus/test'
import { Route as QuickReaction } from '#/routes/como-foi/$sessao/$pessoa/index'
import { Route as Participate } from '#/routes/participar'
import { Route as LinkFilms } from '#/routes/participar/index'
import { Route as Vote } from '#/routes/participar/votar'
import { JOIN_CODE } from '#/ui/import-status'
import { QUICK_REACTION } from '#/ui/quick-reaction-labels'
import { PARTICIPATION } from '#/ui/billboard-lines'
import { cardVersion } from '#/ui/link-preview'
import { quickReactionCard } from '#/ui/quick-reaction-preview'

const answers = vi.hoisted(() => ({
  link: { link: null, closed: null } as unknown,
  asked: [] as string[],
  seen: [] as string[],
  deck: [] as string[],
  reaction: { state: 'expired' } as unknown,
}))

vi.mock('#/content/session-link', async (original) => ({
  ...(await original<object>()),
  readSessionLink: (input: { data: object }) => {
    answers.asked.push(JSON.stringify(input.data))
    return Promise.resolve(answers.link)
  },
  readLinkSeenCheck: (input: { data: object }) => {
    answers.seen.push(JSON.stringify(input.data))
    return Promise.resolve(null)
  },
  readVoteDeck: (input: { data: object }) => {
    answers.deck.push(JSON.stringify(input.data))
    return Promise.resolve({ films: [] })
  },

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
    option(
      Participate,
      'loader',
    )({ context: { origin: 'https://f.example', ...context } }) as {
      covers: boolean
      title: string
      meta: { property?: string; content?: string }[]
    }
  /** The page's tags, as the loader built them and `head` writes them. */
  const headOf = (context: object) =>
    (
      option(Participate, 'head')({ loaderData: titleOf(context) }) as {
        meta: { property?: string; content?: string }[]
      }
    ).meta
  const tagOf =
    (meta: { property?: string; content?: string }[]) => (key: string) =>
      meta.find((m) => m.property === key)?.content

  it('reads the link before the page, and knows a page with no link at all', async () => {
    answers.link = { link: VIEW, closed: null }
    const context = (await option(
      Participate,
      'beforeLoad',
    )({
      search: { sessao: 's1', chave: 'k' },
      location: { pathname: '/participar', search: {} },
      context: { queryClient: new QueryClient() },
    })) as Record<string, unknown>
    expect(context).toMatchObject({ participation: VIEW, typing: false })
    const none = (await option(
      Participate,
      'beforeLoad',
    )({
      search: {},
      location: { pathname: '/participar', search: {} },
      context: { queryClient: new QueryClient() },
    })) as Record<string, unknown>
    expect(none.typing).toBe(true)
  })

  it('names what it opened, and previews who calls', () => {
    const picker = titleOf({ participation: VIEW, closed: null, typing: false })
    expect(picker.title).toBe(PARTICIPATION.pick)
    expect(picker.covers).toBe(true)
    const card = {
      path: '/cartao/sessao.jpg?sessao=s1&chave=c',
      shows: { revision: 1, owner: 'Bruno', films: [] },
    }
    const tag = tagOf(
      headOf({ participation: VIEW, closed: null, typing: false, card }),
    )
    const preview = PARTICIPATION.preview('Bruno', ['Bruno', 'Iara'])
    expect(tag('og:title')).toBe(preview.title)
    expect(tag('og:description')).toBe(preview.description)
    // The card's own key, never the link's: `og:url` is the bare page.
    expect(tag('og:url')).toBe('https://f.example/participar')
    expect(tag('og:image')).toBe(
      `https://f.example${card.path}&v=${cardVersion(card.shows)}`,
    )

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
    expect(
      headOf({ participation: null, closed: null, typing: false }),
    ).toEqual([])
  })

  it('previews "Tem um código de Sessão?" without a Sessão, on the default card', () => {
    const tag = tagOf(
      headOf({ participation: null, closed: null, typing: true }),
    )
    expect(tag('og:title')).toBe(JOIN_CODE.preview.title)
    expect(tag('og:description')).toBe(JOIN_CODE.preview.description)
    expect(tag('og:url')).toBe('https://f.example/participar')
    expect(tag('og:image')).toMatch(
      /^https:\/\/f\.example\/cartao\/finder\.jpg\?v=/u,
    )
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
  })

  it('reads the link without the grid, and the grid on her films page until she pressed Pronto', async () => {
    answers.link = { link: VIEW, closed: null }
    answers.asked = []
    await option(
      Participate,
      'beforeLoad',
    )({
      search: { sessao: 's1', chave: 'k', presente: 'iara' },
      location: { pathname: '/participar', search: {} },
      context: { queryClient: new QueryClient() },
    })
    expect(JSON.parse(answers.asked[0]!)).toEqual({
      sessao: 's1',
      chave: 'k',
      presente: 'iara',
    })
    const films = async (vistos?: string) => {
      answers.seen = []
      await option(
        LinkFilms,
        'loader',
      )({
        context: {
          participation: { ...VIEW, version: 2, selected: { person: 'iara' } },
          queryClient: new QueryClient(),
        },
        location: {
          search: { sessao: 's1', chave: 'k', presente: 'iara', vistos },
        },
      })
      return answers.seen.map((data) => JSON.parse(data) as object)
    }
    expect(await films()).toEqual([
      { sessao: 's1', chave: 'k', presente: 'iara' },
    ])
    expect(await films('feito')).toEqual([])
  })
})

describe('shared film grid loading', () => {
  it('leaves the grid to the screen in the browser, so her films come first (#1059)', async () => {
    vi.stubGlobal('window', {})
    try {
      answers.seen = []
      await option(
        LinkFilms,
        'loader',
      )({
        context: {
          participation: { ...VIEW, version: 2, selected: { person: 'iara' } },
          queryClient: new QueryClient(),
        },
        location: { search: { sessao: 's1', chave: 'k', presente: 'iara' } },
      })
      expect(answers.seen).toEqual([])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('reads the link once for a preload and the tap that follows (#1041)', async () => {
    answers.link = { link: VIEW, closed: null }
    answers.asked = []
    const queryClient = new QueryClient()
    const open = () =>
      option(
        Participate,
        'beforeLoad',
      )({
        search: { sessao: 's1', chave: 'k', presente: 'iara' },
        location: { pathname: '/participar', search: {} },
        context: { queryClient },
      })
    await Promise.all([open(), open()])
    await open()
    expect(answers.asked).toHaveLength(1)
    // A post marks it stale: the next opening reads it again.
    await queryClient.invalidateQueries({ refetchType: 'none' })
    await open()
    expect(answers.asked).toHaveLength(2)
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
      context: { origin: 'https://f.example' },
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

describe('the Como foi page’s preview', () => {
  /** The page's tags as the loader and `head` write them for `view`. */
  const headOf = async (view: object) => {
    answers.reaction = view
    const loaderData = await option(
      QuickReaction,
      'loader',
    )({
      params: { sessao: 's1', pessoa: 'iara' },
      deps: { chave: 'k' },
      context: { origin: 'https://f.example' },
    })
    return (
      option(QuickReaction, 'head')({ loaderData }) as {
        meta: { property?: string; content?: string }[]
      }
    ).meta
  }

  it('names the film on its card, never the key nor her name', async () => {
    const film = { id: 'tt9000100', title: 'Cais 3', poster: null }
    const meta = await headOf({ state: 'film', name: 'Iara', film })
    const tag = (key: string) => meta.find((m) => m.property === key)?.content
    expect(tag('og:title')).toBe('Como foi Cais 3?')
    expect(tag('og:description')).toBe('Dá a nota em 1 toque')
    expect(tag('og:url')).toBe('https://f.example/como-foi/s1/iara')
    expect(tag('og:image')).toBe(
      `https://f.example/cartao/como-foi.jpg?filme=tt9000100&v=${cardVersion(
        quickReactionCard(film).shows,
      )}`,
    )
    expect(JSON.stringify(meta)).not.toMatch(/chave|Iara/u)
  })

  it('leaves the default card to a link without a film or that expired', async () => {
    expect(await headOf({ state: 'expired' })).toEqual([])
    expect(await headOf({ state: 'noFilm', tell: null, link: null })).toEqual(
      [],
    )
  })
})
