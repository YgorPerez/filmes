import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect, Fiber, Queue } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  readRequest,
  Sqlite,
  withAddition,
  createHousehold,
  confirmTonight,
  dueNotifications,
  lastNotificationRun,
  notificationDelay,
  notificationSchedule,
  pushSubscriptions,
  recommendSession,
  sendDueNotifications,
  setPushKinds,
  subscribePush,
  type Notification,
  type NotificationRun,
  type NotificationSend,
  type PushOutcome,
  deleteHousehold,
  importImdb,
  renameHousehold,
  setHouseholdServices,
  editSessionAttendees,
  recordFeedback,
  sendSessionInvites,
  dropPushSubscription,
  unsubscribePush,
  type NewPushSubscription,
  personDelete,
  personCreate,
  personSeen,
  personView,
  recommend,
  stremioAnswer,
  stremioConnect,
  stremioDisconnect,
  stremioOpened,
  stremioOwner,
  stremioQuestions,
  stremioStatus,
  importLetterboxd,
  shelves,
  stremioCatalog,
  stremioCatalogs,
  type StremioCatalogKey,
  type Vars,
} from '../../src/index.ts'
import {
  suiteFixture,
  useFixture,
  type Fixture,
  FIXTURE_TODAY,
} from '../fixture.ts'
import { TestClock } from 'effect/testing'
import { recordingsCopy, RECORDINGS } from '../sources/support.ts'
import { zipOf } from '../imports/zip.ts'

describe('request reading', () => {
  // Request reading

  // Leitura do pedido (#198): a sentence read into the fields of a
  // recommendation request, on the fixture's Pessoas and Catálogo, with no
  // network and nothing written.

  const readingFixture = suiteFixture((fixture) => fixture)

  const change = (sql: string) =>
    Effect.gen(function* () {
      const sqlite = yield* Sqlite
      yield* sqlite.write((db) => db.run(sql))
    })

  const read = (fixture: Fixture, text: string, owner?: string) =>
    fixture.ok(
      readRequest({ text }),
      undefined,
      owner === undefined ? undefined : { owner },
    )

  /** The fixture's vocabulary with `pattern` replaced. */
  const breakVocabulary = (fixture: Fixture, pattern: RegExp, by: string) => {
    const file = join(fixture.config, 'request_reading.toml')
    writeFileSync(file, readFileSync(file, 'utf8').replace(pattern, by))
  }

  /** Only the request fields, for the cases about one field. */
  const fields = async (fixture: Fixture, text: string) =>
    (await read(fixture, text)).request

  describe('each kind of field alone', () => {
    test('Presentes by name, in the order named', async () => {
      const fixture = readingFixture()

      const reading = await read(fixture, 'a Iara e o Quim')

      expect(reading.request).toEqual({ attendees: ['iara', 'quim'] })
      expect(reading.understood).toEqual([
        {
          field: 'attendees',
          words: 'Iara',
          label: 'Presente: Iara',
          request: { attendees: ['iara'] },
        },
        {
          field: 'attendees',
          words: 'Quim',
          label: 'Presente: Quim',
          request: { attendees: ['quim'] },
        },
      ])
      expect(reading.notUnderstood).toEqual([])
      expect(reading.ambiguities).toEqual([])
    })

    test.each([
      ['algo conhecido', 'conhecido'],
      ['um filme famoso', 'conhecido'],
      ['algo pouco conhecido', 'desconhecido'],
      ['desconhecido', 'desconhecido'],
    ])('Clima of popularity: "%s" is %s', async (text, mood) => {
      expect(await fields(readingFixture(), text)).toEqual({ moods: [mood] })
    })

    test.each([
      ['até 2h', 120],
      ['até 90 minutos', 90],
      ['no máximo 1h30', 90],
      ['até uma hora e meia', 90],
      ['curto', 100],
    ])('duration: "%s" is %i minutes', async (text, minutes) => {
      expect(await fields(readingFixture(), text)).toEqual({
        maxDuration: minutes,
      })
    })

    // #540: "umas 2h30" is about that, so a quarter of an hour more.
    test.each([
      ['umas 2h30', 165],
      ['umas 2 horas e meia', 165],
      ['cerca de 2h', 135],
      ['por volta de 90 minutos', 105],
      ['mais ou menos 1h30', 105],
    ])('approximate duration: "%s" is %i minutes', async (text, minutes) => {
      expect(await fields(readingFixture(), text)).toEqual({
        maxDuration: minutes,
      })
    })

    test.each([
      ['nada curto', 90],
      ['filme longo', 90],
      ['não estou afim de ver filme curto', 90],
      ['mais de 1h30', 90],
      ['pelo menos 2h', 120],
      ['no mínimo 100 minutos', 100],
    ])('minimum duration: "%s" is %i minutes', async (text, minutes) => {
      expect(await fields(readingFixture(), text)).toEqual({
        minDuration: minutes,
      })
    })

    // #1072: a long film denied is a maximum, never the Duração mínima.
    test.each([
      ['nada muito longo', 120],
      ['nada longo', 120],
      ['não muito longo', 120],
      ['não quero nada muito longo', 120],
      ['algo mais curto', 100],
    ])(
      'a long film denied: "%s" is at most %i minutes',
      async (text, minutes) => {
        expect(await fields(readingFixture(), text)).toEqual({
          maxDuration: minutes,
        })
      },
    )

    // #1072: the time said wins over the vague phrase, and the receipt says
    // only the time.
    test.each([
      ['algo mais curto, até 1h45', { maxDuration: 105 }, 'até 1h45'],
      ['nada muito longo, no máximo 1h30', { maxDuration: 90 }, 'até 1h30'],
      ['filme longo, pelo menos 2h', { minDuration: 120 }, 'pelo menos 2h'],
    ])('"%s" reads only the time', async (text, request, label) => {
      const reading = await read(readingFixture(), text)

      expect(reading.request).toEqual(request)
      expect(reading.understood.map((i) => i.label)).toEqual([label])
      expect(reading.notUnderstood).toEqual([])
    })

    test('"entre 1h30 e 2h" is both ends', async () => {
      const reading = await read(readingFixture(), 'entre 1h30 e 2h')

      expect(reading.request).toEqual({ minDuration: 90, maxDuration: 120 })
      expect(reading.understood.map((i) => [i.words, i.label])).toEqual([
        ['entre 1h30 e 2h', 'de 1h30 a 2h'],
      ])
    })

    test.each([
      ['nota 8 ou mais', 8],
      ['nota acima de 7,5', 7.5],
      ['com nota mínima 9', 9],
      ['nota 8.5 pra cima no IMDb', 8.5],
      ['bem avaliado', 8],
      ['filmes bem avaliados', 8],
    ])('Nota mínima: "%s" is %d', async (text, rating) => {
      expect(await fields(readingFixture(), text)).toEqual({
        minRating: rating,
      })
    })

    test.each([
      ['um do Helena Prado', 'Q9000001'],
      ['uma da Helena', 'Q9000001'],
      ['com a Rita Lobo', 'Q9001902'],
      ['dirigido por Helena Prado', 'Q9000001'],
    ])('Com fulano: "%s" is %s', async (text, id) => {
      expect(await fields(readingFixture(), text)).toEqual({ withPeople: [id] })
    })

    test('a name of two people of the Catálogo is not understood, never guessed', async () => {
      // Two directors are called Lia Moura in the fixture.
      const reading = await read(readingFixture(), 'um da Lia Moura')

      expect(reading.request).toEqual({})
      expect(reading.ambiguities).toEqual([])
      expect(reading.notUnderstood).toEqual(['Lia Moura'])
    })

    test("a Pessoa's name stays a Presente", async () => {
      expect(await fields(readingFixture(), 'com a Iara')).toEqual({
        attendees: ['iara'],
      })
    })

    test.each([
      ['tem criança de 7', 7],
      ['com uma criança de 7 anos', 7],
      ['criança de sete anos', 7],
      ['com criança', 0],
    ])('child: "%s" is %i', async (text, age) => {
      expect(await fields(readingFixture(), text)).toEqual({ child: age })
    })

    test('a child older than 17 is not read', async () => {
      const reading = await read(readingFixture(), 'criança de 30 anos')

      expect(reading.request).toEqual({})
      expect(reading.notUnderstood).toEqual(['criança de 30 anos'])
    })

    test.each([
      ['dos anos 90', { since: 1990, until: 1999 }],
      ['anos 2000', { since: 2000, until: 2009 }],
      ['depois de 2010', { since: 2011 }],
      ['a partir de 2010', { since: 2010 }],
      ['antes de 1980', { until: 1979 }],
      ['até 2015', { until: 2015 }],
      ['depois de 2000 e antes de 2015', { since: 2001, until: 2014 }],
      ['entre 1990 e 2000', { since: 1990, until: 2000 }],
    ])('year: "%s"', async (text, range) => {
      expect(await fields(readingFixture(), text)).toEqual(range)
    })

    test.each([
      ['filme nacional', 'pt'],
      ['em português', 'pt'],
      ['francês', 'fr'],
    ])('language: "%s" is %s', async (text, language) => {
      expect(await fields(readingFixture(), text)).toEqual({ language })
    })

    test('"dublado" is not the original language', async () => {
      const reading = await read(readingFixture(), 'dublado')

      expect(reading.request).toEqual({})
      expect(reading.notUnderstood).toEqual(['dublado'])
    })

    test.each(['que ninguém viu', 'nada repetido'])(
      'unseen: "%s"',
      async (text) => {
        expect(await fields(readingFixture(), text)).toEqual({ unseen: true })
      },
    )
  })

  describe('request filters', () => {
    test.each(['nada violento', 'sem violência', 'sem tiroteio', 'sem sangue'])(
      '"%s" is nada violento (#539)',
      async (text) => {
        const reading = await read(readingFixture(), `algo pra hoje, ${text}`)

        expect(reading.request).toEqual({ noViolence: true })
        expect(reading.understood.map((i) => i.label)).toEqual([
          'nada violento',
        ])
      },
    )

    test.each([
      'das nossas listas',
      'da watchlist',
      'só da nossa lista',
      'da lista de quem quer ver',
    ])('só das listas: "%s"', async (text) => {
      const reading = await read(readingFixture(), text)

      expect(reading.request).toEqual({ watchlistOnly: true })
      expect(reading.understood.map((i) => i.label)).toEqual(['só das listas'])
    })
  })

  describe('request count and attendee', () => {
    test.each([
      ['5 filmes', 5],
      ['só 3', 3],
      ['três filmes', 3],
    ])('count: "%s" is %i', async (text, count) => {
      expect(await fields(readingFixture(), text)).toEqual({ count })
    })
  })

  describe('Presentes', () => {
    test('a name that matches no Pessoa is not understood, never guessed', async () => {
      const reading = await read(readingFixture(), 'eu e a Ana')

      expect(reading.request).toEqual({ attendees: ['bruno'] })
      expect(reading.notUnderstood).toEqual(['Ana'])
    })

    test('an ambiguous name in "pelo gosto de" is ambiguous for the Regra', async () => {
      const fixture = useFixture()
      await fixture.ok(change("INSERT INTO apelidos VALUES ('rosa', 'Teo')"))

      const reading = await read(fixture, 'pelo gosto do Teo')

      expect(reading.request).toEqual({})
      expect(reading.ambiguities).toMatchObject([
        { field: 'by', words: 'pelo gosto do Teo' },
      ])
    })
  })

  describe('Parecido', () => {
    test('"Título (ano)" picks the film of that year', async () => {
      const reading = await read(
        readingFixture(),
        'parecido com Reprise (2004)',
      )

      expect(reading.request).toEqual({ similar: ['tt9012602'] })
      expect(reading.understood[0]?.words).toBe('Reprise (2004)')
    })

    test('a title with no film is ambiguous with no candidate', async () => {
      const reading = await read(readingFixture(), 'tipo Amélie')

      expect(reading.request).toEqual({})
      expect(reading.ambiguities).toEqual([
        { field: 'similar', words: 'Amélie', candidates: [] },
      ])
      expect(reading.notUnderstood).toEqual([])
    })

    test('"entre X e Y" with one title unclear keeps the other', async () => {
      const reading = await read(readingFixture(), 'entre Reprise e Poeira')

      expect(reading.request).toEqual({ similar: ['tt9001904'] })
      expect(reading.ambiguities).toMatchObject([
        { field: 'similar', words: 'Reprise' },
      ])
    })
  })

  describe('the whole sentence', () => {
    test('a Clima as an adjective or a hedged noun only pulls the order', async () => {
      const fixture = readingFixture()

      expect(await fields(fixture, 'algo meio romântico')).toEqual({
        moods: ['romântico'],
      })
      expect(await fields(fixture, 'algo tenso')).toEqual({ moods: ['tenso'] })
      expect(await fields(fixture, 'com um pouco de romance')).toEqual({
        moods: ['romântico'],
      })
      expect(await fields(fixture, 'pode ser um terror')).toEqual({
        moods: ['assustador'],
      })
      expect(await fields(fixture, 'um terror, pode ser')).toEqual({
        moods: ['assustador'],
      })
    })

    test('a Clima of popularity turned away is its opposite', async () => {
      const fixture = readingFixture()

      const reading = await read(fixture, 'nada muito conhecido')

      expect(reading.request).toEqual({ moods: ['desconhecido'] })
      expect(
        reading.understood.map((i) => [i.field, i.words, i.label]),
      ).toEqual([['moods', 'nada muito conhecido', 'Clima: desconhecido']])
      expect(await fields(fixture, 'sem filme famoso')).toEqual({
        moods: ['desconhecido'],
      })
      expect(await fields(fixture, 'nada desconhecido')).toEqual({
        moods: ['conhecido'],
      })
    })

    test('a negation with other words before the Clima is not understood', async () => {
      const reading = await read(readingFixture(), 'nada mesmo de terror')

      expect(reading.request).toEqual({})
      expect(reading.notUnderstood).toEqual(['nada mesmo de terror'])
    })

    test.each([
      ['leve = 3', 'request_reading.toml [moods]'],
      ['alegre = ["feliz"]', "'alegre' não é um Clima de moods.toml"],
    ])('a [moods] line "%s" is invalid_config', async (line, message) => {
      const fixture = useFixture()
      breakVocabulary(fixture, /^leve = .*$/mu, line)

      const outcome = await fixture.run(readRequest({ text: 'leve' }))

      expect(outcome.exitCode).toBe(1)
      expect(JSON.stringify(outcome.output)).toContain(message)
    })

    test('fillers that are not a list are invalid_config', async () => {
      const fixture = useFixture()
      breakVocabulary(
        fixture,
        /^fillers = \[/mu,
        'fillers = 1\nold_fillers = [',
      )

      expect(await fixture.run(readRequest({ text: 'leve' }))).toMatchObject({
        exitCode: 1,
        output: { error: { code: 'invalid_config' } },
      })
    })

    test('a sentence too long is invalid_usage', async () => {
      const outcome = await useFixture().run(
        readRequest({ text: 'leve '.repeat(200) }),
      )

      expect(outcome).toEqual({
        exitCode: 2,
        output: {
          error: {
            code: 'invalid_usage',
            message: 'a frase tem mais de 500 caracteres',
          },
        },
      })
    })
  })

  describe('the Painel in words', () => {
    test.each(['nada clássico', 'não quero nada pesado', 'sem nada recente'])(
      '"%s" is not read as that end',
      async (text) => {
        const reading = await read(readingFixture(), text)

        expect(reading.request).toEqual({})
        expect(reading.understood).toEqual([])
      },
    )

    test('a slider the Painel does not have is invalid_config', async () => {
      const fixture = useFixture()
      breakVocabulary(fixture, /\[panel\.discovery\]/, '[panel.volume]')

      expect(await fixture.run(readRequest({ text: 'algo' }))).toMatchObject({
        output: { error: { code: 'invalid_config' } },
      })
    })

    test('a step outside 1 to 5 is invalid_config', async () => {
      const fixture = useFixture()
      breakVocabulary(fixture, /\n4 = \["surpreende"/, '\n6 = ["surpreende"')

      expect(await fixture.run(readRequest({ text: 'algo' }))).toMatchObject({
        output: { error: { code: 'invalid_config' } },
      })
    })
  })

  describe('the Acrescentar', () => {
    test('other people of Com fulano replace the ones there (#649)', () => {
      expect(
        withAddition(
          { attendees: ['bruno'], withPeople: ['Q9000001'] },
          { withPeople: ['Q9001902'] },
        ),
      ).toEqual({
        attendees: ['bruno'],
        withPeople: ['Q9001902'],
      })
    })
  })

  // Household

  // Leitura do pedido of a Casa (#489): its name, or "lá em casa" for the
  // Dono's one Casa.

  const householdRead = (fixture: Fixture, text: string, owner = 'bruno') =>
    fixture.ok(readRequest({ text }), {}, { owner })

  test('"lá em casa" is the Dono\'s one Casa; with several, each to pick', async () => {
    const fixture = useFixture()
    expect(
      (await householdRead(fixture, 'algo leve lá em casa')).request,
    ).toMatchObject({
      household: 'casa-do-bruno',
    })
    await fixture.ok(createHousehold({ name: 'Sítio' }), undefined, {
      owner: 'bruno',
    })
    const reading = await householdRead(fixture, 'algo leve lá em casa')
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
    const reading = await householdRead(
      useFixture(),
      'na Casa do Bruno',
      'vera',
    )
    expect(reading.request.household).toBeUndefined()
    expect(
      (await householdRead(useFixture(), 'lá em casa', 'vera')).request
        .household,
    ).toBeUndefined()
  })
})

describe('daily', () => {
  const ON = (date: string) => ({ FILMES_HOJE: date })

  const device = (endpoint: string) => ({
    endpoint,
    keys: { p256dh: `${endpoint}-key`, auth: `${endpoint}-auth` },
    device: 'Chrome no Android',
  })

  const pushService = (answers: Record<string, PushOutcome> = {}) => {
    const got: Array<{ notification: Notification; endpoint: string }> = []
    const send: NotificationSend = (notification, subscription) => {
      got.push({ notification, endpoint: subscription.endpoint })
      return Promise.resolve(answers[subscription.endpoint] ?? 'sent')
    }
    return { got, send }
  }

  // Daily

  // The daily sender (#584, map #457): at 12:00 in São Paulo, and once at
  // start-up when today's run is missing, every Aviso kind's due list goes to
  // the Inscrições de aviso of each Pessoa that take the kind, marked before
  // it is sent.

  /** A Session of Bruno, Iara and Teo with tonight's film confirmed on the
   * 19th: on the 20th, each of the three is due a Lembrete. */
  const sessionDueOn20 = async (fixture: Fixture) => {
    const out = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara', 'teo'] }),
      ON('2026-11-19'),
    )
    await fixture.ok(
      confirmTonight({ session: out.session.id, film: out.films[0]!.id }),
      ON('2026-11-19'),
      { owner: 'bruno' },
    )
    return out.session.id
  }

  /** A push service that answers by endpoint (sent unless listed), and the
   * pushes it got. */

  const SAO_PAULO_NOON = Date.parse('2026-11-20T12:00:00-03:00')

  describe('notificationDelay', () => {
    test('waits for the next 12:00 in São Paulo', () => {
      const hour = 60 * 60 * 1000
      expect(notificationDelay(SAO_PAULO_NOON - hour)).toBe(hour)
      expect(notificationDelay(SAO_PAULO_NOON)).toBe(24 * hour)
      expect(notificationDelay(SAO_PAULO_NOON + hour)).toBe(23 * hour)
    })
  })

  test('at start-up after 12:00, today’s missing run goes at once', async () => {
    const fixture = useFixture()
    await sessionDueOn20(fixture)
    await fixture.ok(subscribePush('iara', device('https://push/iara')))
    const service = pushService()

    const first = await fixture.ok(
      Effect.gen(function* () {
        yield* TestClock.setTime(SAO_PAULO_NOON + 3 * 60 * 60 * 1000)
        const reported = yield* Queue.unbounded<NotificationRun | null>()
        const fiber = yield* Effect.forkChild(
          notificationSchedule(service.send, (run) =>
            Queue.offerUnsafe(reported, run),
          ),
        )
        const run = yield* Queue.take(reported)
        yield* Fiber.interrupt(fiber)
        return run
      }).pipe(Effect.provide(TestClock.layer())),
    )

    expect(first).toMatchObject({ sent: 1 })
    expect(service.got.map((p) => p.notification.person)).toEqual(['iara'])
  })

  test('a browser that refuses the kind gets nothing', async () => {
    const fixture = useFixture()
    await sessionDueOn20(fixture)
    await fixture.ok(subscribePush('iara', device('https://push/iara')))
    await fixture.ok(setPushKinds('iara', 'https://push/iara', []))
    const service = pushService()

    const run = await fixture.ok(sendDueNotifications(service.send))

    expect(service.got).toEqual([])
    expect(run).toMatchObject({ sent: 0, dropped: 0, failed: 0 })
  })

  test('no run yet', async () => {
    const fixture = useFixture()
    expect(await fixture.ok(lastNotificationRun)).toBeNull()
  })

  // Arrival

  // The Chegou [arrival] Aviso (#657, map #461): once a day, the films on the
  // current Watchlists of a Casa's members are checked against the Brazilian
  // offers; a film that was not on the Casa's services at its last check
  // and now is gives each member one Aviso, once per film and Casa, ever.

  const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

  const CASA = 'casa-do-bruno'

  const SAL = 'tt9000105'

  /** Sal e Ferrugem's Brazilian offers, as TMDB would answer. */
  const offers = (recordings: string, br: Record<string, unknown> | null) =>
    writeFileSync(
      join(recordings, 'tmdb', 'provedores-9105-BR.json'),
      JSON.stringify({ id: 9105, results: br === null ? {} : { BR: br } }),
    )

  const NETFLIX = {
    link: 'https://www.themoviedb.org/movie/9105/watch?locale=BR',
    flatrate: [
      {
        logo_path: '/nEtFlIx.jpg',
        provider_id: 8,
        provider_name: 'Netflix',
        display_priority: 1,
      },
    ],
  }

  const RENT_ONLY = {
    link: 'https://www.themoviedb.org/movie/9105/watch?locale=BR',
    rent: [
      {
        logo_path: '/aPpLe.jpg',
        provider_id: 2,
        provider_name: 'Apple TV',
        display_priority: 4,
      },
    ],
  }

  const onWatchlist = (fixture: Fixture, person: string, film: string) =>
    fixture.ok(
      importImdb({
        person,
        original: 'WATCHLIST.csv',
        content: new TextEncoder().encode(
          `Position,Const,Created,Title\n1,${film},2026-10-01,Filme\n`,
        ),
        author: AUTHOR,
      }),
    )

  /** Casa do Bruno (Bruno, Iara, Teo) with Netflix; Iara wants Sal e
   * Ferrugem, which is only for rent. */
  const setUp = async (fixture: Fixture) => {
    const recordings = recordingsCopy(fixture)
    const tmdb = (date: string) => ({
      FILMES_TMDB_CHAVE: 'x',
      FILMES_GRAVACOES: recordings,
      FILMES_HOJE: date,
    })
    offers(recordings, RENT_ONLY)
    await fixture.ok(
      setHouseholdServices({ household: CASA, services: [8] }),
      tmdb('2026-11-20'),
      { owner: 'bruno' },
    )
    await onWatchlist(fixture, 'iara', SAL)
    const arrivals = async (date: string) =>
      fixture.ok(dueNotifications('arrival'), tmdb(date))
    return { recordings, tmdb, arrivals }
  }

  describe('the Chegou Aviso', () => {
    test('a Casa reads its service by all its TMDB ids (#1696)', async () => {
      const fixture = useFixture()
      const { recordings, tmdb, arrivals } = await setUp(fixture)
      // TMDB lists Netflix under 1796 too (the recorded services): one name,
      // one service (#938); the Casa stored that id.
      await fixture.ok(
        setHouseholdServices({ household: CASA, services: [1796] }),
        tmdb('2026-11-20'),
        { owner: 'bruno' },
      )

      expect(await arrivals('2026-11-20')).toEqual([])
      offers(recordings, NETFLIX)
      const due = await arrivals('2026-11-28')

      expect(due.map((n) => n.title)).toContain(
        'Sal e Ferrugem chegou na Netflix',
      )
    })

    test('without the TMDB key nothing is checked', async () => {
      const fixture = useFixture()
      const { recordings, arrivals } = await setUp(fixture)
      expect(
        await fixture.ok(dueNotifications('arrival'), {
          FILMES_TMDB_CHAVE: undefined,
          FILMES_HOJE: '2026-11-20',
        }),
      ).toEqual([])
      offers(recordings, NETFLIX)

      // So the check of the 28th is still the first.
      expect(await arrivals('2026-11-28')).toEqual([])
    })

    test('a Casa keeps what it was told through its edits; deleting it deletes the checks', async () => {
      const fixture = useFixture()
      const { recordings, arrivals } = await setUp(fixture)
      await arrivals('2026-11-20')
      offers(recordings, NETFLIX)
      await arrivals('2026-11-28')
      const casa = `households/${CASA}.md`
      const checks = `household-offers/${CASA}.json`

      await fixture.ok(
        renameHousehold({ household: CASA, name: 'Casa do Bruno e da Iara' }),
        {},
        { owner: 'bruno' },
      )
      expect(fixture.docs.read(casa)).toContain(
        'arrivals: {tt9000105: 2026-11-28}\n',
      )
      expect(fixture.docs.exists(checks)).toBe(true)

      await fixture.ok(
        deleteHousehold({ household: CASA }),
        {},
        {
          owner: 'bruno',
        },
      )
      expect(fixture.docs.exists(checks)).toBe(false)
    })
  })

  // Invite

  // The Convite [invite] (#585, map #457): when a Dono opens a Session, or
  // adds Presentes by Editar Presentes, each new Presente but the Dono who
  // acts gets one push at once, to the Session link with her chosen.

  const subscribeAll = async (fixture: Fixture, people: string[]) => {
    for (const person of people)
      await fixture.ok(subscribePush(person, device(`https://push/${person}`)))
  }

  const open = async (fixture: Fixture, attendees: string[]) =>
    (
      await fixture.ok(
        recommendSession({ attendees, count: 2 }),
        {},
        {
          owner: 'bruno',
        },
      )
    ).session.id

  const invite = (
    fixture: Fixture,
    session: string,
    send: NotificationSend,
    owner = 'bruno',
  ) => fixture.ok(sendSessionInvites(session, send), {}, { owner })

  test('Editar Presentes invites only who came in, and a redo invites no one', async () => {
    const fixture = useFixture()
    await subscribeAll(fixture, ['bruno', 'iara', 'teo', 'rosa', 'vera'])
    const session = await open(fixture, ['dono', 'iara'])
    const service = pushService()
    await invite(fixture, session, service.send)
    expect(service.got.map((g) => g.notification.person)).toEqual(['iara'])

    // Vera, a Dono among the Presentes, adds Teo: Teo only, in her name.
    await fixture.ok(
      editSessionAttendees(session, ['dono', 'iara', 'vera']),
      {},
      { owner: 'bruno' },
    )
    await fixture.ok(
      editSessionAttendees(session, ['bruno', 'iara', 'vera', 'teo']),
      {},
      { owner: 'vera' },
    )
    service.got.length = 0
    await invite(fixture, session, service.send, 'vera')
    expect(
      service.got.map((g) => [g.notification.person, g.notification.title]),
    ).toEqual([['teo', 'Vera abriu uma Sessão com você']])

    // A redo with the same Presentes: no one is new.
    await fixture.ok(
      recommendSession({
        attendees: ['bruno', 'iara', 'vera', 'teo'],
        session,
      }),
      {},
      { owner: 'bruno' },
    )
    service.got.length = 0
    await invite(fixture, session, service.send)
    expect(service.got).toEqual([])
  })

  test('with no Dono logged in, the one who opened it names the Convite', async () => {
    const fixture = useFixture()
    await subscribeAll(fixture, ['iara'])
    const session = await open(fixture, ['dono', 'iara'])
    const service = pushService()

    await fixture.ok(sendSessionInvites(session, service.send))
    expect(service.got.map((g) => g.notification.title)).toEqual([
      'Bruno abriu uma Sessão com você',
    ])
  })

  test('a told Session invites no one', async () => {
    const fixture = useFixture()
    await subscribeAll(fixture, ['iara'])
    const session = await open(fixture, ['dono', 'iara'])
    await fixture.ok(
      recordFeedback({ session, film: 'Pequenos Milagres', ratings: [] }),
    )
    const service = pushService()

    await invite(fixture, session, service.send)
    expect(service.got).toEqual([])
  })

  test('an unknown Session sends nothing and does not fail', async () => {
    const fixture = useFixture()
    const service = pushService()
    expect(await invite(fixture, 'nao-existe', service.send)).toBeNull()
    expect(service.got).toEqual([])
  })

  test('an unknown kind is invalid usage', async () => {
    const fixture = useFixture()
    const outcome = await fixture.run(dueNotifications('poke'))

    expect(outcome).toMatchObject({
      exitCode: 2,
      output: { error: { code: 'invalid_usage' } },
    })
  })

  // Push subscriptions

  // Inscrições de aviso [pushSubscription] (#578, map #457): one per browser
  // of a Pessoa, in `push/<slug>.json` on the DataStore. An endpoint belongs
  // to one Pessoa at a time.

  const phone: NewPushSubscription = {
    endpoint: 'https://push.example/phone',
    keys: { p256dh: 'BPhoneKey', auth: 'phoneAuth' },
    device: 'Chrome no Android',
  }

  const laptop: NewPushSubscription = {
    endpoint: 'https://push.example/laptop',
    keys: { p256dh: 'BLaptopKey', auth: 'laptopAuth' },
    device: 'Firefox no Windows',
  }

  test('subscribing the endpoint for another Pessoa moves it', async () => {
    const fixture = useFixture()
    await fixture.ok(subscribePush('iara', phone))
    await fixture.ok(setPushKinds('iara', phone.endpoint, []))
    await fixture.ok(subscribePush('bruno', phone))

    expect(await fixture.ok(pushSubscriptions('iara'))).toEqual([])
    expect(await fixture.ok(pushSubscriptions('bruno'))).toEqual([
      { ...phone, created_on: '2026-11-20', kinds: null },
    ])
    expect(fixture.docs.exists('push/iara.json')).toBe(false)
  })

  test('a gone endpoint is dropped from whoever has it', async () => {
    const fixture = useFixture()
    await fixture.ok(subscribePush('iara', phone))
    await fixture.ok(subscribePush('bruno', laptop))
    await fixture.ok(dropPushSubscription(laptop.endpoint))
    await fixture.ok(dropPushSubscription('https://push.example/unknown'))

    expect(await fixture.ok(pushSubscriptions('bruno'))).toEqual([])
    expect(await fixture.ok(pushSubscriptions('iara'))).toHaveLength(1)
  })

  test('kinds are checked, and only her own endpoint takes them', async () => {
    const fixture = useFixture()
    await fixture.ok(subscribePush('iara', phone))

    const unknownKind = await fixture.run(
      setPushKinds('iara', phone.endpoint, ['party']),
    )
    expect(unknownKind.output).toMatchObject({
      error: { code: 'invalid_usage' },
    })
    const notHers = await fixture.run(
      setPushKinds('bruno', phone.endpoint, ['reminder']),
    )
    expect(notHers.output).toMatchObject({ error: { code: 'not_found' } })
    const subscribeUnknown = await fixture.run(
      subscribePush('iara', { ...laptop, kinds: ['party'] }),
    )
    expect(subscribeUnknown.output).toMatchObject({
      error: { code: 'invalid_usage' },
    })
  })

  test('a file that is not a list of them is invalid_data', async () => {
    const fixture = useFixture()
    fixture.docs.write('push/iara.json', '[{"endpoint": 1}]')

    expect((await fixture.run(pushSubscriptions('iara'))).output).toMatchObject(
      {
        error: { code: 'invalid_data' },
      },
    )
  })

  test('a missing Pessoa is not_found', async () => {
    const fixture = useFixture()
    const outcomes = [
      await fixture.run(subscribePush('ninguem', phone)),
      await fixture.run(pushSubscriptions('ninguem')),
      await fixture.run(unsubscribePush('ninguem', phone.endpoint)),
      await fixture.run(setPushKinds('ninguem', phone.endpoint, [])),
    ]
    for (const { output } of outcomes)
      expect(output).toMatchObject({ error: { code: 'not_found' } })
  })
})

describe('stremio', () => {
  // Stremio

  // The Stremio add-on (#698): a personal, revocable link per Pessoa whose
  // token filmes-dados keeps only as a hash, and the "abriu no Stremio"
  // marks that become a next-day question. Teo has no Nota (the fixture's
  // LEIAME), so nothing he has seen gets in the way.

  const MILAGRES = 'tt9000601'

  const CASA = 'tt9000602'

  const dayAfter = (days: number) =>
    new Date(Date.parse(FIXTURE_TODAY) + days * 86_400_000)
      .toISOString()
      .slice(0, 10)

  /** Vars of an engine whose Hoje is `days` after the fixture's. */
  const on = (days: number) => ({ FILMES_HOJE: dayAfter(days) })

  const connect = async (fixture: Fixture, person = 'teo') =>
    (await fixture.ok(stremioConnect({ person }))).token

  const questions = async (fixture: Fixture, days: number, person = 'teo') =>
    (await fixture.ok(stremioQuestions({ person }), on(days))).questions

  describe('Stremio link', () => {
    test('connect gives a token whose hash alone is stored', async () => {
      const fixture = useFixture()

      const token = await connect(fixture)

      const file = fixture.docs.read('stremio/teo.json')
      expect(token).toMatch(/^[\w-]{43}$/)
      expect(file).not.toContain(token)
      expect(await fixture.ok(stremioOwner(token))).toBe('teo')
      expect(await fixture.ok(stremioStatus({ person: 'teo' }))).toEqual({
        person: 'teo',
        connected: true,
        since: FIXTURE_TODAY,
      })
    })

    test('a new link replaces the old one, which stops working', async () => {
      const fixture = useFixture()
      const old = await connect(fixture)

      const fresh = await connect(fixture)

      expect(await fixture.ok(stremioOwner(fresh))).toBe('teo')
      expect((await fixture.run(stremioOwner(old))).output).toMatchObject({
        error: { code: 'unknown_target' },
      })
    })

    test('disconnecting stops the link and keeps the questions', async () => {
      const fixture = useFixture()
      const token = await connect(fixture)
      await fixture.ok(stremioOpened({ token, film: MILAGRES }))

      await fixture.ok(stremioDisconnect({ person: 'teo' }))

      expect((await fixture.run(stremioOwner(token))).output).toMatchObject({
        error: { code: 'unknown_target' },
      })
      expect(
        (await fixture.ok(stremioStatus({ person: 'teo' }))).connected,
      ).toBe(false)
      expect((await questions(fixture, 1)).map((q) => q.film)).toEqual([
        MILAGRES,
      ])
    })

    test('a file in the folder that is not a link is skipped', async () => {
      const fixture = useFixture()
      const token = await connect(fixture)
      fixture.docs.write('stremio/README.md', 'not a link\n')

      expect(await fixture.ok(stremioOwner(token))).toBe('teo')
    })

    test('each Pessoa has her own link', async () => {
      const fixture = useFixture()
      const teo = await connect(fixture, 'teo')
      const iara = await connect(fixture, 'iara')

      expect(await fixture.ok(stremioOwner(teo))).toBe('teo')
      expect(await fixture.ok(stremioOwner(iara))).toBe('iara')
    })

    test('a Pessoa taken out takes her link with her', async () => {
      const fixture = useFixture()
      await fixture.ok(
        personCreate({ name: 'Zeca', aliases: [], owner: false }),
      )
      const token = await connect(fixture, 'zeca')

      await fixture.ok(personDelete({ person: 'zeca' }))

      expect((await fixture.run(stremioOwner(token))).output).toMatchObject({
        error: { code: 'unknown_target' },
      })
    })
  })

  describe('Abriu no Stremio', () => {
    test('the mark is no Fato: it changes neither her page nor her Recomendação', async () => {
      const fixture = useFixture()
      const token = await connect(fixture)
      const before = await fixture.ok(recommend({ attendees: ['teo'] }))
      const page = await fixture.ok(personView('teo'))

      await fixture.ok(stremioOpened({ token, film: MILAGRES }))

      expect(await fixture.ok(recommend({ attendees: ['teo'] }))).toEqual(
        before,
      )
      expect(await fixture.ok(personView('teo'))).toEqual(page)
    })

    test('an unknown token is unknown_target', async () => {
      const fixture = useFixture()

      const out = await fixture.run(
        stremioOpened({ token: 'nope', film: MILAGRES }),
      )

      expect(out.output).toMatchObject({ error: { code: 'unknown_target' } })
    })

    test('the questions last 7 days, the latest first', async () => {
      const fixture = useFixture()
      const token = await connect(fixture)
      await fixture.ok(stremioOpened({ token, film: MILAGRES }))
      await fixture.ok(stremioOpened({ token, film: CASA }), on(2))

      expect((await questions(fixture, 3)).map((q) => q.film)).toEqual([
        CASA,
        MILAGRES,
      ])
      expect((await questions(fixture, 8)).map((q) => q.film)).toEqual([CASA])
      expect(await questions(fixture, 10)).toEqual([])
    })
  })

  describe('Pergunta do Stremio', () => {
    test('a Nota she already recorded the same way is not recorded twice', async () => {
      const fixture = useFixture()
      const token = await connect(fixture)
      await fixture.ok(stremioOpened({ token, film: MILAGRES }))
      await fixture.ok(
        personSeen({
          person: 'teo',
          film: MILAGRES,
          rating: '8/10',
          date: FIXTURE_TODAY,
          source: 'Stremio',
        }),
      )
      const page = await fixture.ok(personView('teo'))

      const out = await fixture.ok(
        stremioAnswer({ person: 'teo', film: MILAGRES, rating: 8 }),
        on(1),
      )

      expect(out.seen).toBe(true)
      expect(await fixture.ok(personView('teo'))).toEqual(page)
    })

    test('"não vi" closes the question and records nothing', async () => {
      const fixture = useFixture()
      const token = await connect(fixture)
      await fixture.ok(stremioOpened({ token, film: MILAGRES }))
      const page = await fixture.ok(personView('teo'))

      const out = await fixture.ok(
        stremioAnswer({ person: 'teo', film: MILAGRES }),
        on(1),
      )

      expect(out.seen).toBe(false)
      expect(await questions(fixture, 2)).toEqual([])
      expect(await fixture.ok(personView('teo'), on(1))).toEqual(page)
    })

    test('no open question, or a Nota off the scale, is refused', async () => {
      const fixture = useFixture()
      const token = await connect(fixture)
      await fixture.ok(stremioOpened({ token, film: MILAGRES }))

      const sameDay = await fixture.run(
        stremioAnswer({ person: 'teo', film: MILAGRES, rating: 8 }),
      )
      const offScale = await fixture.run(
        stremioAnswer({ person: 'teo', film: MILAGRES, rating: 11 }),
        on(1),
      )

      expect(sameDay.output).toMatchObject({
        error: { code: 'unknown_target' },
      })
      expect(offScale.exitCode).not.toBe(0)
    })
  })

  // Catalogs

  // The Stremio add-on's catalogs (#698): "Recomendados pra você" (her "Para
  // você" Prateleira), "Sessão de hoje" (the open Session she is in, its Hoje
  // é este first), one per Prateleira by Clima and the Aposta (#1008), and
  // "Minha lista" (her watchlist), each film with the Cartaz's title and
  // poster. Teo's watchlist comes from a Letterboxd import, as in
  // shelves.test.ts.

  const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

  const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }

  const catalog = async (
    fixture: Fixture,
    token: string,
    key: StremioCatalogKey,
    vars: Vars = {},
  ) =>
    (
      await fixture.ok(stremioCatalog({ token, catalog: key }), {
        ...TMDB,
        ...vars,
      })
    ).films

  const catalogsConnect = async (fixture: Fixture, person: string) =>
    (await fixture.ok(stremioConnect({ person }))).token

  describe('Stremio catalogs', () => {
    test('Recomendados pra você is her Para você shelf', async () => {
      const fixture = useFixture()
      const token = await catalogsConnect(fixture, 'teo')
      const forYou = (
        await fixture.ok(shelves({ person: 'teo' }))
      ).shelves.find((s) => s.key === 'for_you')!

      const films = await catalog(fixture, token, 'recommended')

      expect(films.map((f) => f.id)).toEqual(forYou.films.map((f) => f.id))
      expect(films.length).toBeGreaterThan(0)
    })

    test('without an Aposta shelf, the manifest has no Aposta catalog', async () => {
      const fixture = useFixture()
      const token = await catalogsConnect(fixture, 'bruno')

      const out = await fixture.ok(stremioCatalogs({ token }))

      expect(out.catalogs.map((c) => c.id)).not.toContain('bet')
      expect(await catalog(fixture, token, 'bet')).toEqual([])
    })

    test('an unknown token has no manifest', async () => {
      const fixture = useFixture()

      const out = await fixture.run(stremioCatalogs({ token: 'nope' }))

      expect(out.output).toMatchObject({ error: { code: 'unknown_target' } })
    })

    test('Minha lista is her watchlist, without what she has seen', async () => {
      const fixture = useFixture()
      const token = await catalogsConnect(fixture, 'teo')
      await fixture.ok(
        importLetterboxd({
          person: 'teo',
          original: 'letterboxd-teo.zip',
          content: zipOf([
            [
              'watchlist.csv',
              'Date,Name,Year,Letterboxd URI\n2024-10-01,Jardim Suspenso,2017,https://boxd.it/9b1\n',
            ],
          ]),
          author: AUTHOR,
        }),
      )
      const bruno = await catalogsConnect(fixture, 'bruno')

      expect(
        (await catalog(fixture, token, 'watchlist')).map((f) => f.id),
      ).toEqual(['tt9000301'])
      expect(await catalog(fixture, bruno, 'watchlist')).toEqual([])
    })

    test('Sessão de hoje is the open Session she is in, and empty once told', async () => {
      const fixture = useFixture()
      const token = await catalogsConnect(fixture, 'teo')
      const rosa = await catalogsConnect(fixture, 'rosa')
      expect(await catalog(fixture, token, 'session')).toEqual([])
      const out = await fixture.ok(
        recommendSession({ attendees: ['dono', 'teo'], count: 3 }),
      )

      const films = await catalog(fixture, token, 'session')

      expect(films.map((f) => f.id)).toEqual(out.films.map((f) => f.id))
      // Rosa is not in it.
      expect(await catalog(fixture, rosa, 'session')).toEqual([])
      await fixture.ok(
        recordFeedback({ session: out.session.id, film: out.films[0]!.id }),
      )
      expect(await catalog(fixture, token, 'session')).toEqual([])
    })

    test('the confirmed Hoje é este comes first in Sessão de hoje', async () => {
      const fixture = useFixture()
      const token = await catalogsConnect(fixture, 'teo')
      const out = await fixture.ok(
        recommendSession({ attendees: ['bruno', 'teo'], count: 3 }),
      )
      const last = out.films.at(-1)!

      await fixture.ok(
        confirmTonight({ session: out.session.id, film: last.id }),
        {},
        { owner: 'bruno' },
      )
      const films = await catalog(fixture, token, 'session')

      expect(films.map((f) => f.id)).toEqual([
        last.id,
        ...out.films.slice(0, -1).map((f) => f.id),
      ])
    })

    test('an unknown token is unknown_target', async () => {
      const fixture = useFixture()

      const out = await fixture.run(
        stremioCatalog({ token: 'nope', catalog: 'watchlist' }),
      )

      expect(out.output).toMatchObject({ error: { code: 'unknown_target' } })
    })
  })
})
