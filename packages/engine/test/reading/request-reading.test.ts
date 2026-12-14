import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  ADDITION_FIELDS,
  readRequest,
  Sqlite,
  withAddition,
  createHousehold,
} from '../../src/index.ts'
import { suiteFixture, useFixture, type Fixture } from '../fixture.ts'
import { titledCatalog } from '../titled-catalog.ts'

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
  test('a Série de TV: "série", "seriado" ask for shows (#512)', async () => {
    const fixture = readingFixture()

    const reading = await read(fixture, 'eu e a Iara, uma série leve', 'bruno')

    expect(reading.request).toEqual({
      attendees: ['bruno', 'iara'],
      kind: 'show',
      moods: ['leve'],
    })
    expect(reading.understood.map((i) => [i.words, i.label])).toContainEqual([
      'série',
      'Série de TV',
    ])
    expect(await fields(fixture, 'um seriado')).toEqual({ kind: 'show' })
    expect(await fields(fixture, 'uma série pra começar')).toEqual({
      kind: 'show',
    })
    expect(reading.notUnderstood).toEqual([])
  })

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

  test('Clima by its name and by a synonym', async () => {
    const fixture = readingFixture()

    const reading = await read(fixture, 'algo leve e engraçado')

    expect(reading.request).toEqual({ moods: ['leve', 'pra rir'] })
    expect(reading.understood.map((i) => [i.words, i.label])).toEqual([
      ['leve', 'Clima: leve'],
      ['engraçado', 'Clima: pra rir'],
    ])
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

  test('a Nota mínima reads as its Restrição, and one off the steps is not read', async () => {
    const fixture = readingFixture()

    const reading = await read(fixture, 'nota 8 ou mais')
    expect(reading.understood).toEqual([
      {
        field: 'minRating',
        words: 'nota 8 ou mais',
        label: 'nota 8+ no IMDb',
        request: { minRating: 8 },
      },
    ])

    expect((await read(fixture, 'nota 8,3')).request).toEqual({})
    expect((await read(fixture, 'nota 6')).request).toEqual({})
  })

  test.each([
    ['um do Helena Prado', 'Q9000001'],
    ['uma da Helena', 'Q9000001'],
    ['com a Rita Lobo', 'Q9001902'],
    ['dirigido por Helena Prado', 'Q9000001'],
  ])('Com fulano: "%s" is %s', async (text, id) => {
    expect(await fields(readingFixture(), text)).toEqual({ withPeople: [id] })
  })

  test('Com fulano reads as its Restrição, beside the other items', async () => {
    const reading = await read(readingFixture(), 'um da Helena Prado até 2h')

    expect(reading.request).toEqual({
      withPeople: ['Q9000001'],
      maxDuration: 120,
    })
    expect(reading.understood[0]).toEqual({
      field: 'withPeople',
      words: 'da Helena Prado',
      label: 'com Helena Prado',
      request: { withPeople: ['Q9000001'] },
    })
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

  test('"muito conhecido" stays the Clima of popularity', async () => {
    expect(await fields(readingFixture(), 'muito conhecido')).toEqual({
      moods: ['conhecido'],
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
})

describe('each kind of field alone', () => {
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

  test('the year item reads as the Restrição does', async () => {
    const reading = await read(readingFixture(), 'dos anos 90')

    expect(reading.understood).toEqual([
      {
        field: 'year',
        words: 'anos 90',
        label: 'entre 1990 e 1999',
        request: { since: 1990, until: 1999 },
      },
    ])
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
  test('nada lento and nada triste', async () => {
    const reading = await read(readingFixture(), 'nada lento, nada triste')

    expect(reading.request).toEqual({ noSlow: true, noSad: true })
    expect(reading.understood.map((i) => i.label)).toEqual([
      'nada lento',
      'nada triste',
    ])
  })

  test.each(['nada violento', 'sem violência', 'sem tiroteio', 'sem sangue'])(
    '"%s" is nada violento (#539)',
    async (text) => {
      const reading = await read(readingFixture(), `algo pra hoje, ${text}`)

      expect(reading.request).toEqual({ noViolence: true })
      expect(reading.understood.map((i) => i.label)).toEqual(['nada violento'])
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

  test('"um filme" is an article, not a count', async () => {
    expect(await fields(readingFixture(), 'um filme leve')).toEqual({
      moods: ['leve'],
    })
  })

  test('"pelo gosto da Iara" is the Regra de with her among the Presentes', async () => {
    const reading = await read(readingFixture(), 'pelo gosto da Iara')

    expect(reading.request).toEqual({
      rule: 'by',
      by: 'iara',
      attendees: ['iara'],
    })
    expect(reading.understood).toEqual([
      {
        field: 'by',
        words: 'pelo gosto da Iara',
        label: 'pelo gosto de Iara',
        request: { rule: 'by', by: 'iara', attendees: ['iara'] },
      },
    ])
  })
})

describe('Presentes', () => {
  test('"eu" is the logged-in Dono', async () => {
    const fixture = readingFixture()

    expect((await read(fixture, 'eu e a Iara')).request).toEqual({
      attendees: ['bruno', 'iara'],
    })
    expect((await read(fixture, 'eu e a Iara', 'vera')).request).toEqual({
      attendees: ['vera', 'iara'],
    })
  })

  test('a nickname, even of several words and with accents', async () => {
    const fixture = useFixture()
    await fixture.ok(
      change("INSERT INTO apelidos VALUES ('quim', 'Joaquim Zé')"),
    )

    const reading = await read(fixture, 'chegou o joaquim ze')

    expect(reading.request).toEqual({ attendees: ['quim'] })
    expect(reading.understood[0]).toMatchObject({
      words: 'joaquim ze',
      label: 'Presente: Quim',
    })
    expect(reading.notUnderstood).toEqual([])
  })

  test('a name that matches no Pessoa is not understood, never guessed', async () => {
    const reading = await read(readingFixture(), 'eu e a Ana')

    expect(reading.request).toEqual({ attendees: ['bruno'] })
    expect(reading.notUnderstood).toEqual(['Ana'])
  })

  test('a name of more than one Pessoa is ambiguous, with each of them', async () => {
    const fixture = useFixture()
    await fixture.ok(change("INSERT INTO apelidos VALUES ('rosa', 'Teo')"))

    const reading = await read(fixture, 'eu e o Teo')

    expect(reading.request).toEqual({ attendees: ['bruno'] })
    expect(reading.ambiguities).toEqual([
      {
        field: 'attendees',
        words: 'Teo',
        candidates: [
          { id: 'rosa', label: 'Rosa' },
          { id: 'teo', label: 'Teo' },
        ],
      },
    ])
    expect(reading.notUnderstood).toEqual([])
  })
})

describe('Presentes', () => {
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
  test('a title with one match', async () => {
    const reading = await read(readingFixture(), 'parecido com Poeira')

    expect(reading.request).toEqual({ similar: ['tt9001904'] })
    expect(reading.understood).toEqual([
      {
        field: 'similar',
        words: 'Poeira',
        label: 'parecidos com Poeira',
        request: { similar: ['tt9001904'] },
      },
    ])
  })

  test('a Brazilian title finds the film (#469)', async () => {
    const fixture = useFixture()
    const vars = await titledCatalog(fixture, {
      titles: [['tt9001904', 'O Poderoso Chefão', 'IMDb BR']],
    })

    const reading = await fixture.ok(
      readRequest({ text: 'parecido com o poderoso chefao' }),
      vars,
    )

    expect(reading.request).toEqual({ similar: ['tt9001904'] })
  })

  test('a Brazilian title that is the whole query wins over the others (#469)', async () => {
    const fixture = useFixture()
    // "Mar" is inside Maré Baixa, Mar Aberto, Café Amargo...
    const vars = await titledCatalog(fixture, {
      titles: [['tt9001904', 'Mar', 'IMDb BR']],
    })

    const reading = await fixture.ok(
      readRequest({ text: 'parecido com Mar' }),
      vars,
    )

    expect(reading.request).toEqual({ similar: ['tt9001904'] })
  })

  test('the whole title wins over one that starts with it', async () => {
    expect(await fields(readingFixture(), 'igual Fronteira')).toEqual({
      similar: ['tt9000401'],
    })
  })

  test('a leading article the title does not have is left out', async () => {
    expect(await fields(readingFixture(), 'igual ao Poeira')).toEqual({
      similar: ['tt9001904'],
    })
  })

  test('a title of several films is ambiguous, with its candidates', async () => {
    const reading = await read(readingFixture(), 'parecido com Reprise')

    expect(reading.request).toEqual({})
    expect(reading.ambiguities).toEqual([
      {
        field: 'similar',
        words: 'Reprise',
        candidates: [
          { id: 'tt9012601', label: 'Reprise (2011)' },
          { id: 'tt9012602', label: 'Reprise (2004)' },
        ],
      },
    ])
  })

  test('"Título (ano)" picks the film of that year', async () => {
    const reading = await read(readingFixture(), 'parecido com Reprise (2004)')

    expect(reading.request).toEqual({ similar: ['tt9012602'] })
    expect(reading.understood[0]?.words).toBe('Reprise (2004)')
  })
})

describe('Parecido', () => {
  test('a title with no film is ambiguous with no candidate', async () => {
    const reading = await read(readingFixture(), 'tipo Amélie')

    expect(reading.request).toEqual({})
    expect(reading.ambiguities).toEqual([
      { field: 'similar', words: 'Amélie', candidates: [] },
    ])
    expect(reading.notUnderstood).toEqual([])
  })

  test('"entre X e Y" is Parecido with both, even when a title has "e"', async () => {
    const fixture = readingFixture()

    expect((await read(fixture, 'entre Poeira e Coxia')).request).toEqual({
      similar: ['tt9001904', 'tt9005504'],
    })
    expect(
      (await read(fixture, 'entre Sal e Ferrugem e Poeira')).request,
    ).toEqual({ similar: ['tt9000105', 'tt9001904'] })
  })

  test('"entre X e Y" with one title unclear keeps the other', async () => {
    const reading = await read(readingFixture(), 'entre Reprise e Poeira')

    expect(reading.request).toEqual({ similar: ['tt9001904'] })
    expect(reading.ambiguities).toMatchObject([
      { field: 'similar', words: 'Reprise' },
    ])
  })

  test('the title ends where the next understood item starts', async () => {
    expect(
      await fields(readingFixture(), 'parecido com Poeira até 2h'),
    ).toEqual({
      similar: ['tt9001904'],
      maxDuration: 120,
    })
  })
})

describe('the whole sentence', () => {
  test('several fields at once', async () => {
    const reading = await read(
      readingFixture(),
      'eu e a Iara, algo leve, até 2h, tem criança de 7, 3 filmes',
    )

    expect(reading.request).toEqual({
      attendees: ['bruno', 'iara'],
      moods: ['leve'],
      maxDuration: 120,
      child: 7,
      count: 3,
    })
    expect(reading.understood.map((i) => i.label)).toEqual([
      'Presente: Bruno',
      'Presente: Iara',
      'Clima: leve',
      'até 2h',
      'com criança de 7 anos',
      '3 filmes',
    ])
    expect(reading.notUnderstood).toEqual([])
  })

  test('case and accents do not matter', async () => {
    expect(
      await fields(readingFixture(), 'A IARA, ROMANTICO, Nada Lento'),
    ).toEqual({
      attendees: ['iara'],
      moods: ['romântico'],
      noSlow: true,
    })
  })

  test('a longer phrase wins over a shorter one it contains', async () => {
    // "triste" alone is the Clima "pra chorar".
    expect(await fields(readingFixture(), 'triste')).toEqual({
      moods: ['pra chorar'],
    })
    expect(await fields(readingFixture(), 'nada triste')).toEqual({
      noSad: true,
    })
  })

  test('a clause about taste gives nothing and comes back whole', async () => {
    const reading = await read(readingFixture(), 'a Iara odeia terror')

    expect(reading).toEqual({
      text: 'a Iara odeia terror',
      request: {},
      understood: [],
      notUnderstood: ['Iara odeia terror'],
      ambiguities: [],
    })
  })
})

describe('the whole sentence', () => {
  test('a Clima right after a negation is the Clima turned away', async () => {
    const fixture = readingFixture()

    const reading = await read(fixture, 'algo leve, nada de terror')

    expect(reading.request).toEqual({
      moods: ['leve'],
      noMoods: ['assustador'],
    })
    expect(reading.understood.map((i) => [i.words, i.label])).toEqual([
      ['leve', 'Clima: leve'],
      ['nada de terror', 'nada assustador'],
    ])
    expect(reading.notUnderstood).toEqual([])
    expect((await read(fixture, 'sem comédia, sem romance')).request).toEqual({
      noMoods: ['pra rir', 'romântico'],
    })
    expect((await read(fixture, 'não quero terror')).request).toEqual({
      noMoods: ['assustador'],
    })
  })

  test('"só" right before a Clima is the only Clima, and it pulls too', async () => {
    const fixture = readingFixture()

    const reading = await read(fixture, 'só filme de terror, nada lento')

    expect(reading.request).toEqual({
      onlyMoods: ['assustador'],
      moods: ['assustador'],
      noSlow: true,
    })
    expect(reading.understood.map((i) => [i.words, i.label])).toEqual([
      ['só filme de terror', 'só assustador'],
      ['nada lento', 'nada lento'],
    ])
    expect(await fields(fixture, 'apenas comédia')).toEqual({
      onlyMoods: ['pra rir'],
      moods: ['pra rir'],
    })
    expect(await fields(fixture, 'só conhecido')).toEqual({
      moods: ['conhecido'],
    })
  })

  test('a tag of the vocabulary after "tipo", "com a tag" or "só" (#587)', async () => {
    const fixture = readingFixture()

    const reading = await read(fixture, 'tipo enemies to lovers, nada lento')
    expect(reading.request).toEqual({
      tags: ['enemies to lovers'],
      noSlow: true,
    })
    expect(reading.understood.map((i) => [i.words, i.label])).toEqual([
      ['tipo enemies to lovers', 'tag enemies to lovers'],
      ['nada lento', 'nada lento'],
    ])
    expect(await fields(fixture, 'com a tag Feel Good Movie')).toEqual({
      tags: ['feel good movie'],
    })
    expect(await fields(fixture, 'só enemies to lovers')).toEqual({
      onlyTags: ['enemies to lovers'],
      tags: ['enemies to lovers'],
    })
    expect(await fields(fixture, 'só terror')).toEqual({
      onlyMoods: ['assustador'],
      moods: ['assustador'],
    })
  })

  test('"só o que temos" asks for the Casa’s services; "só na Netflix", for that one (#496)', async () => {
    const fixture = readingFixture()

    const ours = await read(fixture, 'só o que temos, nada lento')
    expect(ours.request).toEqual({ onlyOurs: {}, noSlow: true })
    expect(ours.understood.map((i) => [i.field, i.words, i.label])).toEqual([
      ['onlyOurs', 'só o que temos', 'só no que vocês têm'],
      ['noSlow', 'nada lento', 'nada lento'],
    ])
    expect(await fields(fixture, 'somente o que a gente tem')).toEqual({
      onlyOurs: {},
    })

    const netflix = await read(fixture, 'só na Netflix')
    expect(netflix.request).toEqual({ onlyOurs: { services: [8] } })
    expect(netflix.understood.map((i) => i.label)).toEqual(['só Netflix'])
    expect(await fields(fixture, 'só na netflix e só no prime video')).toEqual({
      onlyOurs: { services: [8, 119] },
    })
    expect(await fields(fixture, 'Netflix')).toEqual({})
  })

  test('"nada de" an IMDb genre or a tag excludes it, as the Filtros de lista (#1073)', async () => {
    const fixture = readingFixture()

    const reading = await read(fixture, 'nada de animação, nada lento')
    expect(reading.request).toEqual({
      filters: { exclude: { genres: ['Animation'] } },
      noSlow: true,
    })
    expect(reading.understood.map((i) => [i.field, i.words, i.label])).toEqual([
      ['filters', 'nada de animação', 'sem Animação'],
      ['noSlow', 'nada lento', 'nada lento'],
    ])
    expect(await fields(fixture, 'sem documentário e sem faroeste')).toEqual({
      filters: { exclude: { genres: ['Documentary', 'Western'] } },
    })
    expect(await fields(fixture, 'nada de enemies to lovers')).toEqual({
      filters: { exclude: { tags: ['enemies to lovers'] } },
    })
    // A Clima keeps its words.
    expect(await fields(fixture, 'nada de terror')).toEqual({
      noMoods: ['assustador'],
    })
  })

  test('an IMDb genre or a tag as the head of its clause is the core of the request (#1073)', async () => {
    const fixture = readingFixture()

    const reading = await read(fixture, 'um noir dos anos 40')
    expect(reading.request).toEqual({
      filters: { include: { genres: ['Film-Noir'] } },
      since: 1940,
      until: 1949,
    })
    expect(reading.understood.map((i) => [i.field, i.words, i.label])).toEqual([
      ['filters', 'noir', 'só Noir'],
      ['year', 'anos 40', expect.any(String)],
    ])
    expect(reading.notUnderstood).toEqual([])
    expect(await fields(fixture, 'uma animação, nada de documentário')).toEqual(
      {
        filters: {
          include: { genres: ['Animation'] },
          exclude: { genres: ['Documentary'] },
        },
      },
    )
    expect(await fields(fixture, 'filme de guerra')).toEqual({
      filters: { include: { genres: ['War'] } },
    })
    expect(await fields(fixture, 'um enemies to lovers')).toEqual({
      onlyTags: ['enemies to lovers'],
      tags: ['enemies to lovers'],
    })
    // Not the head, or hedged: not the core.
    expect((await read(fixture, 'algo meio noir')).request).toEqual({})
    expect(await fields(fixture, 'eu e a Iara, um drama')).toMatchObject({
      filters: { include: { genres: ['Drama'] } },
    })
    // The Climas' nouns stay theirs.
    expect(await fields(fixture, 'terror')).toEqual({
      onlyMoods: ['assustador'],
      moods: ['assustador'],
    })
  })

  test('a genre noun as the head of its clause is the only Clima', async () => {
    const fixture = readingFixture()

    const reading = await read(
      fixture,
      'filme de romance pra ver com uma garota',
    )

    expect(reading.request).toEqual({
      onlyMoods: ['romântico'],
      moods: ['romântico'],
    })
    expect(reading.understood.map((i) => [i.words, i.label])).toEqual([
      ['filme de romance', 'só romântico'],
    ])
    expect(await fields(fixture, 'suspense')).toEqual({
      onlyMoods: ['tenso'],
      moods: ['tenso'],
    })
    expect(await fields(fixture, 'terror')).toEqual({
      onlyMoods: ['assustador'],
      moods: ['assustador'],
    })
    expect(await fields(fixture, 'um suspense, nada lento')).toEqual({
      onlyMoods: ['tenso'],
      moods: ['tenso'],
      noSlow: true,
    })
  })

  test('the genre noun after a Clima adjective still heads the request', async () => {
    const fixture = readingFixture()

    expect(await fields(fixture, 'Filme leve, de romance')).toEqual({
      moods: ['leve', 'romântico'],
      onlyMoods: ['romântico'],
    })
    expect(await fields(fixture, 'filme leve de romance')).toEqual({
      moods: ['leve', 'romântico'],
      onlyMoods: ['romântico'],
    })
    expect(await fields(fixture, 'romance leve')).toEqual({
      moods: ['romântico', 'leve'],
      onlyMoods: ['romântico'],
    })
  })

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
    expect(reading.understood.map((i) => [i.field, i.words, i.label])).toEqual([
      ['moods', 'nada muito conhecido', 'Clima: desconhecido'],
    ])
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

  test('"nada triste" stays the Restrição no_sad', async () => {
    expect(await fields(readingFixture(), 'nada de chorar')).toEqual({
      noSad: true,
    })
  })

  test('a negation in another clause does not deny the Clima', async () => {
    expect(await fields(readingFixture(), 'nada de terror; leve')).toEqual({
      noMoods: ['assustador'],
      moods: ['leve'],
    })
  })

  test('the clauses around one about taste are still read', async () => {
    const reading = await read(
      readingFixture(),
      'chegou a Iara; ela adora terror',
    )

    expect(reading.request).toEqual({ attendees: ['iara'] })
    expect(reading.notUnderstood).toEqual(['ela adora terror'])
  })

  test('the words not understood come back as typed, a run each', async () => {
    const reading = await read(
      readingFixture(),
      'algo leve com pipoca, e a Iara traz o vinho',
    )

    expect(reading.request).toEqual({ moods: ['leve'], attendees: ['iara'] })
    expect(reading.notUnderstood).toEqual(['pipoca', 'traz o vinho'])
  })

  test('an empty sentence reads nothing', async () => {
    const empty = {
      request: {},
      understood: [],
      notUnderstood: [],
      ambiguities: [],
    }
    expect(await read(readingFixture(), '')).toEqual({ text: '', ...empty })
    expect(await read(readingFixture(), '  ,  ')).toEqual({
      text: '  ,  ',
      ...empty,
    })
  })

  test('the same sentence always reads the same', async () => {
    const fixture = useFixture()
    const text = 'eu e o Quim, pra rir, dos anos 80, parecido com Poeira'

    expect(await read(fixture, text)).toEqual(await read(fixture, text))
  })
})

describe('the whole sentence', () => {
  test('"eu" with no Dono and no Pessoa so nicknamed is not understood', async () => {
    const fixture = useFixture()
    await fixture.ok(change('UPDATE pessoas SET dono = 0'))
    await fixture.ok(change("DELETE FROM apelidos WHERE apelido = 'eu'"))

    const reading = await read(fixture, 'eu e a Iara')

    expect(reading.request).toEqual({ attendees: ['iara'] })
    expect(reading.notUnderstood).toEqual(['eu'])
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
    breakVocabulary(fixture, /^fillers = \[/mu, 'fillers = 1\nold_fillers = [')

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
  test.each([
    [
      'algo bem conhecido',
      { popularity: 1 },
      'Conhecido ↔ Desconhecido: bem conhecido',
    ],
    [
      'um mais famoso',
      { popularity: 2 },
      'Conhecido ↔ Desconhecido: conhecido',
    ],
    [
      'algo mais desconhecido',
      { popularity: 4 },
      'Conhecido ↔ Desconhecido: desconhecido',
    ],
    [
      'algo bem desconhecido',
      { popularity: 5 },
      'Conhecido ↔ Desconhecido: bem desconhecido',
    ],
    ['algo bem leve', { tone: 1 }, 'Leve ↔ Pesado: bem leve'],
    ['algo mais leve', { tone: 2 }, 'Leve ↔ Pesado: mais leve'],
    ['algo pesado', { tone: 4 }, 'Leve ↔ Pesado: mais pesado'],
    ['algo bem pesado', { tone: 5 }, 'Leve ↔ Pesado: bem pesado'],
    ['um lançamento', { era: 1 }, 'Novo ↔ Clássico: de 2015 pra cá'],
    ['algo recente', { era: 2 }, 'Novo ↔ Clássico: de 2000 pra cá'],
    ['um clássico', { era: 4 }, 'Novo ↔ Clássico: até 1999'],
    ['algo antigo', { era: 4 }, 'Novo ↔ Clássico: até 1999'],
    ['algo bem antigo', { era: 5 }, 'Novo ↔ Clássico: até 1979'],
    [
      'sem arriscar',
      { discovery: 1 },
      'Conhecido do gosto ↔ Descoberta: só o conhecido',
    ],
    [
      'me surpreenda',
      { discovery: 4 },
      'Conhecido do gosto ↔ Descoberta: 40% de apostas',
    ],
    [
      'arrisca',
      { discovery: 4 },
      'Conhecido do gosto ↔ Descoberta: 40% de apostas',
    ],
    ['algo premiado', { acclaim: 2 }, 'Aclamado ↔ Tanto faz: mais aclamado'],
    ['tanto faz a crítica', { acclaim: 5 }, 'Aclamado ↔ Tanto faz: tanto faz'],
    [
      'justo com o grupo',
      { fairness: 2 },
      'Justo com o grupo ↔ Maioria: mais justo',
    ],
    [
      'a maioria decide',
      { fairness: 5 },
      'Justo com o grupo ↔ Maioria: a maioria',
    ],
  ])('"%s" puts the slider on its step', async (text, panel, label) => {
    const reading = await read(readingFixture(), text)

    expect(reading.request).toEqual({ panel })
    expect(reading.understood.map((i) => i.label)).toEqual([label])
    expect(reading.notUnderstood).toEqual([])
  })

  test('the Climas keep their own words', async () => {
    const reading = await read(readingFixture(), 'algo desconhecido e leve')

    expect(reading.request).toEqual({ moods: ['desconhecido', 'leve'] })
  })

  test.each(['nada clássico', 'não quero nada pesado', 'sem nada recente'])(
    '"%s" is not read as that end',
    async (text) => {
      const reading = await read(readingFixture(), text)

      expect(reading.request).toEqual({})
      expect(reading.understood).toEqual([])
    },
  )

  test('several sliders in one sentence, the last step of each', async () => {
    expect(
      await fields(
        readingFixture(),
        'um clássico mais desconhecido, bem pesado, ou melhor, bem antigo',
      ),
    ).toEqual({ panel: { era: 5, popularity: 4, tone: 5 } })
  })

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

  test('an Acrescentar sets a step over the panel asked, the other sliders kept', async () => {
    const reading = await useFixture().ok(
      readRequest({ text: 'mais desconhecido', fields: ADDITION_FIELDS }),
      {},
    )

    expect(
      withAddition({ panel: { era: 4, popularity: 2 } }, reading.request),
    ).toEqual({ panel: { era: 4, popularity: 4 } })
  })
})

describe('the Acrescentar', () => {
  const add = (fixture: Fixture, text: string) =>
    fixture.ok(readRequest({ text, fields: ADDITION_FIELDS }))

  test('applies Presentes, Climas, Restrições and Parecido', async () => {
    const reading = await add(
      readingFixture(),
      'chegou a Iara, leve, até 2h, nada lento, parecido com Poeira',
    )

    expect(reading.request).toEqual({
      attendees: ['iara'],
      moods: ['leve'],
      maxDuration: 120,
      noSlow: true,
      similar: ['tt9001904'],
    })
    expect(reading.notUnderstood).toEqual([])
  })

  test('reads no count, Regra or "de": their words are not understood', async () => {
    const fixture = useFixture()
    await fixture.ok(change("INSERT INTO apelidos VALUES ('rosa', 'Teo')"))

    const reading = await add(
      fixture,
      '3 filmes, pelo gosto da Iara, leve, pelo gosto do Teo',
    )

    expect(reading.request).toEqual({ moods: ['leve'] })
    expect(reading.understood.map((i) => i.label)).toEqual(['Clima: leve'])
    expect(reading.notUnderstood).toEqual([
      '3 filmes',
      'pelo gosto da Iara',
      'pelo gosto do Teo',
    ])
    expect(reading.ambiguities).toEqual([])
  })
})

describe('the Acrescentar', () => {
  test('adds Presentes and Climas, replaces a Restrição, the year range and the Parecido', () => {
    expect(
      withAddition(
        {
          attendees: ['bruno'],
          moods: ['leve'],
          count: 3,
          maxDuration: 90,
          since: 2010,
          similar: ['tt9000101'],
          noSad: true,
        },
        {
          attendees: ['iara', 'bruno'],
          moods: ['tenso'],
          maxDuration: 120,
          until: 2021,
          similar: ['tt9001904'],
        },
      ),
    ).toEqual({
      attendees: ['bruno', 'iara'],
      moods: ['leve', 'tenso'],
      count: 3,
      maxDuration: 120,
      until: 2021,
      similar: ['tt9001904'],
      noSad: true,
    })
  })

  test('other people of Com fulano replace the ones there (#649)', () => {
    expect(
      withAddition(
        { attendees: ['bruno'], withPeople: ['Q9000001'] },
        { withPeople: ['Q9001902'] },
      ),
    ).toEqual({ attendees: ['bruno'], withPeople: ['Q9001902'] })
  })

  test('keeps the year range and the Parecido it does not name', () => {
    expect(
      withAddition(
        { attendees: ['bruno'], since: 2010, similar: ['tt9000101'] },
        { noSlow: true },
      ),
    ).toEqual({
      attendees: ['bruno'],
      since: 2010,
      similar: ['tt9000101'],
      noSlow: true,
    })
  })
})

// Household

// Leitura do pedido of a Casa (#489): its name, or "lá em casa" for the
// Dono's one Casa.

const householdRead = (fixture: Fixture, text: string, owner = 'bruno') =>
  fixture.ok(readRequest({ text }), {}, { owner })

test("a Casa's name reads as the Casa, the longest name winning over a Pessoa's", async () => {
  const reading = await householdRead(useFixture(), 'comédia na Casa do Bruno')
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
  const reading = await householdRead(useFixture(), 'na Casa do Bruno', 'vera')
  expect(reading.request.household).toBeUndefined()
  expect(
    (await householdRead(useFixture(), 'lá em casa', 'vera')).request.household,
  ).toBeUndefined()
})
