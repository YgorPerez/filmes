// The page of a studio, a country or an original language on the phone (#3818), laid out as the site's
// (`frontend/src/ui/facet-screen.tsx`): the name, how many titles it has and how much of them she has seen, which are
// of the whole page whatever is filtered; Compartilhar and the way to Explorar with this filter on; then Explorar's own
// filters over the grid, which narrow only these titles. The TV has none of these pages.
import type { ReactNode } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { body } from './cinema'
import { discoveryStatus, type Filters } from './discovery'
import { DisplayChip, ExploreChips, FiltersChip } from './explore-chips'
import { FACET_WORDS, facetCount, type Facet } from './facet-page'
import type { FacetAnswer, FacetTitles } from './facet-titles'
import { SORT_FACET } from './filter-facets'
import { NotOpened, TitlesNotOpened } from './not-opened'
import { BackLink, PageTitle, SectionTitle } from './page-parts'
import { PageSkeleton, ResultsSkeleton } from './page-skeleton'
import { HeldGrid } from './held-grid'
import type { Film } from './screens'
import { Busy, Failed } from './social-parts'
import { clearGallery } from './title-search'
import { useNearEnd } from './use-near-end'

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

export type FacetViewProps = {
  facet: Facet
  /** Its name before the page is read. */
  name?: string
  filters: Filters
  read: Titles
  posters: { columns: number; cardWidth: number }
  /** The chip she has just picked: the row shows it. */
  picked?: string
  card: (film: Film) => ReactNode
  back: () => void
  share: () => void
  explore: () => void
  /** Filtros, or a chip of the row straight into its page. */
  edit: (facet?: string) => void
  apply: (filters: Filters, picked?: string) => void
}

export function FacetView(props: FacetViewProps) {
  const { facet, name, filters, read, posters, back } = props
  const page = read.last?.page
  const wayBack = <BackLink onPress={back} />
  if (read.failed && page === undefined) return <NotOpened again={read.retry} />
  if (page === null)
    return (
      <>
        {wayBack}
        <PageTitle alert>{FACET_WORDS.unknown[facet.kind]}</PageTitle>
        <Text className={body}>{FACET_WORDS.unknownLead}</Text>
      </>
    )
  const title = page?.name ?? name
  const { ordem, ...narrowing } = filters
  // From a link, the page itself says its name.
  if (title === undefined)
    return <PageSkeleton shape="grid" poster={posters.cardWidth} />
  return (
    <>
      {wayBack}
      <View className="gap-1">
        <PageTitle>{title}</PageTitle>
        {page && <Text className={body}>{facetCount(page)}</Text>}
      </View>
      <View className="flex-row flex-wrap gap-2">
        <Choice onPress={props.share}>
          <Text className={label}>Compartilhar</Text>
        </Choice>
        <Choice onPress={props.explore}>
          <Text className={label}>{FACET_WORDS.explore}</Text>
        </Choice>
      </View>
      {page?.total === 0 ? (
        <Empty title={FACET_WORDS.empty}>
          {FACET_WORDS.emptyHint[facet.kind]}
        </Empty>
      ) : (
        <>
          <View className="flex-row items-center gap-2">
            <FiltersChip filters={filters} onPress={() => props.edit()} />
            <DisplayChip
              sort={read.last?.chrome?.sort}
              television={false}
              onPress={() => props.edit(SORT_FACET)}
            />
          </View>
          {read.titles ? (
            <Grid {...props} titles={read.titles} />
          ) : read.failed ? (
            <TitlesNotOpened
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

/** The chips and the posters under them. */
function Grid({
  titles: { first, films, offered },
  filters,
  read,
  posters,
  picked,
  card,
  edit,
  apply,
}: FacetViewProps & { titles: FacetTitles }) {
  const { more, reading, stopped } = read
  const end = useNearEnd(reading || stopped ? undefined : more)
  const status = discoveryStatus({
    ...first,
    films,
    next: more ? 'more' : null,
  })
  const cleared = clearGallery({ ordem: filters.ordem })
  return (
    <>
      {first.chrome && (
        <ExploreChips
          chrome={first.chrome}
          filters={filters}
          facet={edit}
          picked={picked}
          apply={apply}
          // It has no Destaque to open.
          open={apply}
          television={false}
        />
      )}
      {!!status.notice && <Text className={label}>{status.notice}</Text>}
      {offered && (
        <Choice onPress={read.reorder}>
          <Text className={label}>Ver nova ordem</Text>
        </Choice>
      )}
      {films.length === 0 && (
        <>
          <Empty title={status.title}>{FACET_WORDS.filteredHint}</Empty>
          <Choice onPress={() => apply(cleared)}>
            <Text className={label}>Limpar filtros</Text>
          </Choice>
        </>
      )}
      <HeldGrid columns={posters.columns} count={films.length}>
        <View className="flex-row flex-wrap gap-3">{films.map(card)}</View>
      </HeldGrid>
      <View {...end} />
      {reading && <Busy />}
      {stopped && (
        <>
          <Failed>Não deu para trazer mais.</Failed>
          <Choice onPress={more}>
            <Text className={label}>Mais resultados</Text>
          </Choice>
        </>
      )}
    </>
  )
}
