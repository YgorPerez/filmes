// Parecidos, the last tab of a title's page on the phone and the TV (#2978, map
// #2937 D25), as the site's: what the Parecido finds from it, in its order, and
// on top the Nova Sessão parecida that filters by it. "Todos" is the grid, up
// to 100 (`similar-all.tsx`, #3841); "Por tema" (#3842) has the first ones in
// a row per theme they share with it.
import { useEffect, useState } from 'react'
import { ScrollView, Text, TVFocusGuideView, View } from 'react-native'
import { TvColumnGrid } from './tv-columns'
import { Choice, label } from './access'
import { TitleCard as Poster } from './cinema'
import { pageKey, type PageEvent } from './page-cache'
import type { Film } from './screens'
import { AllSimilar, type SimilarList } from './similar-all'
import type { TitleCard } from './title-card.ts'
import {
  SIMILAR_VIEW_LABEL,
  SIMILAR_VIEWS,
  TITLE_PAGE,
  type SimilarThemeRow,
  type SimilarView,
} from './title-page.ts'
import { Tabs, TabsList, TabsTrigger } from './ui/tabs'
import { capitalized } from './words'

export type SimilarClient = {
  similarTitles(person: string, film: string): Promise<readonly TitleCard[]>
  similarThemes(
    person: string,
    film: string,
  ): Promise<readonly SimilarThemeRow[]>
}

/** The titles most like the one she opened, once its page is up (`ready`), and
 * then their rows by theme; none while they come, or when they cannot be
 * read. */
export function useSimilarTitles({
  client,
  person,
  film,
  ready,
  listen,
}: {
  client: SimilarClient
  person: string
  film: string
  ready: boolean
  listen: (handler: (event: PageEvent) => void) => () => void
}) {
  const [titles, setTitles] = useState<readonly TitleCard[]>([])
  const [themes, setThemes] = useState<readonly SimilarThemeRow[]>([])
  useEffect(() => {
    if (!ready) return
    let active = true
    const read = () =>
      void client.similarTitles(person, film).then(
        (found) => active && setTitles(found),
        () => undefined,
      )
    const key = pageKey('titulo', { person, film, part: 'similar' })
    const stop = listen((event) => {
      if (event.kind === 'fresh' && event.key === key) read()
    })
    read()
    return () => {
      active = false
      stop()
    }
  }, [client, person, film, ready, listen])
  const some = titles.length > 0
  useEffect(() => {
    if (!some) return
    let active = true
    const read = () =>
      void client.similarThemes(person, film).then(
        (found) => active && setThemes(found),
        // The request says why it failed; the tab keeps its one view.
        () => undefined,
      )
    const key = pageKey('titulo', { person, film, part: 'themes' })
    const stop = listen((event) => {
      if (event.kind === 'fresh' && event.key === key) read()
    })
    read()
    return () => {
      active = false
      stop()
    }
  }, [client, person, film, some, listen])
  return { titles, themes }
}

export function SimilarTitles({
  titles,
  themes,
  view,
  choose,
  kind,
  list,
  television,
  ask,
  explore,
  open,
}: {
  titles: readonly TitleCard[]
  themes: readonly SimilarThemeRow[]
  /** The page keeps it: this row of it may go while another tab is open. */
  view: SimilarView
  choose: (view: SimilarView) => void
  /** What the title they are like is. */
  kind: keyof typeof TITLE_PAGE.similar
  /** The rest of the titles, and the filters over them all. */
  list: SimilarList
  television: boolean
  /** Opens O que assistir? with the title as its Parecido. */
  ask: () => void
  /** Opens Explorar with the tags of a row. */
  explore: (tags: readonly string[]) => void
  open: (card: Film) => void
}) {
  const poster = (card: Film) => (
    <View
      key={card.id}
      className={television ? 'w-1/4 px-0.75' : 'w-1/3 px-0.75'}
    >
      <Choice card onPress={() => open(card)}>
        <Poster film={card} />
      </Choice>
    </View>
  )
  return (
    <View className="gap-3">
      <View className="flex-row">
        <Choice onPress={ask}>
          <Text className={label}>{TITLE_PAGE.similar[kind]}</Text>
        </Choice>
      </View>
      {themes.length > 0 && <Views view={view} choose={choose} />}
      {view === 'themes' && themes.length > 0 ? (
        <View className="gap-section pt-1">
          {themes.map((row) => (
            <ThemeRow
              key={row.tags.join()}
              row={row}
              television={television}
              explore={explore}
              open={open}
            />
          ))}
        </View>
      ) : (
        <AllSimilar
          opening={titles}
          list={list}
          draw={(cards) =>
            television ? (
              <TvColumnGrid items={cards} across={4} height={270}>
                {poster}
              </TvColumnGrid>
            ) : (
              <View className="mx-[-6px] flex-row flex-wrap gap-y-4">
                {cards.map(poster)}
              </View>
            )
          }
        />
      )}
    </View>
  )
}

/** Todos or Por tema. The remote comes back to the one that is open. */
function Views({
  view,
  choose,
}: {
  view: SimilarView
  choose: (view: SimilarView) => void
}) {
  return (
    <Tabs value={view} onValueChange={(next) => choose(next as SimilarView)}>
      <TVFocusGuideView autoFocus trapFocusRight>
        <TabsList accessibilityLabel={SIMILAR_VIEW_LABEL}>
          {(['all', 'themes'] as const).map((value) => (
            <TabsTrigger key={value} value={value}>
              <Text className={label}>
                {view === value ? '✓ ' : ''}
                {SIMILAR_VIEWS[value]}
              </Text>
            </TabsTrigger>
          ))}
        </TabsList>
      </TVFocusGuideView>
    </Tabs>
  )
}

/** A theme: its name, which opens Explorar with its tags, over its titles. The
 * guides are as wide as the page, so Down from any card reaches the next name,
 * and each row gives back the card she left it on. */
function ThemeRow({
  row: { tags, label: theme, titles },
  television,
  explore,
  open,
}: {
  row: SimilarThemeRow
  television: boolean
  explore: (tags: readonly string[]) => void
  open: (card: TitleCard) => void
}) {
  const name = capitalized(theme)
  return (
    <View className="gap-2">
      <TVFocusGuideView autoFocus trapFocusRight>
        <View className="flex-row">
          <Choice
            quiet
            accessibilityLabel={name}
            accessibilityHint="Abre no Explorar"
            onPress={() => explore(tags)}
          >
            <Text className="text-title-s text-fg">{name} ›</Text>
          </Choice>
        </View>
      </TVFocusGuideView>
      <TVFocusGuideView autoFocus trapFocusRight>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          // The first poster stands under the name, over its card's own room.
          className="mx-[-9px] my-[-3px]"
          contentContainerClassName="gap-3 p-[3px]"
        >
          {titles.map((card) => (
            <Choice key={card.id} card onPress={() => open(card)}>
              <View className={television ? 'w-37.5' : 'w-27.5'}>
                <Poster film={card} />
              </View>
            </Choice>
          ))}
        </ScrollView>
      </TVFocusGuideView>
    </View>
  )
}
