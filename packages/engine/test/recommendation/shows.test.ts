// A Recomendação of Séries de TV (#512, map #460 decisions 4 and 5): one
// kind per list, and the Restrições read a show by its episodes.
//
// The fixture's shows (LEIAME, "Séries de TV"): Vila Serena (45-minute
// episodes), O Vale Calado (55) and Estação Norte, whose runtime the IMDb
// does not give, with episodes of 29, 31 and 30 minutes.

import { describe, expect, test } from 'vite-plus/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  billboard,
  billboardModel,
  filmCard,
  filmCards,
  personState,
  recommendSession,
  sessionRedoRequest,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { RECORDINGS } from '../sources/support.ts'
import { engineRecommendation, film, titles } from './support.ts'

const SHOWS = ['Vila Serena', 'O Vale Calado', 'Estação Norte']

describe('a Recomendação of Séries de TV', () => {
  test('kind show returns only shows, with the Evidência for them', async () => {
    const fixture = useFixture()
    await fixture.ok(
      personState({
        person: 'bruno',
        text: 'adora Vila Serena',
        target: 'tt9050701',
        reaction: 'love',
      }),
    )

    const out = await engineRecommendation(fixture, {
      attendees: ['dono'],
      count: 10,
      kind: 'show',
    })

    expect(titles(out).toSorted()).toEqual(SHOWS.toSorted())
    const evidence = (title: string) =>
      out.films
        .find((f) => f.title === title)
        ?.evidence['bruno']?.map((e) => [e.text, e.kind])
    // A Declarado of love on a title reads as a seen one.
    expect(evidence('Vila Serena')).toEqual([['já viu', 'stated']])
    // Its creator, Leo Matos, also made Estação Norte (#509).
    expect(titles(out)[0]).toBe('Estação Norte')
    expect(evidence('Estação Norte')).toEqual([
      [
        'disse que ama Vila Serena (2019), também criada por Leo Matos',
        'stated',
      ],
      [
        'criada por Leo Matos, como 1 série a que deu nota alta: Vila Serena (2019)',
        'metadata',
      ],
    ])
  })

  test('without kind the list has only films', async () => {
    const out = await engineRecommendation(useFixture(), {
      attendees: ['dono'],
      count: 200,
    })

    expect(titles(out)).not.toContain('Vila Serena')
    expect(out.films.length).toBeGreaterThan(10)
  })
})

describe('the Restrições on a show', () => {
  test('the duration reads the episodes: the show’s runtime, else their median', async () => {
    const out = await engineRecommendation(useFixture(), {
      attendees: ['dono'],
      count: 10,
      kind: 'show',
      maxDuration: 50,
    })

    // O Vale Calado's episodes run 55 minutes.
    expect(titles(out).toSorted()).toEqual(['Estação Norte', 'Vila Serena'])
    const lines = (title: string) =>
      out.films
        .find((f) => f.title === title)
        ?.filmLines.filter((e) => e.text.includes('dentro do limite'))
        .map((e) => e.text)
    expect(lines('Vila Serena')).toEqual([
      'episódios de 45min, dentro do limite de 50min',
    ])
    // No runtime in the IMDb; episodes of 29, 31 and 30 minutes.
    expect(lines('Estação Norte')).toEqual([
      'episódios de 30min, dentro do limite de 50min',
    ])
  })

  test('maxDuration 60 keeps a show with 45-minute episodes', async () => {
    const out = await engineRecommendation(useFixture(), {
      attendees: ['dono'],
      count: 10,
      kind: 'show',
      maxDuration: 60,
    })

    expect(titles(out)).toContain('Vila Serena')
  })
})

describe('a Sessão of Séries de TV', () => {
  test('the version keeps the kind, and a refazer inherits it', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono'], count: 2, kind: 'show' }),
    )
    const id = opened.session.id
    const file = readFileSync(
      join(fixture.data, 'sessions', `${id}.md`),
      'utf8',
    )

    const redone = await fixture.ok(
      recommendSession({ attendees: ['dono'], session: id, swap: [] }),
    )

    expect(opened.kind).toBe('show')
    expect(file).toContain('kind: show')
    expect(titles(redone).every((t) => SHOWS.includes(t))).toBe(true)
    expect(redone.kind).toBe('show')
    expect(await fixture.ok(sessionRedoRequest(id))).toMatchObject({
      kind: 'show',
    })
  })

  test('a refazer cannot change the kind: the other kind is another Sessão', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono'], count: 2 }),
    )

    const outcome = await fixture.run(
      recommendSession({
        attendees: ['dono'],
        session: opened.session.id,
        kind: 'show',
      }),
    )

    expect(outcome).toMatchObject({
      exitCode: 2,
      output: { error: { code: 'invalid_usage' } },
    })
  })

  test('a Sessão of films writes no kind', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono'], count: 2 }),
    )
    const file = readFileSync(
      join(fixture.data, 'sessions', `${opened.session.id}.md`),
      'utf8',
    )

    expect(file).not.toContain('kind: show')
    expect(opened).not.toHaveProperty('kind')
  })
})

describe('the Cartaz of a Sessão of Séries de TV', () => {
  test('a show’s card says its seasons and its episodes’ runtime', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono'], count: 3, kind: 'show' }),
    )

    const model = await fixture.ok(
      billboardModel({ session: opened.session.id }),
    )
    const card = (title: string) => model.films.find((f) => f.title === title)

    expect(card('Vila Serena')?.show).toBe(
      'série · 3 temporadas · episódios de ~45 min',
    )
    // A miniseries; Estação Norte's runtime is its episodes' median.
    expect(card('O Vale Calado')?.show).toBe(
      'série · 1 temporada · episódios de ~55 min',
    )
    expect(card('Estação Norte')?.show).toBe(
      'série · 2 temporadas · episódios de ~30 min',
    )
    // The year and the genres stay chips; the runtime is the show line's.
    expect(card('Vila Serena')?.chips).not.toContain('45min')
  })

  test('a film’s card has no show line', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono'], count: 1 }),
    )

    const model = await fixture.ok(
      billboardModel({ session: opened.session.id }),
    )

    expect(model.films[0]).not.toHaveProperty('show')
  })

  test('the Cartaz of a show Sessão says its kind (#804)', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono'], count: 1, kind: 'show' }),
    )

    const model = await fixture.ok(
      billboardModel({ session: opened.session.id }),
    )

    expect(model.kind).toBe('show')
  })

  test('a film Sessão’s Cartaz carries no kind', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono'], count: 1 }),
    )

    const model = await fixture.ok(
      billboardModel({ session: opened.session.id }),
    )

    expect(model).not.toHaveProperty('kind')
  })
})

// TMDB for a show (#510): the recordings answer the /find with
// `tv_results` and the /tv/<id> endpoints; a request to /movie/<id> for a
// show finds a failing recording and the source warns.
//   Vila Serena (9501): pt-BR poster and overview, a pt-BR trailer, rated
//     16 in BR (TV-14 in the US).
//   O Vale Calado (9502): no pt-BR overview (the English one from
//     /tv/9502), TV-PG in the US, 15 in GB.
//   Estação Norte (9503): a poster, no overview, rated only in DE.
const TMDB = {
  FILMES_TMDB_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: RECORDINGS,
} as const

describe('TMDB for a Série de TV (#510)', () => {
  test('the card of a show: poster and synopsis from the tv lookup, the year range and the seasons', async () => {
    const card = await useFixture().ok(filmCard({ film: 'tt9050701' }), TMDB)

    expect(card).toMatchObject({
      title: 'Vila Serena',
      titlePt: null,
      kind: 'show',
      year: 2019,
      endYear: 2022,
      seasons: 3,
      poster: 'https://image.tmdb.org/t/p/w185/vIlAsErEnA9501.jpg',
      synopsis: expect.stringContaining('vila de pescadores'),
    })
    expect(card.attributions).toHaveLength(1)
  })

  test('a film’s card says it is a film, with no seasons', async () => {
    const card = await useFixture().ok(filmCard({ film: 'tt9000601' }))

    expect(card).toMatchObject({ kind: 'film', endYear: null, seasons: null })
  })

  test('the public card carries the kind, the year range and the seasons', async () => {
    const [show, film] = await useFixture().ok(
      filmCards(['tt9050703', 'tt9000102']),
      TMDB,
    )

    expect(show).toMatchObject({
      kind: 'show',
      year: 2015,
      endYear: null,
      seasons: 2,
      poster: 'https://image.tmdb.org/t/p/w342/eStAcAoNoRtE9503.jpg',
      synopsis: null,
    })
    expect(film).toMatchObject({ kind: 'film', seasons: null })
  })

  test('the Cartaz of a show: the tv trailer and the English synopsis, no /movie/ request', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono'], count: 3, kind: 'show' }),
    )

    const out = await fixture.ok(
      billboard({ session: opened.session.id }),
      TMDB,
    )

    const byId = new Map(out.billboard.films.map((f) => [f.id, f]))
    expect(byId.get('tt9050701')).toMatchObject({
      trailer: 'https://www.youtube.com/watch?v=vIlAsErEnA1',
      synopsis: expect.stringContaining('vila de pescadores'),
    })
    expect(byId.get('tt9050702')).toMatchObject({
      synopsis: expect.stringContaining('A detective returns'),
      synopsisLanguage: 'en',
    })
    expect(byId.get('tt9050702')).not.toHaveProperty('trailer')
    expect(out.warnings).toEqual([])
  })
})

describe('the child Restrição on a show (#510)', () => {
  test('reads the TMDB content rating, BR first, then US; with neither, the show is out', async () => {
    const out = await engineRecommendation(
      useFixture(),
      { attendees: ['dono'], count: 10, kind: 'show', child: 10 },
      TMDB,
    )

    // Vila Serena is 16 in BR (its TV-14 does not count); Estação Norte
    // has only a German rating.
    expect(titles(out)).toEqual(['O Vale Calado'])
    expect(
      film(out, 'O Vale Calado')
        .filmLines.filter((e) => e.text.startsWith('classificação'))
        .map((e) => [e.text, e.source]),
    ).toEqual([
      ['classificação 10 (TV Parental Guidelines TV-PG convertida)', 'TMDB'],
    ])
  })

  test('childAge 16 lets the show rated 16 in BR in', async () => {
    const out = await engineRecommendation(
      useFixture(),
      { attendees: ['dono'], count: 10, kind: 'show', child: 16 },
      TMDB,
    )

    expect(titles(out).toSorted()).toEqual(['O Vale Calado', 'Vila Serena'])
    expect(
      film(out, 'Vila Serena').filmLines.find((e) =>
        e.text.startsWith('classificação'),
      )?.text,
    ).toBe('classificação 16 (ClassInd)')
  })
})
