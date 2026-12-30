import { Effect } from 'effect'
import { factId, pyInt, casefold, pySum } from '../compat/text.ts'
import {
  makeEvidence,
  type Evidence,
  criticsStrength,
  contribution,
} from '../evidence/ruler.ts'
import type { EngineError, Weights } from '../runtime/EngineError.ts'
import type { Run } from '../runtime/Run.ts'
import {
  KeptAnswersOnly,
  Omdb,
  OMDB_NAME,
  DDD_ATTRIBUTION,
  DDD_NAME,
} from '../sources/Source.ts'
import { JUSTWATCH_ATTRIBUTION } from '../sources/watch-providers.ts'
import type { SqliteError } from '../sqlite/Sqlite.ts'
import { GUARDIAN_NAME } from '../sources/Guardian.ts'
import { TMDB_ATTRIBUTION } from '../sources/Tmdb.ts'

// The critics' score (#282): Rotten Tomatoes and Metacritic, from the OMDb answer of a film in the first
// `[constraints] on_demand_reach` places, the only films OMDb's terms let filmes ask about.
//
// Each score is a film line ("93% no Rotten Tomatoes"). The bonus is `[critics] weight` times the mean of the
// film's scores, from 0 to 1, split evenly over its lines. Like the IMDb rating's, it adds to the Regra's score and
// never to anyone's utility, and the lines do not count as a Fact. A film without a score gets no line and no
// bonus.

/** The `fato_id` prefix of the lines, which tells them apart in the
 * output. */
export const CRITICS_TABLE = 'critics'

/** One critics' score of a film. */
export interface CriticsScore {
  readonly source: 'Rotten Tomatoes' | 'Metacritic'
  /** From 0 to 100 in both: Rotten Tomatoes' is a percentage. */
  readonly score: number
  /** "93% no Rotten Tomatoes", "nota 81 no Metacritic". */
  readonly text: string
}

type Answer = Effect.Success<ReturnType<(typeof Omdb.Service)['critics']>>

const scoresIn = (answer: Answer): ReadonlyArray<CriticsScore> => {
  const { rottenTomatoes, metacritic } = answer ?? {}
  return [
    ...(rottenTomatoes === undefined
      ? []
      : [
          {
            source: 'Rotten Tomatoes' as const,
            score: rottenTomatoes,
            text: `${rottenTomatoes}% no Rotten Tomatoes`,
          },
        ]),
    ...(metacritic === undefined
      ? []
      : [
          {
            source: 'Metacritic' as const,
            score: metacritic,
            text: `nota ${metacritic} no Metacritic`,
          },
        ]),
  ]
}

/** The film's critics' scores, for its page; none without one or without the
 * key. Only a Pessoa's page asks OMDb, and waits little for it (#5580): a
 * visitor's has what is already kept. */
export const criticsScores = Effect.fnUntraced(function* (
  filmId: string,
  hasViewer: boolean,
) {
  const omdb = yield* Omdb
  return scoresIn(
    yield* hasViewer
      ? omdb.criticsSoon(filmId)
      : Effect.provideService(omdb.critics(filmId), KeptAnswersOnly, true),
  )
})

/** The film's critics' lines, each carrying its share of the bonus. */
export const criticsLines = (
  filmId: string,
  weight: number,
): Effect.Effect<
  ReadonlyArray<Evidence>,
  EngineError | SqliteError,
  Omdb | Run
> =>
  Effect.gen(function* () {
    const answer = yield* (yield* Omdb).critics(filmId)
    if (answer === undefined) return []
    const scores = scoresIn(answer)
    return scores.map(({ source, score, text }) =>
      makeEvidence({
        person: null,
        filmId,
        text,
        source: OMDB_NAME,
        date: answer.date,
        strength: criticsStrength(),
        kind: 'metadata',
        factId: factId(CRITICS_TABLE, filmId, source, pyInt(score)),
        base: (weight * score) / 100 / scores.length,
        countsAsFact: false,
      }),
    )
  })

// The attributions the sources used by a recommendation require (`recomendacao/atribuicoes.py`). Not "créditos", so
// as not to mix it up with the cast credits.
//
// The IMDb is always there: every Candidate comes from its datasets. The others come in when some Evidence returned
// has a source with their name ("Trakt da Ana"); TMDB also when some film comes with a poster or a Portuguese
// title.
//
// `CREDITS` feeds the app's credits page (#292): every source the engine reads, with these texts word for word and
// what the other licenses ask (OMDb's CC BY-NC 4.0, MovieLens' "may not state or imply any endorsement"), and
// nothing on the cards but JustWatch's line on the "Onde assistir" block (#482). Only the source, its site and its
// notice live here; what filmes takes from each is the page's copy (`frontend/src/ui/credits.copy.ts`). A new
// source adds its line here and its use there.

export interface Attribution {
  readonly source: string
  readonly text: string
}

const ALWAYS = 'IMDb'

/** What Trakt asks to be shown wherever its data is (the import too). */
export const TRAKT_ATTRIBUTION: Attribution = {
  source: 'Trakt',
  text: 'Finder uses Trakt but is not endorsed or certified by Trakt',
}

/** What MovieLens' Usage License asks: the citation of Harper & Konstan
 * and no implied endorsement. */
const movielensNotice = (datasets: string) =>
  `${datasets}, do GroupLens Research, da Universidade de Minnesota ` +
  '(F. Maxwell Harper e Joseph A. Konstan, 2015, https://doi.org/10.1145/2827872). ' +
  'O GroupLens não endossa o Finder.'

/** Source → the text it requires, in the order they come out. */
const TEXTS: ReadonlyArray<Attribution> = [
  // The statement the non-commercial datasets' licence asks for, word for
  // word: help.imdb.com, "Can I use IMDb data in my software?", item 4
  // (#2537). "Used with permission" is IMDb's wording for that licence, not a
  // separate grant.
  {
    source: 'IMDb',
    text: 'Information courtesy of IMDb (https://www.imdb.com). Used with permission.',
  },
  { source: DDD_NAME, text: DDD_ATTRIBUTION },
  {
    source: 'Tag Genome',
    text:
      'Tag Genome 2021, de Kotkov, Maslov e Neovius ' +
      '(https://grouplens.org/datasets/movielens/tag-genome-2021/), sob licença CC BY-NC 3.0 ' +
      '(https://creativecommons.org/licenses/by-nc/3.0/)',
  },
  // The genome that fills the films the Tag Genome 2021 lacks (#410).
  {
    source: 'MovieLens ml-latest',
    text: movielensNotice('MovieLens ml-latest'),
  },
  TRAKT_ATTRIBUTION,
  TMDB_ATTRIBUTION,
  {
    source: 'Wikipedia',
    text:
      'Competições de Cannes, Berlim e Veneza das páginas da Wikipedia em inglês ' +
      '(https://en.wikipedia.org), sob licença CC BY-SA 4.0 ' +
      '(https://creativecommons.org/licenses/by-sa/4.0/)',
  },
]

/** The sources on the credits page, in the order it shows them. */
export type CreditSource =
  | 'IMDb'
  | 'TMDB'
  | 'JustWatch'
  | 'Wikidata'
  | 'Wikipedia'
  | 'MovieLens'
  | 'Tag Genome'
  | 'OMDb'
  | 'Rotten Tomatoes'
  | 'Metacritic'
  | 'Does the Dog Die'
  | 'Trakt'
  | 'Letterboxd'
  | 'Simkl'
  | 'TV Time'
  | 'YouTube'
  | 'OpenSubtitles'
  | 'Subdl'
  | 'SubSource'
  | 'DeepL'
  | 'AniSkip'
  | 'IntroDB'
  | 'SkipTheFiller'
  | 'AniBridge'
  | 'Fribb/anime-lists'
  | 'The Guardian'

/** A source on the credits page: its name, where it lives, and the notice
 * its terms ask for, or `null` when they ask for none. */
export interface Credit {
  readonly source: CreditSource
  readonly url: string
  readonly notice: string | null
}

const textOf = (source: string) => {
  const found = TEXTS.find((t) => t.source === source)
  if (!found) throw new Error(`no attribution for ${source}`)
  return found.text
}

/** Every source the engine reads, in the order the credits page shows. */
export const CREDITS: ReadonlyArray<Credit> = [
  {
    source: 'IMDb',
    url: 'https://www.imdb.com',
    notice: textOf('IMDb'),
  },
  {
    source: 'TMDB',
    url: 'https://www.themoviedb.org',
    notice: TMDB_ATTRIBUTION.text,
  },
  {
    source: 'JustWatch',
    url: 'https://www.justwatch.com/br',
    notice: JUSTWATCH_ATTRIBUTION.text,
  },
  {
    source: 'Wikidata',
    url: 'https://www.wikidata.org',
    notice: 'Dados do Wikidata, em domínio público (CC0).',
  },
  {
    source: 'Wikipedia',
    url: 'https://en.wikipedia.org',
    notice: textOf('Wikipedia'),
  },
  {
    source: 'MovieLens',
    url: 'https://grouplens.org/datasets/movielens/',
    notice: movielensNotice('MovieLens ml-32m e ml-latest'),
  },
  {
    source: 'Tag Genome',
    url: 'https://grouplens.org/datasets/movielens/tag-genome-2021/',
    notice: textOf('Tag Genome'),
  },
  {
    source: 'OMDb',
    url: 'https://www.omdbapi.com',
    notice:
      'Dados do OMDb (https://www.omdbapi.com), sob licença CC BY-NC 4.0 ' +
      '(https://creativecommons.org/licenses/by-nc/4.0/)',
  },
  {
    source: 'Rotten Tomatoes',
    url: 'https://www.rottentomatoes.com',
    notice:
      'Rotten Tomatoes® e Tomatometer® são marcas da Fandango; o Finder não é endossado por ela.',
  },
  {
    source: 'Metacritic',
    url: 'https://www.metacritic.com',
    notice:
      'Metacritic e Metascore são marcas da Fandom; o Finder não é endossado por ela.',
  },
  {
    source: 'Does the Dog Die',
    url: 'https://www.doesthedogdie.com',
    notice: DDD_ATTRIBUTION,
  },
  {
    source: 'Trakt',
    url: 'https://trakt.tv',
    notice: TRAKT_ATTRIBUTION.text,
  },
  {
    source: 'Letterboxd',
    url: 'https://letterboxd.com',
    notice: null,
  },
  {
    source: 'Simkl',
    url: 'https://simkl.com',
    notice: null,
  },
  {
    source: 'TV Time',
    url: 'https://www.tvtime.com',
    notice: null,
  },
  {
    source: 'YouTube',
    url: 'https://www.youtube.com',
    notice: null,
  },
  // The playback's sources (#2537), as their terms read on 2026-12-21 (map
  // #2650). OpenSubtitles.com's terms for integrators ask a free key, which
  // is the app's, for this credit word for word, linked to the site, where
  // subtitles are picked (the player's Legendas say it too) and in the store
  // listing. Subdl's terms ask for no attribution: its line is a courtesy.
  // SubSource's API terms ask for nothing.
  {
    source: 'OpenSubtitles',
    url: 'https://opensubtitles.com',
    notice: 'Subtitles provided by OpenSubtitles.com',
  },
  {
    source: 'Subdl',
    url: 'https://subdl.com',
    notice: 'Legendas do Subdl (https://subdl.com).',
  },
  {
    source: 'SubSource',
    url: 'https://subsource.net',
    notice: null,
  },
  // DeepL API terms §8.3.3 (deepl.com/pro-license): an app shows DeepL's
  // name next to what it translated and does not make DeepL answer for it.
  {
    source: 'DeepL',
    url: 'https://www.deepl.com',
    notice:
      'Traduções de legendas pela API do DeepL (https://www.deepl.com), marcadas na lista como “traduzida · DeepL”. O DeepL não responde pelo texto delas.',
  },
  {
    source: 'AniSkip',
    url: 'https://aniskip.com',
    notice:
      'Skip times from AniSkip (https://aniskip.com), available under the ODbL 1.0. https://opendatacommons.org/licenses/odbl/1-0/',
  },
  // The line IntroDB's terms (introdb.app/docs/terms) suggest; the API asks
  // for none, its open data export for this one.
  {
    source: 'IntroDB',
    url: 'https://introdb.app',
    notice:
      'Contains data from IntroDB (introdb.app), available under the ODbL.',
  },
  {
    source: 'SkipTheFiller',
    url: 'https://skipthefiller.com',
    notice:
      'Classificações de episódios adaptadas de Anime Filler List Data, de SkipTheFiller, sob licença CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).',
  },
  // The anime id map (#4184): MIT, and the ODbL, whose §4.3 asks for the
  // database's name and its licence wherever what came from it is shown.
  {
    source: 'AniBridge',
    url: 'https://github.com/anibridge/anibridge-mappings',
    notice:
      'Contém dados do anibridge-mappings, sob licença MIT ' +
      '(https://github.com/anibridge/anibridge-mappings/blob/main/LICENSE)',
  },
  {
    source: 'Fribb/anime-lists',
    url: 'https://github.com/Fribb/anime-lists',
    notice:
      'Contém dados do Fribb/anime-lists, sob a Open Database License (ODbL) ' +
      '(https://opendatacommons.org/licenses/odbl/1-0/)',
  },
  // The Open Platform's terms (#3850) ask for the copyright notice, the
  // byline, the link and the logo, which stand beside the headlines.
  {
    source: GUARDIAN_NAME,
    url: 'https://www.theguardian.com',
    notice:
      'Powered by The Guardian. © Guardian News & Media Limited or its affiliated companies. All rights reserved.',
  },
]

/** The attributions of the sources named, each once, in the fixed order. */
export const attributionsOf = (
  sources: Iterable<string | null>,
): ReadonlyArray<Attribution> => {
  const used = [...sources].filter((s): s is string => !!s).map(casefold)
  return TEXTS.filter(
    ({ source }) =>
      source === ALWAYS || used.some((name) => name.includes(casefold(source))),
  ).map(({ source, text }) => ({ source, text }))
}

// A Presente's individual utility of a film, from 0 to 1, or unknown (null) with no Evidence backed by a Fact
// (`recomendacao/utilidade.py`).
//
// Every Evidence counts, with diminishing returns (#997): sorted by magnitude, the i-th contribution weighs
// `[utility] decay` to the power i − 1, so the strongest counts whole and each one after counts less. The sum never
// passes the strongest × 1 / (1 − decay), so someone with a thousand Notas does not saturate at 1. A Já visto
// [seen] is outside the decay and always counts whole. One count per elo (#1535): the Evidências through the same
// elo (the entity and the predicate: "deu 10 a A, também com X", "disse que ama B, também com X" and "com X no
// elenco, como 2 filmes...") are one count, the strongest whole and each other at `[utility] same_link_weight` of
// its contribution. The decay runs over the counts, as before. The Já visto signal gives it a base of 0 (#996): it
// is a Fact that adds nothing, so the utility is the one the film would have if she had not seen it.

/** Larger magnitude first; equal ones keep their order (Python's stable
 * `sorted(key=abs, reverse=True)`). */
const byMagnitude = (a: number, b: number): number =>
  Math.abs(a) > Math.abs(b) ? -1 : Math.abs(a) < Math.abs(b) ? 1 : 0

/** Each Evidence's contribution, those through the same elo summed into
 * one count: the strongest whole, the others at `same_link_weight`. A
 * count stands where its strongest Evidence stood. */
const linkCounts = (
  evidence: ReadonlyArray<Evidence>,
  weights: Pick<Weights, 'strength' | 'utility'>,
): number[] => {
  const ranked = evidence
    .map((e) => ({ link: e.link, value: contribution(e, weights) }))
    .sort((a, b) => byMagnitude(a.value, b.value))
  const counts: number[] = []
  const atLink = new Map<string, number>()
  for (const { link, value } of ranked) {
    const at = link === null ? undefined : atLink.get(link)
    if (at === undefined) {
      if (link !== null) atLink.set(link, counts.length)
      counts.push(value)
    } else counts[at] = counts[at]! + value * weights.utility.same_link_weight
  }
  return counts
}

/** The utility of a Presente's Evidence on one film: the sigmoid
 * `1 / (1 + exp(-k × sum))`, or `null` when only guesses back it. */
export const individualUtility = (
  evidence: ReadonlyArray<Evidence>,
  weights: Pick<Weights, 'strength' | 'utility'>,
): number | null => {
  const withFact = evidence.filter((e) => e.kind !== 'guess')
  if (withFact.length === 0) return null
  const decayed = linkCounts(
    withFact.filter((e) => !e.seen),
    weights,
  )
    .sort(byMagnitude)
    .map((c, i) => (i === 0 ? c : c * weights.utility.decay ** i))
  const sum =
    pySum(decayed) +
    pySum(withFact.filter((e) => e.seen).map((e) => contribution(e, weights)))
  return 1 / (1 + Math.exp(-weights.utility.k * sum))
}
