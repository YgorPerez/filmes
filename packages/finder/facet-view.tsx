// The page of a studio, a country or an original language on the phone (#3818) and the TV (#4519), laid out as the
// site's (`frontend/src/ui/facet-screen.tsx`): the name, how many titles it has and how much of them she has seen, which
// are of the whole page whatever is filtered; Compartilhar, on the phone, and the way to Explorar with this filter on;
// then Explorar's own filters over the grid, which narrow only these titles.
import type { ReactElement, ReactNode } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { body } from './cinema'
import { discoveryStatus, type Filters } from './discovery'
import { DisplayChip, ExploreChips, FiltersChip } from './explore-chips'
import { FACET_WORDS, facetCount, type Facet } from './facet-page'
import type { FacetAnswer, FacetTitles } from './facet-titles'
import { SORT_FACET } from './filter-facets'
import { NotOpened, TitlesNotOpened } from './not-opened'
import { BackLink, PageTitle, ReadingRow, SectionTitle } from './page-parts'
import { PageSkeleton, ResultsSkeleton } from './page-skeleton'
import type { Film } from './screens'
import { TitlesGrid } from './titles-grid'
import { clearGallery, preferredHighlight } from './title-search'

type Titles = {
  /** None while they are read. */
  titles: FacetTitles | undefined
  /** The last answer, whose header holds under any filter. */
  last: FacetAnswer | undefined
  /** The titles did not come; with no `last`, the page did not open. */
  failed: boolean
  /** Reads the next titles; none at the end. */
  more?: () => void
  reading: boolean
  /** The next ones did not come. */
  stopped: boolean
  retry: () => void
  /** Takes the newer order. */
  reorder: () => void
}

/** What she left the page by, when it was the way to Explorar. */
export const BY_EXPLORE = 'explore'

export type FacetViewProps = {
  television: boolean
  facet: Facet
  /** Its name before the page is read. */
  name?: string
  filters: Filters
  read: Titles
  posters: { columns: number; cardWidth: number }
  /** The chip she has just picked: the row shows it. */
  picked?: string
  /** What she is back from, for the TV's focus: `BY_EXPLORE`, Filtros
   * (`filters`) or the facet of a chip. */
  returned?: string
  /** The title the TV is back from. */
  opened?: string
  /** `lands`: the TV's focus goes to it. */
  card: (film: Film, lands: boolean) => ReactElement
  back: () => void
  share: () => void
  explore: () => void
  /** Filtros, or a chip of the row straight into its page. */
  edit: (facet?: string) => void
  apply: (filters: Filters, picked?: string) => void
}

export function FacetView(props: FacetViewProps) {
  const { television, facet, name, filters, read, posters, back } = props
  const page = read.last?.page
  // The remote has a Back of its own.
  const wayBack = !television && <BackLink onPress={back} />
  if (read.failed && page === undefined) return <NotOpened again={read.retry} />
  if (page === null)
    return (
      <>
        {wayBack}
        <PageTitle alert>{FACET_WORDS.unknown[facet.kind]}</PageTitle>
        <ReadingRow television={television} preferred>
          <Text className={body}>{FACET_WORDS.unknownLead}</Text>
        </ReadingRow>
      </>
    )
  const title = page?.name ?? name
  const { ordem, ...narrowing } = filters
  // From a link, the page itself says its name.
  if (title === undefined)
    return (
      <PageSkeleton shape="grid" poster={posters.cardWidth} tv={television} />
    )
  const empty = page?.total === 0
  const returned = television ? props.returned : undefined
  // A press keeps the TV's focus on its chip, so there the row holds while the
  // titles it asks for are read.
  const chrome =
    read.titles?.first.chrome ??
    (television && !read.failed ? read.last?.chrome : undefined)
  const highlight = preferredHighlight(
    chrome,
    (returned ?? props.opened) ? undefined : props.picked,
    television,
  )
  const explore = (
    <Choice
      preferred={television && (empty || returned === BY_EXPLORE)}
      onPress={props.explore}
    >
      <Text className={label}>{FACET_WORDS.explore}</Text>
    </Choice>
  )
  return (
    <>
      {wayBack}
      <View className="gap-1">
        <PageTitle>{title}</PageTitle>
        {page && <Text className={body}>{facetCount(page)}</Text>}
      </View>
      {!television && (
        <View className="flex-row flex-wrap gap-2">
          <Choice onPress={props.share}>
            <Text className={label}>Compartilhar</Text>
          </Choice>
          {explore}
        </View>
      )}
      {empty ? (
        <Empty title={FACET_WORDS.empty}>
          {FACET_WORDS.emptyHint[facet.kind]}
        </Empty>
      ) : (
        <>
          <View className="flex-row items-center gap-2">
            <FiltersChip
              filters={filters}
              preferred={returned === 'filters'}
              onPress={() => props.edit()}
            />
            <DisplayChip
              sort={read.last?.chrome?.sort}
              television={television}
              preferred={returned === SORT_FACET}
              onPress={() => props.edit(SORT_FACET)}
            />
            {television && explore}
          </View>
          {chrome && (
            <ExploreChips
              chrome={chrome}
              filters={filters}
              facet={props.edit}
              highlight={highlight}
              picked={props.picked}
              returned={returned}
              apply={props.apply}
              // It has no Destaque to open.
              open={props.apply}
              television={television}
            />
          )}
          {read.titles ? (
            <Grid
              {...props}
              titles={read.titles}
              lands={television && !returned && highlight === undefined}
            />
          ) : read.failed ? (
            <TitlesNotOpened
              preferred={television && !returned}
              again={read.retry}
              clear={
                Object.keys(narrowing).length > 0
                  ? () => props.apply(clearGallery({ ordem }))
                  : undefined
              }
            />
          ) : (
            <ResultsSkeleton
              poster={posters.cardWidth}
              count={2 * posters.columns}
            />
          )}
        </>
      )}
      {television && empty && <View className="flex-row">{explore}</View>}
    </>
  )
}

function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-1">
      <SectionTitle>{title}</SectionTitle>
      <Text className={body}>{children}</Text>
    </View>
  )
}

/** The posters, and what is said over them. */
function Grid({
  titles: { first, films, offered },
  filters,
  read,
  posters,
  opened,
  card,
  apply,
  lands,
  television,
}: FacetViewProps & {
  titles: FacetTitles
  /** Nothing over them keeps the TV's focus: it goes to the title she is back
   * from, or to the first. */
  lands: boolean
}) {
  const status = discoveryStatus({
    ...first,
    films,
    next: read.more ? 'more' : null,
  })
  const cleared = clearGallery({ ordem: filters.ordem })
  // The one she opened may be gone since.
  const landing = films.some(({ id }) => id === opened) ? opened : films[0]?.id
  return (
    <>
      {!!status.notice && <Text className={label}>{status.notice}</Text>}
      {offered && (
        <Choice onPress={read.reorder}>
          <Text className={label}>Ver nova ordem</Text>
        </Choice>
      )}
      {films.length === 0 && (
        <>
          <Empty title={status.title}>{FACET_WORDS.filteredHint}</Empty>
          <View className={television ? 'flex-row' : undefined}>
            <Choice preferred={lands} onPress={() => apply(cleared)}>
              <Text className={label}>Limpar filtros</Text>
            </Choice>
          </View>
        </>
      )}
      <TitlesGrid
        films={films}
        posters={posters}
        landing={landing}
        card={(film) => card(film, lands && film.id === landing)}
        read={read}
      />
    </>
  )
}
