import { comparePage } from '@filmes/finder/stats-compare'
import { entriesOfPerson, personOfKey } from '@filmes/finder/stats-parts'
import { COMPARE } from '@filmes/finder/stats-words'
import { personPath } from '#/content/paths'
import { readStatsEntries, readStatsTitles } from '#/content/stats'
import { compareValuesOf } from '#/content/stats-values'
import type { ComparePage } from '#/platform/stats'
import { Alert } from './ds/notice'
import { Screen } from './ds/page-head'
import { StatsParts } from './stats-parts'

// The taste comparison of two Pessoas (#622, map #586), at `/pessoas/<a>/comparar/<b>`, from a row of her
// Compatibilidade: how much they agree, their Notas side by side, the films both rated high and the ones they disagree
// on most, and each one's genres, decades and directors, each in her colour with her name. What it shows comes from
// `packages/finder/stats-compare.ts` (#3196, spec #3166, D26); a tap opens the films of each, which her own
// Estatísticas give.

export function CompareScreen({
  slug,
  own,
  page,
  viewer,
}: {
  /** The first Pessoa, the page the link came from. */
  slug: string
  /** Her page is Meu gosto: the Dono looking from her own. */
  own: boolean
  /** Null when the engine cannot run here. */
  page: ComparePage | null
  /** The slug of the Dono who looks: "Você" in the title (#1096). */
  viewer?: string
}) {
  const [a, b] = page?.people ?? []
  const name = a?.name ?? slug
  const side =
    viewer === undefined
      ? null
      : a?.person === viewer
        ? 'a'
        : b?.person === viewer
          ? 'b'
          : null
  return (
    <Screen
      title={
        a === undefined || b === undefined
          ? COMPARE.back(name)
          : COMPARE.title(a.name, b.name, side)
      }
      lead={
        a === undefined || b === undefined
          ? undefined
          : COMPARE.lead(a.name, b.name, side)
      }
      back={{ href: personPath(slug, own), label: COMPARE.back(name, own) }}
      wide
    >
      {page === null || a === undefined || b === undefined ? (
        <Alert>{COMPARE.unavailable}</Alert>
      ) : (
        <CompareBody page={page} viewer={viewer} />
      )}
    </Screen>
  )
}

/** The two side by side, once the engine gave both. */
function CompareBody({
  page: { covers, opening, ...stats },
  viewer,
}: {
  page: ComparePage
  viewer: string | undefined
}) {
  const page = comparePage(compareValuesOf(stats, covers, viewer))
  const asked = { year: null, kind: 'films' } as const
  return (
    <StatsParts
      page={page}
      source={{
        scope: { own: false, name: '', ...asked },
        key: ['compare', ...stats.people.map(({ person }) => person)],
        first: { titles: { ...opening, ...page.titles }, lists: {} },
        readTitles: async (key, offset) => {
          const hers = personOfKey(key)
          return (
            hers && readStatsTitles({ data: { ...hers, ...asked, offset } })
          )
        },
        readEntries: async (key, order, offset) => {
          const hers = personOfKey(key)
          const page =
            hers &&
            (await readStatsEntries({
              data: { ...hers, ...asked, order, offset },
            }))
          return page && entriesOfPerson(hers.person, page)
        },
      }}
    />
  )
}
