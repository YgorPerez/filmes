// "Todos" of the Parecidos past the tab's first titles, on the phone and the TV (#3841): up to 100, the next ones read
// as she scrolls. The phone has Explorar's own filters over them, as the site has (`frontend/src/ui/similar-list.tsx`);
// the TV has the longer list alone.
import { type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { body } from './cinema'
import { discoveryStatus, type Discovery, type Filters } from './discovery'
import { ExploreChips, FiltersChip } from './explore-chips'
import type { FacetTitles } from './facet-titles'
import { PartNotOpened } from './not-opened'
import { SectionTitle } from './page-parts'
import type { Film } from './screens'
import { SIMILAR_LIST } from './similar-list'
import { Busy, Failed } from './social-parts'
import { useNearEnd } from './use-near-end'

/** How the list is read, by `useFacetTitles`. */
type Read = {
  titles: FacetTitles | undefined
  /** The last answer, of other filters too: its chips hold for them. */
  last: Discovery | undefined
  failed: boolean
  more?: () => void
  reading: boolean
  stopped: boolean
  retry: () => void
  reorder: () => void
}

/** The filters of the phone, and where they lead. */
export type SimilarFiltering = {
  filters: Filters
  /** The chip she has just picked: the row shows it. */
  picked?: string
  apply: (filters: Filters, picked?: string) => void
  /** Filtros, or a chip of the row straight into its page. */
  edit: (results: Discovery, facet?: string) => void
}

/** The list as the title's page has it. */
export type SimilarList = {
  read: Read
  /** Begins to read it; none once it began. */
  start?: () => void
  /** She opened the tab. */
  opened?: () => void
  /** None on the TV. */
  filtering?: SimilarFiltering
}

export function AllSimilar({
  opening,
  list: { read, start, filtering },
  draw,
}: {
  /** The titles the tab opened with. */
  opening: readonly Film[]
  list: SimilarList
  draw: (titles: readonly Film[]) => ReactNode
}) {
  const { titles, last, more, reading, stopped } = read
  const narrowed = Object.keys(filtering?.filters ?? {}).length > 0
  // With no filter the first ones stay as they are while the rest comes, and
  // are all there is when it does not.
  const shown = titles?.films ?? (narrowed ? undefined : opening)
  const end = useNearEnd(start ?? (reading || stopped ? undefined : more))
  return (
    <>
      {filtering && !(read.failed && !last) && (
        <Filtering {...filtering} last={last} first={titles?.first} />
      )}
      {titles?.offered && (
        <Choice onPress={read.reorder}>
          <Text className={label}>Ver nova ordem</Text>
        </Choice>
      )}
      {narrowed && titles && (
        <Notice titles={titles} more={more !== undefined} />
      )}
      {narrowed && read.failed && (
        <PartNotOpened again={read.retry}>
          Não deu para abrir os títulos agora.
        </PartNotOpened>
      )}
      {!shown && !read.failed && <Busy />}
      {shown && shown.length > 0 && draw(shown)}
      {shown?.length === 0 && !more && (
        <View className="gap-1">
          <SectionTitle>{SIMILAR_LIST.empty}</SectionTitle>
          <Text className={body}>{SIMILAR_LIST.emptyHint}</Text>
        </View>
      )}
      {narrowed && !shown?.length && (titles || read.failed) && (
        <Choice onPress={() => filtering?.apply({})}>
          <Text className={label}>{SIMILAR_LIST.clear}</Text>
        </Choice>
      )}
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

/** Filtros and its chips, whose choices come with the list: their room is
 * kept. */
function Filtering({
  filters,
  picked,
  apply,
  edit,
  last,
  first,
}: SimilarFiltering & {
  last: Discovery | undefined
  /** The answer to these filters: Filtros opens over it. */
  first: Discovery | undefined
}) {
  const open = (facet?: string) => first && edit(first, facet)
  return (
    <>
      <View className="flex-row">
        <FiltersChip filters={filters} onPress={() => open()} />
      </View>
      <View className="min-h-11">
        {last?.chrome && (
          <ExploreChips
            chrome={last.chrome}
            filters={filters}
            facet={open}
            picked={picked}
            apply={apply}
            // It has no Destaque to open.
            open={apply}
            television={false}
          />
        )}
      </View>
    </>
  )
}

/** How many titles the filters leave, and what a streaming service says. */
function Notice({ titles, more }: { titles: FacetTitles; more: boolean }) {
  const { first, films } = titles
  const { notice, title } = discoveryStatus({
    ...first,
    films: [...films],
    next: more ? 'more' : null,
  })
  return (
    <>
      {films.length > 0 && <Text className={label}>{title}</Text>}
      {!!notice && <Text className={label}>{notice}</Text>}
    </>
  )
}
