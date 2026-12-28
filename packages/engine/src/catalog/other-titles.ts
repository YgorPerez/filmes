import { Effect } from 'effect'
import { casefold } from '../compat/text.ts'
import { engineError } from '../runtime/EngineError.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { text, textOrNull } from '../sqlite/row.ts'
import { usualLanguage } from './aka-language.ts'
import { countryOf } from './country.ts'
import { titleCard } from './same-work.ts'
import { filmTitles, titleColumnsSql } from './title.ts'

// The names a film or a Série de TV has in other countries (#3815), from `titulos_de_paises` (#3816): one entry for
// each title, with every country that uses it. The titles at the top of its page are left out.

export interface OtherTitlesRequest {
  /** The Catálogo id (tt...). */
  readonly film: string
}

export interface OtherTitle {
  readonly title: string
  /** The countries' names in Portuguese, in alphabetical order; empty when
   * IMDb names none. */
  readonly countries: ReadonlyArray<string>
  /** The code of each of `countries`, in the same order, as `countryOf`
   * gives it (`DE`, `XWW`). */
  readonly codes: ReadonlyArray<string>
  /** The language as `lang` takes it, when IMDb says one that holds in
   * every country of the title; else null. */
  readonly language: string | null
}

export interface OtherTitles {
  readonly film: string
  /** By their first country's name; the ones with no country last. */
  readonly titles: ReadonlyArray<OtherTitle>
}

/** What two spellings of one title share: case, Latin accents and
 * punctuation aside. `searchKey` also drops the marks that are vowels in
 * Hindi or Thai, which would join two titles. */
const titleKey = (title: string) =>
  casefold(title.normalize('NFKD').replace(/[\u0300-\u036f]/g, ''))
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim() || title

const byName = (a: string, b: string) => a.localeCompare(b, 'pt-BR')

/** The language some spelling has, when it holds for the others: one with
 * none agrees when it is the usual one of all its countries. */
const languageOf = (rows: ReadonlyArray<AkaRow>) => {
  const said = rows.find((row) => row.language !== null)?.language ?? null
  const holds = rows.every(({ language, codes }) =>
    language === null
      ? codes.every((code) => usualLanguage(code) === said)
      : language === said,
  )
  return holds ? said : null
}

/** One title's rows, as most countries write it; of a tie, the one with
 * accents and small letters (the rows come from Z to A). */
const joined = (rows: ReadonlyArray<AkaRow>): OtherTitle => {
  const names = new Map(
    rows
      .flatMap((row) => row.codes.map(countryOf))
      .filter((country) => country !== undefined)
      .map(({ code, name }) => [code, name]),
  )
  const countries = [...names].toSorted(([, a], [, b]) => byName(a, b))
  return {
    title: rows.toSorted((a, b) => b.codes.length - a.codes.length)[0]!.title,
    countries: countries.map(([, name]) => name),
    codes: countries.map(([code]) => code),
    language: languageOf(rows),
  }
}

interface AkaRow {
  readonly title: string
  readonly codes: ReadonlyArray<string>
  readonly language: string | null
}

const listOf = (rows: ReadonlyArray<AkaRow>, top: ReadonlySet<string>) =>
  [...Map.groupBy(rows, (row) => titleKey(row.title))]
    .filter(([key]) => !top.has(key))
    .map(([, same]) => joined(same))
    .toSorted(
      (a, b) =>
        Number(a.countries.length === 0) - Number(b.countries.length === 0) ||
        byName(a.countries[0] ?? '', b.countries[0] ?? '') ||
        byName(a.title, b.title),
    )

/** The names of `film` in other countries. Fails `unknown_target` on an id
 * out of the Catálogo. */
export const otherTitles = ({ film }: OtherTitlesRequest) =>
  Effect.gen(function* () {
    const { names, rows } = yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        const row = yield* db.get(
          `SELECT ${titleColumnsSql('f')} FROM filmes f WHERE f.id = ?`,
          film,
        )
        if (row === undefined)
          return yield* engineError(
            'unknown_target',
            `${film} não está no Catálogo`,
          )
        const akas = yield* db.all(
          'SELECT titulo, paises, idioma FROM titulos_de_paises WHERE filme_id = ? ORDER BY titulo DESC',
          film,
        )
        return {
          names: {
            brTitle: textOrNull(row, 'titulo_br'),
            originalTitle: text(row, 'titulo_original'),
          },
          rows: akas.map((aka): AkaRow => ({
            title: text(aka, 'titulo'),
            codes: text(aka, 'paises').split(',').filter(Boolean),
            language: textOrNull(aka, 'idioma'),
          })),
        }
      }),
    )
    // As the page's header picks them: TMDB's only without a Brazilian one.
    const card =
      rows.length > 0 && names.brTitle === null ? yield* titleCard(film) : null
    const shown = filmTitles(names, card?.titlePt)
    const top = new Set(
      [shown.title, names.originalTitle].map((title) => titleKey(title)),
    )
    return { film, titles: listOf(rows, top) } satisfies OtherTitles
  })
