import type { TasteAnalysis, TasteItem } from '@filmes/engine'
import { FoldRow } from './kit/fold-row'
import { Panel } from './ds/panel'
import { Item, Meta } from './person-parts'
import { TASTE_ANALYSIS } from './person-taste-analysis.copy'

// The taste analysis on the Pessoa page (#404), next to her Notas and the
// prediction error: the genres, directors, actors and decades she rates
// above her own median, each a fold with the films and Notas behind it; the
// first five open, the rest behind "Ver todos" (#1364).

const GROUPS = ['genres', 'directors', 'actors', 'decades'] as const

export function TasteAnalysisSlip({
  analysis,
  own,
  name,
}: {
  analysis: TasteAnalysis
  /** Meu gosto speaks to her. */
  own: boolean
  name: string
}) {
  const copy = TASTE_ANALYSIS
  const entries = GROUPS.flatMap((group) =>
    analysis[group].map((item) => ({ group, item })),
  )
  const first = entries.slice(0, ITEMS_OPEN)
  const rest = entries.slice(ITEMS_OPEN)
  return (
    <Panel
      id="analise-do-gosto"
      title={copy.title(own, name)}
      lead={copy.lead(own, name, analysis.median, analysis.ratings)}
    >
      {entries.length === 0 && <p className="text-ink-2">{copy.empty}</p>}
      <Groups entries={first} at="" />
      {rest.length > 0 && (
        <FoldRow summary={copy.seeAll(entries.length)}>
          <Groups entries={rest} at="-mais" />
        </FoldRow>
      )}
    </Panel>
  )
}

/** Up to this many items show open, across the groups; the rest fold
 * behind "Ver todos" (#1364). */
const ITEMS_OPEN = 5

type Entry = { group: (typeof GROUPS)[number]; item: TasteItem }

/** The entries under their group's heading; `at` keeps the headings' ids
 * apart when a group goes on inside the fold. */
function Groups({ entries, at }: { entries: readonly Entry[]; at: string }) {
  const copy = TASTE_ANALYSIS
  return GROUPS.map((group) => {
    const items = entries.filter((entry) => entry.group === group)
    if (items.length === 0) return null
    const id = `analise-${group}${at}`
    return (
      <section key={group} aria-labelledby={id} className="flex flex-col">
        <h3 id={id} className="font-display text-label text-ink-2 uppercase">
          {copy.groups[group]}
        </h3>
        {items.map(({ item }, i) => (
          <TasteFold
            key={item.key}
            item={item}
            label={group === 'decades' ? copy.decade(item.label) : item.label}
            first={i === 0}
          />
        ))}
      </section>
    )
  })
}

/** One item: its mean and count on the fold, its films inside. */
function TasteFold({
  item,
  label,
  first,
}: {
  item: TasteItem
  label: string
  first: boolean
}) {
  const copy = TASTE_ANALYSIS
  const hidden = item.count - item.films.length
  return (
    <FoldRow summary={copy.item(label, item.mean, item.count)} rule={!first}>
      <ul className="flex flex-col">
        {item.films.map((film) => (
          <Item key={film.filmId}>
            <span>{copy.film(film.title ?? film.filmId, film.year)}</span>
            <Meta parts={[copy.rating(film.rating)]} />
          </Item>
        ))}
      </ul>
      {hidden > 0 && (
        <p className="text-meta text-ink-2">{copy.more(hidden)}</p>
      )}
    </FoldRow>
  )
}
