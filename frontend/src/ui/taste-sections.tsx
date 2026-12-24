import type { ReactNode } from 'react'
import type { Compatibility, TasteAnalysis, TasteItem } from '@filmes/engine'
import { meanStarsLabel } from '@filmes/finder/stars'
import { TASTE_GROUPS, TASTE_WORDS } from '@filmes/finder/taste-words'
import { comparePath } from '#/content/paths'
import { COMPATIBILITY } from './account-labels'
import { FoldRow } from './ds/fold-row'
import { LinkRow } from './ds/link-list'
import { Panel } from './ds/panel'
import { Stars } from './ds/stars'
import { Meta } from './meta-line'

// What a Pessoa's page and Meu gosto show of her taste (#403, #404, #2985): what she likes, a row for each kind, and
// whom she agrees with, a row for each Pessoa. On Meu gosto a part sits on the page itself; on another Pessoa's page,
// whose columns need their edges, in a panel.

/** A part of her page: on her own, its title over it, with no box. */
export function TastePart({
  own,
  id,
  title,
  aside,
  lead,
  children,
}: {
  own: boolean
  id: string
  title: string
  aside?: ReactNode
  /** What it holds, on another Pessoa's page: hers says it in its title. */
  lead?: string
  children: ReactNode
}) {
  if (!own)
    return (
      <Panel id={id} title={title} aside={aside} lead={lead}>
        {children}
      </Panel>
    )
  return (
    <section
      aria-labelledby={id}
      className="flex min-w-0 scroll-mt-4 flex-col gap-group"
    >
      <header className="flex items-baseline justify-between gap-2">
        <h2 id={id} className="text-title-m text-balance">
          {title}
        </h2>
        {aside !== undefined && (
          <span className="shrink-0 text-caption text-fg-2 tabular-nums">
            {aside}
          </span>
        )}
      </header>
      {children}
    </section>
  )
}

/** A row for each kind of thing she rates above her own median (#404): its best names, and, open, every one with her
 * mean and the films behind it. */
export function TasteGroups({ analysis }: { analysis: TasteAnalysis }) {
  const { groups, decade, empty } = TASTE_WORDS.likes
  const shown = TASTE_GROUPS.filter((group) => analysis[group].length > 0)
  if (shown.length === 0) return <p className="text-fg-2">{empty}</p>
  return (
    <div className="flex flex-col">
      {shown.map((group) => {
        const label = (item: TasteItem) =>
          group === 'decades' ? decade(item.label) : item.label
        return (
          <FoldRow
            key={group}
            summary={
              <span className="flex min-w-0 flex-col gap-0.5 py-2">
                <span className="text-title-s">{groups[group]}</span>
                <span className="truncate text-body-m font-normal text-fg-2">
                  {analysis[group].map(label).join(', ')}
                </span>
              </span>
            }
          >
            <p className="text-caption text-fg-2">
              Média acima da mediana das Notas (
              {meanStarsLabel(analysis.median * 2)}).
            </p>
            <ul className="flex flex-col gap-3">
              {analysis[group].map((item) => (
                <LikedItem key={item.key} label={label(item)} item={item} />
              ))}
            </ul>
          </FoldRow>
        )
      })}
    </div>
  )
}

/** A Nota as a Pessoa's page has it, 0,5 to 5, in stars. */
export const Rated = ({ rating, mean }: { rating: number; mean?: boolean }) => (
  <Stars rating={rating * 2} mean={mean} />
)

/** One she likes: her mean, how many films, and which. */
function LikedItem({ label, item }: { label: string; item: TasteItem }) {
  const hidden = item.count - item.films.length
  return (
    <li className="flex flex-col gap-1">
      <span className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-title-s">{label}</span>
        <Meta
          parts={[
            <Rated key="media" rating={item.mean} mean />,
            filmCount(item.count),
          ]}
        />
      </span>
      <ul className="flex flex-col text-body-m text-fg-2">
        {item.films.map((film) => (
          <li key={film.filmId} className="flex justify-between gap-3">
            <span className="min-w-0">
              {COMPATIBILITY.film(film.title ?? film.filmId, film.year)}
            </span>
            <Rated rating={film.rating} />
          </li>
        ))}
        {hidden > 0 && <li>e mais {filmCount(hidden)}</li>}
      </ul>
    </li>
  )
}

const filmCount = (n: number) =>
  n === 1 ? '1 título' : `${n.toLocaleString('pt-BR')} títulos`

/** Up to this many Pessoas show open; the rest fold (#1364). */
const OTHERS_OPEN = 5

/** Whom she agrees with (#403), the most first: a row for each opens the two side by side (#622), where the films they
 * agree and disagree on are. */
export function CompatibilityPart({
  name,
  viewer,
  compatibility,
}: {
  /** Hers, the Pessoa of the page. */
  name: string
  /** The logged-in Dono's slug: her own page is Meu gosto. */
  viewer: string
  compatibility: Compatibility
}) {
  const { person, others, minShared } = compatibility
  const own = person === viewer
  const row = (other: Compatibility['others'][number]) => (
    <li key={other.person} className="not-first:border-t not-first:border-line">
      <LinkRow
        item={{
          href: comparePath(person, other.person),
          // The Dono who looks is "Você" on another's page too (#1299).
          label: other.person === viewer ? COMPATIBILITY.you : other.name,
          hint: TASTE_WORDS.compatibility.shared(other.shared),
          aside: TASTE_WORDS.compatibility.agreement(other.agreement),
        }}
      />
    </li>
  )
  const box = own
    ? 'overflow-hidden rounded-md border border-line bg-raised'
    : '-mx-4'
  return (
    <TastePart
      own={own}
      id="compatibilidade"
      title={TASTE_WORDS.compatibility.title}
    >
      {others.length === 0 ? (
        <p className="text-fg-2">
          {COMPATIBILITY.none(own ? null : name, minShared)}
        </p>
      ) : (
        <ul className={box}>{others.slice(0, OTHERS_OPEN).map(row)}</ul>
      )}
      {others.length > OTHERS_OPEN && (
        <FoldRow summary={COMPATIBILITY.seeAll(others.length)}>
          <ul className={box}>{others.slice(OTHERS_OPEN).map(row)}</ul>
        </FoldRow>
      )}
    </TastePart>
  )
}
