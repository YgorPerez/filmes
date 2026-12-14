import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  filmReason,
  importImdb,
  choiceSettingsSet,
  personState,
  pyRound,
  recommend,
  attributionsOf,
  CREDITS,
  compareTuple,
  firstSentence,
  sessionOrder,
} from '../../src/index.ts'
import { suiteFixture, useFixture, type Fixture, ROOT } from '../fixture.ts'
import {
  engineRecommendation,
  evidenceOf,
  film,
  weightsWith,
} from './support.ts'
import { titledCatalog } from '../titled-catalog.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

const all = (fixture: Fixture, count = 100, vars = {}) =>
  engineRecommendation(fixture, { attendees: ['dono'], count }, vars)

const sortedRows = <T>(rows: T[]): T[] =>
  [...rows].sort((a, b) => (String(a) < String(b) ? -1 : 1))

// Content

// `tests/test_caminho_conteudo.py` and `tests/test_ajuste_e_corte.py`: the
// content path by writer, cast, series and genre besides the director, a
// Pessoa's own weight of a link (#1300), and the diminishing return of the
// Evidence.
//
// In the fixture (see its LEIAME), each film from 1901 to 1904 links to
// Bruno's Notas by one predicate only: Maré Cheia by its writer, Voo Noturno
// by Rita Lobo in the cast, Fronteira II by its series, Poeira by its genre;
// Escala em Lisboa also has Rita Lobo, outside the first 3 IMDb credits; Mar
// Aberto is on the same list as Fronteira, which Wikidata puts in P179 but
// is no series. The weights are writer 0.8, cast 0.5, series 1.0, genre 0.3.

const defaultContent = suiteFixture((fixture) => all(fixture))

describe('the content path', () => {
  test('a shared writer links the Nota to the Candidate, at most moderate', () => {
    // A seed of 5 would be strong; the writer's ceiling is moderate.
    expect(evidenceOf(defaultContent(), 'Maré Cheia', 'bruno')).toEqual([
      [
        'deu 10 de 10 a O Farol de Areia (2012), também escrito por Ana Ruiz',
        'moderate',
        'rating',
        // 0.8 × 0.6, ×0.8156 for the 5 of 2025-06-01 (a half-life of 5 years).
        0.3915,
      ],
      [
        'escrito por Ana Ruiz, como 1 filme a que deu nota alta: O Farol de Areia (2012)',
        'weak',
        'metadata',
        0.24,
      ],
    ])
  })

  test('a shared actor links the Nota to the Candidate, at most moderate', () => {
    expect(evidenceOf(defaultContent(), 'Voo Noturno', 'bruno')).toEqual([
      [
        'deu 9 de 10 a Ponte Aérea (2016), também com Rita Lobo',
        'moderate',
        'rating',
        // 0.5 × 0.6, ×0.7528 for the 4.5 of 2024-11-02.
        0.2259,
      ],
      [
        'com Rita Lobo no elenco, como 1 filme a que deu nota alta: Ponte Aérea (2016)',
        'weak',
        'metadata',
        0.15,
      ],
    ])
  })
})

describe('the content path', () => {
  test('an actor outside the first three IMDb credits is weak at most', () => {
    expect(
      sortedRows(evidenceOf(defaultContent(), 'Escala em Lisboa', 'bruno')),
    ).toEqual([
      [
        'com Rita Lobo no elenco, como 1 filme a que deu nota alta: Ponte Aérea (2016)',
        'weak',
        'metadata',
        0.15,
      ],
      [
        'deu 9 de 10 a Ponte Aérea (2016), também com Rita Lobo',
        'weak',
        'rating',
        0.1129,
      ],
    ])
  })

  test('a shared series links the Nota to the Candidate', () => {
    // The Nota on Fronteira is from 2019: still a strong seed, but it keeps
    // only ×0.3363 of its weight (a half-life of 5 years).
    expect(evidenceOf(defaultContent(), 'Fronteira II', 'bruno')).toEqual([
      [
        'deu 10 de 10 a Fronteira (2008), também da série Trilogia da Fronteira',
        'strong',
        'rating',
        0.3363,
      ],
      [
        'da série Trilogia da Fronteira, como 1 filme a que deu nota alta: Fronteira (2008)',
        'weak',
        'metadata',
        0.3,
      ],
    ])
  })

  test('a list in P179 is no series', () => {
    const texts = evidenceOf(defaultContent(), 'Mar Aberto', 'bruno').map(
      ([text]) => text,
    )
    expect(texts.filter((t) => t.includes('série'))).toEqual([])
  })
})

describe('the content path', () => {
  test('a shared genre is weak at most and makes no seed', () => {
    expect(evidenceOf(defaultContent(), 'Poeira', 'bruno')).toEqual([
      [
        'do gênero faroeste, como 4 filmes a que deu nota alta, entre eles O Farol de Areia (2012), ' +
          'Maré Baixa (2015) e Cidade de Vidro (2018)',
        'weak',
        'metadata',
        0.09,
      ],
    ])
  })

  test('a predicate left out of the weights is no path', async () => {
    const fixture = useFixture()
    const engine = weightsWith(fixture, '\nwriter = 0.8\n', '\n')

    expect(
      evidenceOf(await all(fixture, 100, engine), 'Maré Cheia', 'bruno'),
    ).toEqual([['sem fato', 'weak', 'guess', 0]])
  })

  test('a predicate the path cannot word is invalid config', async () => {
    // Python's message named `[caminho.peso]` (a decision of #90).
    const fixture = useFixture()
    const weights = join(fixture.root, 'weights-test.toml')
    const text = readFileSync(join(fixture.config, 'weights.toml'), 'utf8')
    writeFileSync(
      weights,
      text.replace('\nwriter = 0.8\n', '\nwriter = 0.8\npais = 0.1\n'),
    )

    const outcome = await fixture.run(recommend({ attendees: ['dono'] }), {
      FILMES_PESOS: weights,
    })
    expect(outcome.output).toEqual({
      error: {
        code: 'invalid_config',
        message:
          '[path.weight] pais: o caminho de conteúdo não sabe redigir esse predicado',
      },
    })
  })
})

describe('the content path', () => {
  test('a principal actor on three high Notas is moderate at most, and the director strong', async () => {
    // Rosa gave 5, 4.5 and 4.5 to Ensaio Geral, Bastidores and Ato Final, all
    // by Clara Bastos and with Duda Alves. Coxia too, with Duda Alves first
    // in the IMDb credits: the cast's ceiling is moderate, the director's not.
    const out = await engineRecommendation(useFixture(), {
      attendees: ['rosa'],
    })
    const metadata = (film(out, 'Coxia').evidence['rosa'] ?? [])
      .filter((e) => e.kind === 'metadata')
      .map((e) => [e.text, e.strength])
    expect(sortedRows(metadata)).toEqual([
      [
        'com Duda Alves no elenco, como 3 filmes a que deu nota alta: Ensaio Geral (2014), ' +
          'Ato Final (2018) e Bastidores (2016)',
        'moderate',
      ],
      [
        'dirigido por Clara Bastos, como 3 filmes a que deu nota alta: Ensaio Geral (2014), ' +
          'Ato Final (2018) e Bastidores (2016)',
        'strong',
      ],
    ])
  })

  test('seeds with the same title come out in year order', async () => {
    // Rosa gave 4 to both of Nina Vale's Reprise, the 2011 one (tt9012601)
    // and the 2004 one (tt9012602). Same Nota, same title: the year breaks
    // the tie, then the id.
    const out = await engineRecommendation(useFixture(), {
      attendees: ['rosa'],
    })
    expect(
      (film(out, 'Bis').evidence['rosa'] ?? []).map((e) => e.text),
    ).toEqual([
      'dirigido por Nina Vale, como 2 filmes a que deu nota alta: Reprise (2004) e Reprise (2011)',
      'deu 8 de 10 a Reprise (2004), também de Nina Vale',
      'deu 8 de 10 a Reprise (2011), também de Nina Vale',
    ])
  })
})

/** Bruno's cast weight of Como o app escolhe (#1300); the default is 0.5. */
const castWeight = (fixture: Fixture, cast?: number) =>
  fixture.ok(
    choiceSettingsSet({
      person: 'bruno',
      settings: cast === undefined ? {} : { links: { cast } },
    }),
  )

describe('her weight of a link', () => {
  test('Não conta removes the link Evidence', async () => {
    const fixture = useFixture()
    await castWeight(fixture, 0)

    expect(evidenceOf(await all(fixture, 60), 'Voo Noturno', 'bruno')).toEqual([
      ['sem fato', 'weak', 'guess', 0],
    ])
  })

  test('Menos weighs half and keeps the strength', async () => {
    const fixture = useFixture()
    await castWeight(fixture, 0.25)

    // A moderate seed (0.25 × 0.6, ×0.7528 for its age) and weak metadata:
    // the weight never lowers the Força (#1300).
    expect(
      sortedRows(evidenceOf(await all(fixture, 60), 'Voo Noturno', 'bruno')),
    ).toEqual([
      [
        'com Rita Lobo no elenco, como 1 filme a que deu nota alta: Ponte Aérea (2016)',
        'weak',
        'metadata',
        0.075,
      ],
      [
        'deu 9 de 10 a Ponte Aérea (2016), também com Rita Lobo',
        'moderate',
        'rating',
        0.1129,
      ],
    ])
  })

  test('Voltar ao padrão undoes it', async () => {
    const fixture = useFixture()
    await castWeight(fixture, 0)
    await castWeight(fixture)

    expect(
      evidenceOf(await all(fixture, 60), 'Voo Noturno', 'bruno')[0]?.[1],
    ).toBe('moderate')
  })
})

describe('her weight of a link', () => {
  test('a new weight replaces the old; Mais weighs 1.5 without a stronger strength', async () => {
    const fixture = useFixture()
    await castWeight(fixture, 0)
    await castWeight(fixture, 0.75)

    expect(
      evidenceOf(await all(fixture, 60), 'Voo Noturno', 'bruno')[0],
    ).toEqual([
      'deu 9 de 10 a Ponte Aérea (2016), também com Rita Lobo',
      'moderate',
      'rating',
      // 0.5 × 1.5 × 0.6, ×0.7528 for its age.
      0.3388,
    ])
  })

  test('a Declarado about the actor beats her weight of the link', async () => {
    const fixture = useFixture()
    await castWeight(fixture, 0)
    await fixture.ok(
      personState({
        person: 'bruno',
        text: 'adoro o Davi Couto',
        target: 'Q9001803',
        reaction: 'like',
      }),
    )

    const lines = evidenceOf(
      await all(fixture, 60),
      'Risos de Domingo',
      'bruno',
    )
    expect(lines).toHaveLength(1)
    expect(lines[0]?.slice(1, 3)).toEqual(['strong', 'stated'])
  })
})

describe('every Evidence counts, with diminishing returns', () => {
  // #997: sorted by magnitude, the i-th contribution weighs decay^(i − 1);
  // the Já visto stays outside and counts whole.
  const sigmoid = (sum: number) => pyRound(1 / (1 + Math.exp(-sum)), 4)
  const decayed = (values: number[], decay: number) =>
    [...values]
      .sort((a, b) => Math.abs(b) - Math.abs(a))
      .reduce((sum, v, i) => sum + v * decay ** i, 0)
  const withDecay = (fixture: Fixture, decay: number) =>
    weightsWith(fixture, '\ndecay = 0.8\n', `\ndecay = ${decay}\n`)
  // #1535: the lines through one elo (the entity and the predicate) are one
  // count, the strongest whole and the others at `same_link_weight`; the
  // decay runs over the counts. The elo is read from the line's words.
  const ELO =
    /, também (de|escrito por|com fotografia de|produzido por|criada por|com|da série) (.+)$|^(dirigido por|escrito por|da série|do gênero|com fotografia de|produzido por|criada por) (.+?), como |^com (.+?) no elenco, como /u
  const LINK: Readonly<Record<string, string>> = {
    de: 'director',
    'dirigido por': 'director',
    'escrito por': 'writer',
    'com fotografia de': 'cinematography',
    'produzido por': 'producer',
    'criada por': 'creator',
    com: 'cast',
    'da série': 'series',
    'do gênero': 'genre',
  }
  const eloOf = (text: string): string | null => {
    const m = ELO.exec(text)
    if (m === null) return null
    if (m[5] !== undefined) return `cast:${m[5]}`
    return `${LINK[m[1] ?? m[3] ?? '']}:${m[2] ?? m[4]}`
  }
  type Line = { readonly text: string; readonly contribution: number }
  const counted = (lines: ReadonlyArray<Line>, same = 0.25): number[] => {
    const counts: number[] = []
    const at = new Map<string, number>()
    for (const line of [...lines].sort(
      (a, b) => Math.abs(b.contribution) - Math.abs(a.contribution),
    )) {
      const elo = eloOf(line.text)
      const i = elo === null ? undefined : at.get(elo)
      if (i === undefined) {
        if (elo !== null) at.set(elo, counts.length)
        counts.push(line.contribution)
      } else counts[i] = counts[i]! + line.contribution * same
    }
    return counts
  }
  const withSameLink = (fixture: Fixture, weight: number) =>
    weightsWith(
      fixture,
      'same_link_weight = 0.25',
      `same_link_weight = ${weight}`,
    )

  const defaultUtility = suiteFixture((fixture) => all(fixture, 60))

  test('the strongest counts whole and each one after counts less', () => {
    const out = defaultUtility()
    // A film with more than one count: As Horas Lentas has only Helena
    // Prado's elo (#1535).
    const f = out.films.find(
      (g) => counted(g.evidence['bruno'] ?? []).length > 2,
    )!
    const lines = f.evidence['bruno'] ?? []

    expect(f.utility['bruno']).toBe(sigmoid(decayed(counted(lines), 0.8)))
  })

  test('the lines through one elo are one count (#1535)', () => {
    const f = film(defaultUtility(), 'As Horas Lentas')
    const lines = f.evidence['bruno'] ?? []
    const helena = lines.filter(
      (e) => eloOf(e.text) === 'director:Helena Prado',
    )
    expect(helena.length).toBeGreaterThan(1)
    const each = lines.map((e) => e.contribution)

    expect(f.utility['bruno']).toBe(sigmoid(decayed(counted(lines), 0.8)))
    expect(f.utility['bruno']).toBeLessThan(sigmoid(decayed(each, 0.8)))
  })

  test('the weight of the rest of an elo is the config’s: 0 leaves the strongest alone', async () => {
    const fixture = useFixture()
    const f = film(
      await all(fixture, 60, withSameLink(fixture, 0)),
      'As Horas Lentas',
    )
    const lines = f.evidence['bruno'] ?? []

    expect(f.utility['bruno']).toBe(sigmoid(decayed(counted(lines, 0), 0.8)))
  })

  test('a weaker Evidence still raises the utility', () => {
    const f = film(defaultUtility(), 'As Horas Lentas')
    const contributions = (f.evidence['bruno'] ?? []).map((e) => e.contribution)
    const [strongest] = [...contributions].sort(
      (a, b) => Math.abs(b) - Math.abs(a),
    )

    expect(f.utility['bruno']).toBeGreaterThan(sigmoid(strongest ?? 0))
  })

  test('the decay is the config’s: a smaller one gives less', async () => {
    const fixture = useFixture()
    const f = film(
      await all(fixture, 60, withDecay(fixture, 0.5)),
      'As Horas Lentas',
    )
    const lines = f.evidence['bruno'] ?? []

    expect(f.utility['bruno']).toBe(sigmoid(decayed(counted(lines), 0.5)))
  })

  test('a Já visto is outside the decay and always counts whole', () => {
    const f = film(defaultUtility(), 'O Farol de Areia')
    const evidence = f.evidence['bruno'] ?? []
    const seen = evidence
      .filter((e) => e.text === 'já viu')
      .map((e) => e.contribution)
    const others = evidence.filter((e) => e.text !== 'já viu')
    expect(seen).toHaveLength(1)
    expect(others.length).toBeGreaterThan(0)

    expect(f.utility['bruno']).toBe(
      sigmoid((seen[0] ?? 0) + decayed(counted(others), 0.8)),
    )
  })
})

describe('the content path by cinematography and producer', () => {
  // The Dono's decision on #283: both join the path at most weak, with
  // weight 0.5. In the fixture, Luz Rasante shares its cinematographer and
  // Bilheteria its producer with Contraluz, which nobody rated: Vera gives it
  // 10 here (a 5, a strong seed). All three have 900 votes: only Candidates
  // with a lower minimum.
  const SEED =
    'Const,Your Rating,Date Rated,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors\n' +
    'tt9028403,10,2025-03-01,Contraluz,Contraluz,https://www.imdb.com/title/tt9028403/,Movie,7.2,101,2013,Drama,900,2013-04-05,\n'
  const vera = async (fixture: Fixture) => {
    await fixture.ok(
      importImdb({
        person: 'vera',
        original: 'ratings.csv',
        content: new TextEncoder().encode(SEED),
        author: AUTHOR,
      }),
    )
    return engineRecommendation(
      fixture,
      { attendees: ['vera'], count: 100 },
      weightsWith(fixture, 'min_votes = 1000', 'min_votes = 900'),
    )
  }

  const veraContent = suiteFixture(vera)

  test('a shared cinematographer links the Nota to the Candidate, at most weak', () => {
    const out = veraContent()
    expect(sortedRows(evidenceOf(out, 'Luz Rasante', 'vera'))).toEqual([
      [
        'com fotografia de Íris Penha, como 1 filme a que deu nota alta: Contraluz (2013)',
        'weak',
        'metadata',
        // 0.5 × 0.3.
        0.15,
      ],
      [
        'deu 10 de 10 a Contraluz (2013), também com fotografia de Íris Penha',
        'weak',
        'rating',
        // 0.5 × 0.3, ×0.787 for the 5 of 2025-03-01.
        0.1181,
      ],
    ])
    expect(filmReason(film(out, 'Luz Rasante').evidence)).toEqual({
      kind: 'entity',
      name: 'Íris Penha',
      people: ['vera'],
    })
  })

  test('a shared producer links the Nota to the Candidate, at most weak', () => {
    const out = veraContent()
    expect(sortedRows(evidenceOf(out, 'Bilheteria', 'vera'))).toEqual([
      [
        'deu 10 de 10 a Contraluz (2013), também produzido por Nestor Gil',
        'weak',
        'rating',
        0.1181,
      ],
      [
        'produzido por Nestor Gil, como 1 filme a que deu nota alta: Contraluz (2013)',
        'weak',
        'metadata',
        0.15,
      ],
    ])
    expect(filmReason(film(out, 'Bilheteria').evidence)).toEqual({
      kind: 'entity',
      name: 'Nestor Gil',
      people: ['vera'],
    })
  })

  test('her weight of each link reaches it', async () => {
    const fixture = useFixture()
    await fixture.ok(
      choiceSettingsSet({
        person: 'vera',
        settings: { links: { cinematography: 0, producer: 0.75 } },
      }),
    )
    const out = await vera(fixture)

    expect(evidenceOf(out, 'Luz Rasante', 'vera')).toEqual([
      ['sem fato', 'weak', 'guess', 0],
    ])
    // 1.5 × the weight, and still weak.
    expect(sortedRows(evidenceOf(out, 'Bilheteria', 'vera'))).toEqual([
      [
        'deu 10 de 10 a Contraluz (2013), também produzido por Nestor Gil',
        'weak',
        'rating',
        0.1772,
      ],
      [
        'produzido por Nestor Gil, como 1 filme a que deu nota alta: Contraluz (2013)',
        'weak',
        'metadata',
        0.225,
      ],
    ])
  })
})

// The fixture's `tt90535NN` (#535): two more films of Helena Prado, whose
// films Bruno rated (101–103) are dramas. Ensaio Aberto is a drama too;
// Bastidores do Farol is a documentary, with no IMDb genre in common.
describe('a link with no genre in common', () => {
  const lowVotes = async (fixture: Fixture) =>
    all(
      fixture,
      200,
      weightsWith(fixture, 'min_votes = 1000', 'min_votes = 900'),
    )

  const strengths = (out: Awaited<ReturnType<typeof all>>, title: string) =>
    evidenceOf(out, title, 'bruno')
      .filter(([text]) => text.includes('Helena Prado'))
      .map(([, strength]) => strength)

  const lowVotesContent = suiteFixture(lowVotes)

  test('keeps the link ceiling on a film that shares a genre with the seed', () => {
    const out = lowVotesContent()
    expect(strengths(out, 'Ensaio Aberto')).toContain('strong')
  })

  test("caps a director's documentary at weak when the seeds are dramas", () => {
    const out = lowVotesContent()
    const found = strengths(out, 'Bastidores do Farol')
    expect(found.length).toBeGreaterThan(0)
    expect(new Set(found)).toEqual(new Set(['weak']))
  })
})

// Content genre labels

describe('genre labels in the content path', () => {
  test('a genre with only an English label says it in Portuguese where the tags have it (#1034)', async () => {
    const fixture = useFixture()
    const entities = readFileSync(
      join(ROOT, 'tests/fixture/catalogo/entidades.csv'),
      'utf8',
    ).replace('Q9001904,faroeste', 'Q9001904,western film')
    expect(entities).toContain('Q9001904,western film')
    const vars = await titledCatalog(fixture, {
      files: { 'entidades.csv': entities },
    })

    const [line] = evidenceOf(await all(fixture, 100, vars), 'Poeira', 'bruno')

    expect(line?.[0]).toMatch(/^do gênero faroeste, como 4 filmes/u)
  })

  /** Poeira's genre as `label`, with only an English label on Wikidata. */
  const englishGenre = async (fixture: Fixture, label: string) => {
    const read = (name: string) =>
      readFileSync(join(ROOT, 'tests/fixture/catalogo', name), 'utf8')
    return titledCatalog(fixture, {
      files: {
        'entidades.csv': read('entidades.csv').replace(
          'Q9001904,faroeste',
          `Q9001904,${label}`,
        ),
        'rotulos_wikidata.csv': `${read('rotulos_wikidata.csv')}Q9001904,,${label},,\n`,
      },
    })
  }

  test('a genre with only an English label takes its words from genre_labels.toml (#1058)', async () => {
    const fixture = useFixture()
    const vars = await englishGenre(fixture, 'psychological thriller film')

    const [line] = evidenceOf(await all(fixture, 100, vars), 'Poeira', 'bruno')

    expect(line?.[0]).toMatch(/^do gênero thriller psicológico, como 4/u)
  })

  const acidWestern = suiteFixture(async (fixture) => {
    const before = film(await all(fixture), 'Poeira')
    const vars = await englishGenre(fixture, 'acid western film')
    const after = film(await all(fixture, 100, vars), 'Poeira')
    await fixture.ok(
      personState({
        person: 'bruno',
        text: 'adoro esses faroestes',
        target: 'Q9001904',
        reaction: 'like',
      }),
      vars,
    )

    const declared = evidenceOf(
      await all(fixture, 100, vars),
      'Poeira',
      'bruno',
    )
    return { before, after, declared }
  })

  test('a genre with no Portuguese words still counts, with no line (#1058)', () => {
    const { before, after } = acidWestern()

    expect(before.evidence['bruno']?.[0]?.text).toMatch(/^do gênero faroeste/u)
    expect(after.evidence['bruno']).toEqual([])
    expect(after.utility['bruno']).toBe(before.utility['bruno'])
  })

  test('a Declarado about a genre with no Portuguese words leaves the genre out (#1058)', () => {
    const [line] = acidWestern().declared

    expect(line?.[0]).toBe('disse "adoro esses faroestes"')
  })
})

// Credits

// The credits page's list (#292): every source the engine reads, with the
// wording its terms require, once, so the cards carry none.

const named = (source: string) => {
  const credit = CREDITS.find((c) => c.source === source)
  if (!credit) throw new Error(`no credit for ${source}`)
  return credit
}

describe('the credits', () => {
  test('carry every attribution a Recommendation can return, word for word', () => {
    const every = attributionsOf([
      'IMDb',
      'TMDB',
      'Does the Dog Die',
      'Tag Genome',
      'Trakt da Ana',
      'Wikipedia',
    ])
    expect(every).toHaveLength(6)
    for (const { source, text } of every)
      expect(named(source).notice).toBe(text)
  })

  test('name each source the engine reads, once, with its page', () => {
    const sources = CREDITS.map((c) => c.source)
    expect(sources).toEqual([
      'IMDb',
      'TMDB',
      'JustWatch',
      'Wikidata',
      'Wikipedia',
      'MovieLens',
      'Tag Genome',
      'OMDb',
      'Rotten Tomatoes',
      'Metacritic',
      'Does the Dog Die',
      'Trakt',
      'Letterboxd',
      'Simkl',
      'TV Time',
      'YouTube',
    ])
    expect(new Set(sources).size).toBe(sources.length)
    for (const { url } of CREDITS) expect(url).toMatch(/^https:\/\//)
  })

  test('OMDb and MovieLens get what their licenses ask', () => {
    expect(named('OMDb').notice).toContain('CC BY-NC 4.0')
    expect(named('Wikipedia').notice).toContain('CC BY-SA 4.0')
    expect(named('MovieLens').notice).toContain('não endossa')
    expect(named('Wikidata').notice).toContain('CC0')
    expect(named('Letterboxd').notice).toBeNull()
  })

  test('JustWatch, where-to-watch data, carries the line the block shows (#482)', () => {
    expect(named('JustWatch')).toEqual({
      source: 'JustWatch',
      url: 'https://www.justwatch.com/br',
      notice: 'Dados de onde assistir: JustWatch.',
    })
  })
})

// Edges

// Pieces of the pipeline with cases the fixture does not reach: the first
// sentence of a synopsis and the order of Sessions on the same day.

test.each([
  [null, null],
  ['', null],
  ['Sem ponto final', 'Sem ponto final'],
  ['Uma frase. Outra.', 'Uma frase.'],
  ['O Sr. Lemos chega. Depois sai.', 'O Sr. Lemos chega.'],
  ['Ele disse "chega!" e saiu.', 'Ele disse "chega!"'],
  ['Fim… e mais', 'Fim…'],
  ['Versão 2.0 saiu. Ok', 'Versão 2.0 saiu.'],
  ['. começa com ponto', '.'],
  ['Dr.\u{2003}Lemos chega.', 'Dr.\u{2003}Lemos chega.'],
  ['Termina na quebra.\n', 'Termina na quebra.'],
])('the first sentence of %j is %j', (text, sentence) => {
  expect(firstSentence(text)).toBe(sentence)
})

test('a second Session on a day comes after the first, by number', () => {
  const ids = [
    '2026-11-20-bruno-10',
    '2026-11-20-bruno',
    '2026-11-20-bruno-9',
    '2026-11-19-iara',
    '2026-11-20-bruno-2',
    'x-3',
  ]
  const sorted = ids
    .map((id) => ({ id, key: sessionOrder({ id, date: id.slice(0, 10) }) }))
    .sort((a, b) => compareTuple([...a.key], [...b.key]))
    .map(({ id }) => id)

  expect(sorted).toEqual([
    '2026-11-19-iara',
    '2026-11-20-bruno',
    '2026-11-20-bruno-2',
    '2026-11-20-bruno-9',
    '2026-11-20-bruno-10',
    'x-3',
  ])
  expect(sessionOrder({ id: 'x-3', date: 'x-3' })).toEqual(['x-3', 'x-3', 1n])
})

// Show content

// The content path across kinds (#509, map #460 decision 6): a Série de TV
// has the Wikidata edges of a film plus its creator (`criador`), and film
// Notas seed shows and show Notas seed films through the entities they
// share.
//
// In the fixture (LEIAME, "Séries de TV"): O Vale Calado has Ana Ruiz as a
// writer and Rita Lobo in the cast, like O Farol de Areia and Ponte Aérea,
// which Bruno rated; Leo Matos created Vila Serena and Estação Norte; Nina
// Teles is in the cast of Vila Serena and of Pequenos Milagres, a film.
// Rita Lobo is outside O Vale Calado's first 3 IMDb credits.

/** Vera gives Vila Serena a 10 (a 5, a strong seed). */
const veraRatesVilaSerena = (fixture: Fixture) =>
  fixture.ok(
    importImdb({
      person: 'vera',
      original: 'ratings.csv',
      content: new TextEncoder().encode(
        'Const,Your Rating,Date Rated,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors\n' +
          'tt9050701,10,2025-03-01,Vila Serena,Vila Serena,https://www.imdb.com/title/tt9050701/,TV Series,8.4,45,2019,Drama,52000,2019-03-01,\n',
      ),
      author: AUTHOR,
    }),
  )

// the content path across kinds:
test('film Notas reach a show through its writer and its cast, the supporting cast at most weak', async () => {
  const out = await engineRecommendation(useFixture(), {
    attendees: ['dono'],
    count: 10,
    kind: 'show',
  })

  expect(sortedRows(evidenceOf(out, 'O Vale Calado', 'bruno'))).toEqual([
    [
      'com Rita Lobo no elenco, como 1 filme a que deu nota alta: Ponte Aérea (2016)',
      'weak',
      'metadata',
      0.15,
    ],
    [
      'deu 10 de 10 a O Farol de Areia (2012), também escrito por Ana Ruiz',
      'moderate',
      'rating',
      0.3915,
    ],
    [
      'deu 9 de 10 a Ponte Aérea (2016), também com Rita Lobo',
      // Outside the show's first 3 IMDb credits: weak at most.
      'weak',
      'rating',
      // 0.5 × 0.3, ×0.7528 for the 4.5 of 2024-11-02.
      0.1129,
    ],
    [
      'escrito por Ana Ruiz, como 1 filme a que deu nota alta: O Farol de Areia (2012)',
      'weak',
      'metadata',
      0.24,
    ],
  ])
})

test('the creator links a show Nota to another show, up to strong', async () => {
  const fixture = useFixture()
  await veraRatesVilaSerena(fixture)
  const out = await engineRecommendation(fixture, {
    attendees: ['vera'],
    count: 10,
    kind: 'show',
  })

  expect(sortedRows(evidenceOf(out, 'Estação Norte', 'vera'))).toEqual([
    [
      'criada por Leo Matos, como 1 série a que deu nota alta: Vila Serena (2019)',
      'weak',
      'metadata',
      0.3,
    ],
    [
      'deu 10 de 10 a Vila Serena (2019), também criada por Leo Matos',
      'strong',
      'rating',
      // 1.0 × 1.0, ×0.7876 for the 5 of 2025-03-01.
      0.7876,
    ],
    // Vera watched two episodes of Estação Norte (#513): Já visto, weighing nothing (#996).
    ['já viu', 'strong', 'stated', 0],
  ])
  expect(filmReason(film(out, 'Estação Norte').evidence)).toEqual({
    kind: 'entity',
    name: 'Leo Matos',
    people: ['vera'],
  })
})

test('a show Nota reaches a film through a shared actor', async () => {
  const fixture = useFixture()
  await veraRatesVilaSerena(fixture)
  const out = await engineRecommendation(fixture, {
    attendees: ['vera'],
    count: 100,
  })

  expect(sortedRows(evidenceOf(out, 'Pequenos Milagres', 'vera'))).toEqual([
    [
      'com Nina Teles no elenco, como 1 série a que deu nota alta: Vila Serena (2019)',
      'weak',
      'metadata',
      0.15,
    ],
    [
      'deu 10 de 10 a Vila Serena (2019), também com Nina Teles',
      'moderate',
      'rating',
      0.2363,
    ],
  ])
})
