// The page of a person on the phone and the TV (#4518), `/nome/<id>`, as the site's (`frontend/src/ui/name-screen.tsx`):
// her photo, her roles and how much of her work she has seen; the birth and the biography; O que assistir? with her; what
// the profile said of her; then her titles, each once, with the kinds, the roles and the order over them.
import { useState, type ReactElement } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { body, muted } from './cinema'
import { Seat } from './explore-chips'
import { facetCount } from './facet-page'
import type { PageTitles } from './facet-titles'
import { Image } from './image'
import { kindRow, kindStateOf } from './kind-choices'
import {
  NAME_FILTERED,
  NAME_WORDS,
  orderChips,
  ORDERED_FROM,
  roleChips,
  type NameAnswer,
  type NameHeader,
} from './name-page'
import type { NameSearch } from './name-search'
import { NotOpened, TitlesNotOpened } from './not-opened'
import {
  BackLink,
  PageTitle,
  READING,
  ReadingRow,
  SectionTitle,
} from './page-parts'
import { PageSkeleton, ResultsSkeleton } from './page-skeleton'
import type { Film } from './screens'
import { ReadBody } from './read-body'
import { TitlesGrid } from './titles-grid'
import { TriSeat } from './tri-seat'
import { initialsOf } from './words'

export type NameViewProps = {
  television: boolean
  /** Hers before the page is read. */
  name?: string
  photo?: string
  filters: NameSearch
  read: {
    /** None while they are read. */
    titles: PageTitles<NameAnswer> | undefined
    /** The last answer, whose header holds under any filter. */
    last: NameAnswer | undefined
    failed: boolean
    more?: () => void
    reading: boolean
    stopped: boolean
    retry: () => void
    reorder: () => void
  }
  posters: { columns: number; cardWidth: number }
  /** The title the TV is back from. */
  picked?: string
  card: (film: Film, lands: boolean) => ReactElement
  back: () => void
  /** O que assistir? with her. */
  ask: (id: string, name: string) => void
  /** The whole biography; stays the same while the page does. */
  biography: () => Promise<readonly string[]>
  apply: (filters: NameSearch) => void
}

export function NameView(props: NameViewProps) {
  const { television, filters, read, posters, back, ask, apply } = props
  // The TV's focus lands once, as the page opens: never again under a filter.
  const [opened] = useState(filters)
  const page = read.last?.page
  // The remote has a Back of its own.
  const wayBack = !television && <BackLink onPress={back} />
  if (read.failed && page === undefined) return <NotOpened again={read.retry} />
  if (page === null)
    return (
      <>
        {wayBack}
        <PageTitle alert>{NAME_WORDS.unknown}</PageTitle>
        <ReadingRow television={television} preferred>
          <Text className={body}>{NAME_WORDS.unknownLead}</Text>
        </ReadingRow>
      </>
    )
  const name = page?.name ?? props.name
  // From a link, the page itself says her name.
  if (name === undefined)
    return (
      <PageSkeleton shape="grid" poster={posters.cardWidth} tv={television} />
    )
  const lands = television && filters === opened
  const skeleton = (
    <ResultsSkeleton poster={posters.cardWidth} count={2 * posters.columns} />
  )
  return (
    <>
      {wayBack}
      <Head name={name} photo={page?.photo ?? props.photo} page={page} />
      {page?.biography && (
        <Biography
          {...page.biography}
          television={television}
          read={props.biography}
        />
      )}
      {page?.withPeople && (
        <View className="flex-row">
          <Choice
            primary
            preferred={lands && props.picked === undefined}
            onPress={() => ask(page.id, page.name)}
          >
            <Text className="text-title-s text-on-brand">
              {NAME_WORDS.newSession(page.name)}
            </Text>
          </Choice>
        </View>
      )}
      {!!page?.yours.length && (
        <Yours lines={page.yours} television={television} />
      )}
      {page ? (
        <>
          <Filters
            page={page}
            total={read.titles?.first.total}
            filters={filters}
            apply={apply}
          />
          {read.titles ? (
            <Titles
              {...props}
              titles={read.titles}
              lands={lands && !page.withPeople}
            />
          ) : read.failed ? (
            <TitlesNotOpened again={read.retry} />
          ) : (
            skeleton
          )}
          {page.attributions.map((words) => (
            <Text key={words} className={muted}>
              {words}
            </Text>
          ))}
        </>
      ) : (
        skeleton
      )}
    </>
  )
}

function Head({
  name,
  photo,
  page,
}: {
  name: string
  photo?: string | null
  page?: NameHeader
}) {
  const roles = page?.roles.map((role) => role.label) ?? []
  return (
    <View className="flex-row items-center gap-4">
      {photo ? (
        <Image
          source={{ uri: photo }}
          accessibilityLabel={`Foto de ${name}`}
          className="size-24 rounded-full"
        />
      ) : (
        <View className="size-24 items-center justify-center rounded-full border border-line bg-sunken">
          <Text accessible={false} className="text-title-m text-fg-2">
            {initialsOf(name)}
          </Text>
        </View>
      )}
      <View className="flex-1 gap-1">
        <PageTitle>{name}</PageTitle>
        {roles.length > 0 && <Text className={muted}>{roles.join(' · ')}</Text>}
        {page && <Text className={body}>{facetCount(page)}</Text>}
        {page?.born && <Text className={muted}>{page.born}</Text>}
      </View>
    </View>
  )
}

/** Longer than this, the first lines take more than five of the phone's. */
const FIVE_LINES = 200

/** Her biography, folded to five lines; "Ler mais" opens the whole (#3837). */
function Biography({
  text,
  more,
  language,
  television,
  read,
}: NonNullable<NameHeader['biography']> & {
  television: boolean
  read: () => Promise<readonly string[]>
}) {
  const [open, setOpen] = useState(false)
  // Each paragraph is a stop of the remote, which scrolls a long one so.
  const paragraphs = (lines: readonly string[]) => (
    <View className={'gap-3 ' + READING}>
      {lines.map((line) => (
        <ReadingRow key={line} television={television} className="mx-[-3px]">
          <Text accessibilityLanguage={language} className={body}>
            {line}
          </Text>
        </ReadingRow>
      ))}
    </View>
  )
  return (
    <View className="items-start gap-1">
      {!open ? (
        <Text
          accessibilityLanguage={language}
          numberOfLines={5}
          className={body + ' ' + READING}
        >
          {text}
        </Text>
      ) : more ? (
        <ReadBody failed={NAME_WORDS.biographyFailed} read={read}>
          {paragraphs}
        </ReadBody>
      ) : (
        paragraphs([text])
      )}
      {(more || text.length > FIVE_LINES) && (
        <Choice quiet expanded={open} onPress={() => setOpen(!open)}>
          <Text className={label}>
            {open ? NAME_WORDS.less : NAME_WORDS.more}
          </Text>
        </Choice>
      )}
    </View>
  )
}

/** What the profile said of her and what her Elo weighs. */
function Yours({
  lines,
  television,
}: {
  lines: readonly string[]
  television: boolean
}) {
  return (
    <View className="gap-1">
      <SectionTitle>{NAME_WORDS.you}</SectionTitle>
      {lines.map((line) => (
        <ReadingRow key={line} television={television} className="mx-[-3px]">
          <Text className={body}>{line}</Text>
        </ReadingRow>
      ))}
    </View>
  )
}

/** How many titles, their order, and the kinds and the roles. A press only
 * changes `filters`, so the chips stay under the remote while the titles are
 * read. */
function Filters({
  page,
  total,
  filters,
  apply,
}: {
  page: NameHeader
  /** None while they are read. */
  total: number | undefined
  filters: NameSearch
  apply: (filters: NameSearch) => void
}) {
  const { tipo: _in, 'sem-tipo': _out, ...others } = filters
  const kinds = kindRow(kindStateOf(filters), page.kinds)
  const roles = roleChips(page.roles, filters)
  const seat = (chip: {
    key: string
    label: string
    on: boolean
    next: NameSearch
  }) => (
    <Seat
      key={chip.key}
      selected={chip.on}
      label={chip.label + (chip.on ? ', ligado' : '')}
      onPress={() => apply(chip.next)}
    >
      {chip.on ? '✓ ' : ''}
      {chip.label}
    </Seat>
  )
  return (
    <View className="gap-3">
      <View className="min-h-11 flex-row flex-wrap items-center gap-2">
        <View accessibilityLiveRegion="polite" className="mr-2">
          <SectionTitle>
            {total === undefined ? NAME_WORDS.titles : NAME_WORDS.count(total)}
          </SectionTitle>
        </View>
        {page.total >= ORDERED_FROM && orderChips(filters).map(seat)}
      </View>
      {kinds.length + roles.length > 0 && (
        <View className="flex-row flex-wrap gap-2">
          {kinds.map((kind) => (
            <TriSeat
              key={kind.key}
              label={kind.label}
              state={kind.state}
              onPress={() => apply({ ...others, ...kind.next })}
            />
          ))}
          {roles.map(seat)}
        </View>
      )}
    </View>
  )
}

function Titles({
  titles: { films, offered },
  read,
  posters,
  picked,
  card,
  lands,
  television,
}: NameViewProps & {
  titles: PageTitles<NameAnswer>
  /** With nothing over them for the TV's focus, it lands on the first. */
  lands: boolean
}) {
  // One she opened may be gone since.
  const back = films.some(({ id }) => id === picked)
  return (
    <>
      {offered && (
        <View className="flex-row">
          <Choice onPress={read.reorder}>
            <Text className={label}>Ver nova ordem</Text>
          </Choice>
        </View>
      )}
      {films.length === 0 && (
        <View className="gap-1">
          <SectionTitle>{NAME_FILTERED.nothingLeft}</SectionTitle>
          <Text className={body}>{NAME_FILTERED.hint}</Text>
        </View>
      )}
      <TitlesGrid
        films={films}
        posters={posters}
        landing={picked}
        read={read}
        card={(film, index) =>
          card(
            film,
            television && (back ? film.id === picked : lands && index === 0),
          )
        }
      />
    </>
  )
}
