import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { tvHeadlines } from './news-headlines.ts'
import { finderClient } from './client.ts'
import {
  actionKeys,
  crewCredit,
  creditTab,
  filmographyPage,
  filmographyGroup,
  restorePoster,
  titleTabs,
  showAction,
  seasonFor,
  withSeason,
  seasonStart,
  earlierEpisodes,
  breakdownLines,
  reasonsOn,
  type TitleYou,
  filledFilm,
  firstNames,
  moreNames,
  themeFilters,
} from './title-page.ts'
import {
  drawnPicture,
  reasonLabel,
  splitReasons,
  type ReasonPicture,
} from './title-reasons.ts'
import { titleFacts } from './title-facts.ts'
import type { Film } from './screens.tsx'
import { WATCH, offerGroups, type WatchOffers } from './watch-offers.ts'

await test('Como chegamos nisso says each step, and one sentence without neighbours', () => {
  const breakdown = {
    person: 'iara',
    film: 'tt9000601',
    neighbors: 6,
    raters: 2,
    prediction: {
      spread: { min: 6, median: 7, max: 8 },
      sharedFilms: 12.4,
      raw: 7.2,
      value: 6.87,
      calibration: { films: 20, shift: -0.33 },
      confidence: {
        value: 0.42,
        deviation: 1.1,
        residual: 0,
        margin: 1,
        safe: 5.08,
      },
    },
  }
  assert.deepEqual(breakdownLines(breakdown).slice(0, 5), [
    '2 de 6 pessoas de gosto parecido deram nota a este título.',
    'Na sua escala, dariam de 3 a 4 estrelas; no meio, 3,5.',
    'Cada uma tem por volta de 12 títulos em comum com você.',
    'Com só duas pessoas, a confiança fica baixa: elas não dizem quanto as outras discordariam.',
    'Antes da Calibração: 3,6 · depois: 3,4, que arredondamos para 3,5 estrelas.',
  ])
  assert.equal(
    breakdownLines(breakdown)[5],
    'Seus vizinhos dão notas mais altas que você: descontamos 0,2 estrela.',
  )
  assert.match(
    breakdownLines(breakdown)[6] ?? '',
    /^Confiança: 42%\. É a chance de a sua nota ficar a até 0,5 estrela desta: .*variam 0,6 estrela /,
  )
  assert.match(
    breakdownLines(breakdown)[7] ?? '',
    /^Nota segura: 2,5 estrelas,/,
  )
  assert.deepEqual(breakdownLines({ ...breakdown, prediction: null }), [
    'Hoje não há vizinhos de gosto que bastem para explicar esta nota.',
  ])
})

await test('Onde assistir groups the offers, free and with ads together, each service once', () => {
  const netflix = { id: 8, name: 'Netflix', logo: null }
  const pluto = { id: 300, name: 'Pluto TV', logo: null }
  const watch: WatchOffers = {
    link: null,
    checkedOn: '2026-12-08',
    flatrate: [netflix],
    free: [pluto],
    ads: [pluto],
    rent: [],
    buy: [],
  }
  assert.deepEqual(offerGroups(watch), [
    { label: 'assinatura', offers: [netflix] },
    { label: 'grátis ou com anúncios', offers: [pluto] },
  ])
  assert.equal(WATCH.checked(watch.checkedOn), 'conferido em 8 dez')
})

await test('the app reads the title page and runs its actions for the profile', async () => {
  const asked: unknown[] = []
  const page = { id: 'tt9055801', about: { imdbUrl: 'https://imdb' } }
  const client = finderClient(async (path, body) => {
    asked.push([path, body])
    return path === 'titulo' ? page : { notice: 'Veto tirado.', page }
  })
  assert.deepEqual(await client.title('bruno', 'tt9055801'), page)
  await client.titleAction('bruno', 'tt9055801', {
    kind: 'unveto',
    id: 'veto:abc',
    text: 'nunca mais',
  })
  await client.titleAction('bruno', 'tt9055801', { kind: 'want' })
  assert.deepEqual(asked.slice(1), [
    [
      'acao',
      {
        person: 'bruno',
        film: 'tt9055801',
        acao: 'remover-veto',
        id: 'veto:abc',
      },
    ],
    ['acao', { person: 'bruno', film: 'tt9055801', acao: 'quero-ver' }],
  ])
  await assert.rejects(client.title('bruno', 'tt0000001'))
})

await test('a page a link opens takes from the page what its card lacks, and a card keeps its own facts', () => {
  const header = {
    poster: 'https://image.tmdb.org/t/p/w500/z.jpg',
    seasons: 1,
    runtimeMinutes: 24,
    imdbRating: 8.8,
    genres: ['Ação', 'Aventura', 'Animação'],
  }
  const linked = {
    id: 'tt0121220',
    title: 'Dragon Ball Z',
    year: 1989,
    kind: 'show' as const,
    anime: true,
  }
  const film = filledFilm<Film>({ ...linked, poster: null }, { header })
  assert.equal(film.poster, header.poster)
  assert.equal(
    titleFacts(film),
    'Anime · 1989 · 1 temporada · 24min · IMDb 8,8',
  )
  assert.deepEqual(film.genres, header.genres)
  assert.equal(
    filledFilm({ ...linked, poster: 'hers.jpg' }, { header }).poster,
    'hers.jpg',
  )
  // The player gives a name alone (#3709).
  const played = { id: linked.id, title: linked.title }
  assert.equal(filledFilm<Film>(played, { header, year: 1989 }).year, 1989)
  assert.equal(filledFilm(linked, { header, year: 1990 }).year, 1989)
  // Before the page comes, and one kept from before it had a header.
  assert.deepEqual(filledFilm(linked), linked)
  assert.deepEqual(filledFilm(linked, {}), linked)
})

await test('Parecidos are read under titulo, and a server from before them has none', async () => {
  const card = { id: 'tt9006716', title: 'Tinta e Papel' }
  const asked: unknown[] = []
  let answer: unknown = { titles: [card] }
  const client = finderClient(async (path, body) => {
    asked.push([path, body])
    return answer
  })
  assert.deepEqual(await client.similarTitles('bruno', 'tt9006701'), [card])
  assert.deepEqual(asked, [
    ['titulo', { person: 'bruno', film: 'tt9006701', part: 'similar' }],
  ])
  answer = { id: 'tt9006701', about: {} }
  assert.deepEqual(await client.similarTitles('bruno', 'tt9006701'), [])
})

await test("a card's trailer is asked once per profile and title, whatever the answer (#4004)", async () => {
  const asked: unknown[] = []
  let answer = async (): Promise<unknown> => ({ trailer: 'https://youtu.be/a' })
  const client = finderClient((path, body) => {
    asked.push([path, body])
    return answer()
  })
  const both = [
    client.cardTrailer('ana', 'tt1'),
    client.cardTrailer('ana', 'tt1'),
  ]
  assert.deepEqual(await Promise.all(both), [
    'https://youtu.be/a',
    'https://youtu.be/a',
  ])
  assert.deepEqual(asked, [
    ['titulo', { person: 'ana', film: 'tt1', part: 'trailer' }],
  ])
  // Teo's limit is his own: Ana's answer is not his.
  answer = () => Promise.reject(new Error('refused'))
  assert.equal(await client.cardTrailer('teo', 'tt1'), undefined)
  assert.equal(await client.cardTrailer('teo', 'tt1'), undefined)
  answer = async () => ({ trailer: null })
  assert.equal(await client.cardTrailer('ana', 'tt2'), undefined)
  // A server from before it answers with the page.
  answer = async () => ({ id: 'tt3', about: {} })
  assert.equal(await client.cardTrailer('ana', 'tt3'), undefined)
  assert.equal(asked.length, 4)
})

await test('the app asks for the whole crew under titulo, and a server from before it fails the read', async () => {
  const crew = [
    {
      title: 'Direção',
      people: [{ key: 1, name: 'Helena Prates', jobs: 'Direção, Roteiro' }],
    },
  ]
  const asked: unknown[] = []
  let answer: unknown = { crew }
  const client = finderClient(async (path, body) => {
    asked.push([path, body])
    return answer
  })
  assert.deepEqual(await client.fullCrew('bruno', 'tt9055801'), crew)
  assert.deepEqual(asked, [
    ['titulo', { person: 'bruno', film: 'tt9055801', part: 'crew' }],
  ])
  answer = { id: 'tt9055801', about: {} }
  await assert.rejects(client.fullCrew('bruno', 'tt9055801'))
})

await test('the Parecidos by theme are read under titulo, and a server from before them has none', async () => {
  const row = { tags: ['christmas'], label: 'Natal', titles: [] }
  const asked: unknown[] = []
  let answer: unknown = { themes: [row] }
  const client = finderClient(async (path, body) => {
    asked.push([path, body])
    return answer
  })
  assert.deepEqual(await client.similarThemes('bruno', 'tt9006701'), [row])
  assert.deepEqual(asked, [
    ['titulo', { person: 'bruno', film: 'tt9006701', part: 'themes' }],
  ])
  answer = { id: 'tt9006701', about: {} }
  assert.deepEqual(await client.similarThemes('bruno', 'tt9006701'), [])
})

await test('a theme opens Explorar with its tag, and themes together with all of theirs', () => {
  assert.deepEqual(themeFilters(['christmas']), { tag: 'christmas' })
  assert.deepEqual(themeFilters(['christmas', 'romance']), {
    tag: 'christmas,romance',
    todas_tags: 'sim',
  })
})

await test('Notícias are read under titulo, and a server from before them has none', async () => {
  const headline = {
    headline: 'Tinta e Papel review',
    byline: null,
    date: '2026-11-02',
    url: 'https://www.theguardian.com/film/2026/invented-1',
  }
  const asked: unknown[] = []
  const unsupported = [
    'https://www.theguardian.com.example.org/article',
    'https://www.theguardian.com@elsewhere.org/article',
    'http://www.theguardian.com/film',
    'https://www.theguardian.com/../conta',
    headline.url + '?src=x',
    headline.url + '#comments',
    headline.url + '%20',
  ].map((url) => ({ ...headline, url }))
  const valid = { ...headline, url: headline.url + '_A/' }
  assert.deepEqual(tvHeadlines([headline, ...unsupported, valid]), [
    headline,
    valid,
  ])
  let answer: unknown = { news: [headline] }
  const client = finderClient(async (path, body) => {
    asked.push([path, body])
    return answer
  })
  assert.deepEqual(await client.titleNews('bruno', 'tt9006701'), [headline])
  assert.deepEqual(asked, [
    ['titulo', { person: 'bruno', film: 'tt9006701', part: 'news' }],
  ])
  answer = { id: 'tt9006701', about: {} }
  assert.deepEqual(await client.titleNews('bruno', 'tt9006701'), [])
})

await test('a film opens on Sobre and a series on Episódios, and no tab is empty', () => {
  assert.deepEqual(titleTabs({ kind: 'film', cast: 3, similar: 0 }), [
    'about',
    'cast',
  ])
  assert.deepEqual(titleTabs({ kind: 'show', cast: 3, similar: 24 }), [
    'episodes',
    'about',
    'cast',
    'similar',
  ])
  assert.deepEqual(titleTabs({ kind: 'film', cast: 0, similar: 0 }), ['about'])
  assert.deepEqual(titleTabs({ kind: 'show', cast: 0, similar: 0 }), [
    'episodes',
    'about',
  ])
})

await test('a row of the Ficha shows three names and says how many wait', () => {
  const names = ['Ana', 'Bia', 'Caio', 'Davi', 'Eva']
  assert.deepEqual(firstNames(names), { shown: names.slice(0, 3), more: 2 })
  assert.deepEqual(firstNames(names.slice(0, 3)), {
    shown: names.slice(0, 3),
    more: 0,
  })
  assert.equal(moreNames(2), 'mais 2')
})

await test('show playback identifies the available episode without assuming completion', () => {
  const first = { episode: 'a', code: 'T1E1' }
  const next = { episode: 'b', code: 'T2E1' }
  const both = [first, next]
  const fresh = { watched: [], next: 'T1E1' }
  const following = { watched: ['a'], next: 'T2E1' }
  const done = { watched: ['a', 'b'], next: null }
  assert.equal(showAction(both, fresh).play?.label, 'Assistir T1E1')
  assert.equal(showAction(both, following).play?.label, 'Assistir T2E1')
  assert.equal(
    showAction([{ episode: 'c', code: 'T2E2' }], following).play?.label,
    'Assistir T2E2',
  )
  assert.equal(
    showAction(both, { ...done, interrupted: 'a' }).play?.label,
    'Continuar T1E1',
  )
  assert.equal(showAction(both, done).caughtUp, true)
  assert.equal(showAction([], done).caughtUp, false)
  assert.equal(showAction(both, undefined).caughtUp, false)
  assert.equal(showAction([first], following).caughtUp, true)
  assert.equal(showAction(both, { next: null, watched: ['b'] }).caughtUp, false)
})

await test('browse a long series from the interruption, next episode or first season', () => {
  const seasons = Array.from({ length: 80 }, (_, i) => ({
    number: i + 1,
    episodes: [{ episode: String(i), code: 'T' + (i + 1) + 'E1' }],
  }))
  const viewer = { interrupted: '72', next: 'T8E1' }
  assert.equal(seasonFor(seasons, undefined, viewer)?.number, 73)
  assert.equal(seasonFor(seasons, 4, viewer)?.number, 4)
  assert.equal(
    seasonFor(seasons, undefined, { ...viewer, interrupted: 'gone' })?.number,
    8,
  )
  assert.equal(seasonFor(seasons)?.number, 1)
})

await test('the season she was sent to is there before its episodes are (#4086)', () => {
  const seasons = [1, 3].map((number) => ({ number, episodes: ['e'] }))
  assert.deepEqual(withSeason(seasons, 2), [
    seasons[0],
    { number: 2, episodes: [] },
    seasons[1],
  ])
  assert.equal(withSeason(seasons, 3), seasons)
  assert.equal(withSeason(seasons), seasons)
  // A show with no episode at all says so instead.
  assert.deepEqual(withSeason([], 1), [])
})

await test('a season opens on the episode she stopped in, else on her next one', () => {
  const episodes = [1, 2, 3, 4].map((n) => ({
    episode: String(n),
    code: 'T1E' + n,
  }))
  assert.equal(seasonStart(episodes, { next: 'T1E3' }), 2)
  assert.equal(seasonStart(episodes, { interrupted: '2', next: 'T1E3' }), 1)
  // Another season, a show she finished, and nobody watching.
  assert.equal(seasonStart(episodes, { interrupted: '9', next: 'T2E1' }), 0)
  assert.equal(seasonStart(episodes, { next: null }), 0)
  assert.equal(seasonStart(episodes), 0)
  assert.equal(earlierEpisodes(1), 'Ver o episódio anterior')
  assert.equal(earlierEpisodes(3), 'Ver os 3 episódios anteriores')
})

await test('an action and its undo are one button, so the focus stays on it (#2884)', () => {
  const veto = (id: string) => ({ kind: 'unveto' as const, id, text: 'Não' })
  assert.deepEqual(actionKeys([{ kind: 'want' }, { kind: 'veto' }]), [
    'want',
    'veto',
  ])
  assert.deepEqual(actionKeys([{ kind: 'unwant' }, veto('1'), veto('2')]), [
    'want',
    'veto',
    'veto 2',
  ])
})

await test('her reasons are in sections by side, and a page from before #3825 gives its old lines', () => {
  const old: TitleYou = {
    facts: [],
    whyTitle: 'O que o Finder sabe',
    why: [
      {
        text: 'dirigido por Helena Prates',
        source: 'Wikidata',
      },
      { text: 'Você deu 3 a Névoa (2011)', against: true },
    ],
    actions: [],
  }
  assert.deepEqual(reasonsOn(old), [
    {
      title: 'Por que você vai gostar',
      lines: [{ text: 'dirigido por Helena Prates', source: 'Wikidata' }],
    },
    {
      title: 'Por que você pode não gostar',
      against: true,
      lines: [{ text: 'Você deu 3 a Névoa (2011)' }],
    },
  ])
  assert.deepEqual(
    reasonsOn({ ...old, watched: true }).map(({ title }) => title),
    ['O que combina com você', 'O que não combina com você'],
  )
  // The server's own answer wins, and none is no section.
  assert.deepEqual(reasonsOn({ ...old, reasons: [] }), [])
})

await test('a card draws a face, else the titles she rated, else the icon of where it comes from', () => {
  const cais = { id: 'tt1', title: 'Cais (2010)' }
  const nevoa = { id: 'tt2', title: 'Névoa (2011)' }
  const person = {
    kind: 'person' as const,
    person: 'Q1',
    titles: [cais, nevoa],
  }
  const drawn = (broken: readonly string[], picture?: ReasonPicture) => {
    const { face, titles, icon } = drawnPicture(picture, broken)
    return face ?? (titles.length > 0 ? titles.map(({ id }) => id) : icon)
  }
  assert.equal(drawn([], person), 'Q1')
  assert.deepEqual(drawn(['Q1'], person), ['tt1', 'tt2'])
  assert.deepEqual(drawn(['Q1', 'tt1'], person), ['tt2'])
  assert.equal(drawn(['Q1', 'tt1', 'tt2'], person), 'you')
  assert.equal(drawn([], { kind: 'people' }), 'people')
  assert.equal(drawn(['tt1'], { kind: 'titles', titles: [cais] }), 'film')
  assert.equal(drawn([]), 'film')
})

await test('a card says the titles of its posters that its sentence does not name', () => {
  const titles = [
    { id: 'tt1', title: 'Cais (2010)' },
    { id: 'tt2', title: 'Névoa (2011)' },
  ]
  const text = 'Você deu nota a 6 filmes da série Faróis: média 8,9.'
  assert.equal(
    reasonLabel({ text }, { titles }),
    `${text} Entre eles, Cais (2010) e Névoa (2011).`,
  )
  assert.equal(reasonLabel({ text }, { titles: [] }), text)
  const named = 'Você deu 9 a Cais (2010), também com Rita Lobo.'
  assert.equal(
    reasonLabel({ text: named }, { titles: titles.slice(0, 1) }),
    named,
  )
})

await test('three reasons are in sight and the others wait', () => {
  const lines = ['a', 'b', 'c', 'd', 'e'].map((text) => ({ text }))
  assert.deepEqual(splitReasons(lines), {
    shown: lines.slice(0, 3),
    rest: lines.slice(3),
  })
  assert.deepEqual(splitReasons(lines.slice(0, 3)).rest, [])
})

await test('returning to a vanished last page reads the last available filmography page', async () => {
  for (const [total, expected] of [
    [24, 12],
    [12, 0],
    [0, 0],
  ] as const) {
    const offsets: number[] = []
    const read = async (offset: number) => {
      offsets.push(offset)
      return {
        name: 'Helena',
        size: 12,
        total,
        titles: offset < total ? [{ id: 'tt1', title: 'Cais' }] : [],
      }
    }
    const page = await filmographyPage(read, 24)
    assert.equal(page.offset, expected)
    assert.deepEqual(offsets, [24, expected])
    assert.equal(page.data.titles.length, total ? 1 : 0)
  }
})

await test('the phone brings the picked bottom row below a long biography back into view once', () => {
  const viewport = 320
  const restore = restorePoster()
  // Twelve posters, three per row, after 740 px of biography.
  assert.equal(restore.poster(3 * 190), undefined)
  const top = restore.grid(740) ?? 0
  assert.ok(top <= 1310 && top + viewport >= 1500)
  assert.equal(restore.grid(740), undefined)
  assert.equal(restore.poster(570), undefined)
})

await test('a filmography follows membership across renders and changes with the group', () => {
  const group = filmographyGroup(['bruno', 'teo'])
  assert.equal(filmographyGroup(['teo', 'bruno']), group)
  assert.notEqual(filmographyGroup(['bruno', 'ana']), group)
  assert.notEqual(filmographyGroup(['bruno']), group)
  assert.notEqual(
    filmographyGroup(['bruno', 'bruno']),
    filmographyGroup(['bruno']),
  )
})

await test('a filmography request partitions posters by everyone watching, including on later pages', async () => {
  const requests: unknown[] = []
  const client = finderClient(async (action, body) => {
    requests.push([action, body])
    return { filmography: { name: 'Marina', titles: [], size: 12, total: 0 } }
  })
  await client.filmography('bruno', 'tt1', 'Q1', 12, ['teo', 'bruno'])
  await client.filmography(
    'bruno',
    'tt1',
    'Q1',
    12,
    ['teo', 'bruno'],
    'roteiro',
  )
  await client.filmography('bruno', 'tt1', 'Q1', 12)
  const solo = {
    person: 'bruno',
    film: 'tt1',
    part: 'filmography',
    credit: 'Q1',
    offset: 12,
  }
  assert.deepEqual(requests, [
    ['titulo', { ...solo, attendees: ['teo', 'bruno'] }],
    ['titulo', { ...solo, roleFilter: 'roteiro', attendees: ['teo', 'bruno'] }],
    ['titulo', solo],
  ])
})

await test('a linked crew member opens a native visit that returns to Sobre after a poster', () => {
  const person = { key: 1, name: 'Helena', jobs: 'Direção' }
  assert.equal(crewCredit(person), undefined)
  const visit = crewCredit({ ...person, id: 'Q1', photo: 'portrait' })
  assert.ok(visit)
  assert.deepEqual(visit, {
    id: 'Q1',
    name: 'Helena',
    photo: 'portrait',
    offset: 0,
    crew: true,
  })
  assert.equal(creditTab({ ...visit, picked: 'tt2' }), 'about')
  assert.equal(creditTab({ id: 'Q1', name: 'Helena', offset: 0 }), 'cast')
})
