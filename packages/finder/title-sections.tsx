// The title page's parts on the phone and the TV (#2153, #2975): what the
// web's `/filme` shows, read from the same view model (title-page.ts), under
// the same tabs (title-scroll.tsx): Episódios, Sobre, Elenco and Parecidos. The play
// button, the downloads and the episodes stay in title-screen.tsx, the host's
// own, and it places what this reads: her marks (title-actions.tsx), under the
// header (title-header.tsx). On the TV each row is focusable in D-pad order:
// the actions, the tabs, then what the open one holds.

import { reportFailure } from './failure-report'
import { toast } from './toast'
import { Image } from './image'
import { WATCH, offerGroups } from './watch-offers'
import type { PersonalClient } from './personal'
import {
  type ComponentProps,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useState,
} from 'react'
import type { CardMarks } from './card-marks'
import { cn } from './cn'
import { Linking, ScrollView, Text, View } from 'react-native'
import { listRead } from './app-openings'
import type { Filters } from './discovery'
import type { Facet } from './facet-page.ts'
import { FichaNames } from './ficha-names'
import { PartNotOpened } from './not-opened'
import { pageKey, savedOn, type PageEvent } from './page-cache'
import { Choice, label, link } from './access'
import { TitleCard as Poster } from './cinema'
import { READING, ReadingRow, SectionTitle } from './page-parts'
import { Stars } from './star-scale'
import type { EpisodesPart } from './season-part'
import {
  RareMenu,
  RareRow,
  rareInMenu,
  TitleMarks,
  useTitleActions,
  type ActionClient,
  type RareActions,
} from './title-actions'
import { FullCrew, type CrewReader } from './title-crew'
import { TitleScroll } from './title-scroll'
import { OtherVideos, type OtherVideosClient } from './title-other-videos'
import { ForeignReleases, type ReleasesClient } from './title-releases'
import { OtherTitles, type OtherTitlesClient } from './title-other-titles'
import {
  SimilarTitles,
  useSimilarTitles,
  type SimilarClient,
} from './title-similar'
import { TitleNews, type NewsClient } from './title-news'
import {
  TitleWriteups,
  useTitleWriteups,
  type WriteupsReader,
} from './title-writeups'
import {
  OutsideReviews,
  useOutsideReviews,
  type OutsideClient,
} from './title-outside'
import { type Unfolded, useUnfolded } from './use-unfolded'
import type { Film } from './screens'
import type { ReasonSide } from './session-view'
import type { SimilarList } from './similar-all'
import type { TitleCard } from './title-card.ts'
import type { TitleRow } from './title-rows'
import {
  TITLE_PAGE,
  themeLinks,
  themeFilters,
  type AnimeTheme,
  type AnimeScores,
  reasonsOn,
  titleTabs,
  firstNames,
  moreNames,
  BREAKDOWN,
  breakdownLines,
  type CastEntry,
  type FichaRow,
  type SimilarView,
  type TitlePage,
  type TitleTab,
  type TitleYou,
} from './title-page.ts'
import { REASONS, splitReasons, type ReasonLine } from './title-reasons.ts'

const text = 'text-body-m text-fg'
const quiet = 'text-body-m text-fg-2'
const small = 'text-caption text-fg-2'

/** The app's reads and writes of the title page (`finderClient`). */
type TitleClient = ActionClient &
  OtherVideosClient &
  SimilarClient &
  CrewReader['client'] &
  ReleasesClient &
  OtherTitlesClient &
  NewsClient &
  OutsideClient & {
    title(
      person: string,
      film: string,
      attendees?: readonly string[],
    ): Promise<TitlePage>
  }

/** The page's sections under the header, for the profile `person`;
 * episodes remain available while the page loads or if it fails. */
export function TitleSections({
  group,
  attendees,
  title,
  rare,
  marks,
  watched,
  registration,
  revision = 0,
  account,
  synopsis,
  show = false,
  room,
  children,
  name,
  person,
  film,
  client,
  listen,
  television,
  open,
  openFacet,
  askSimilar,
  openWeb,
  explore,
  similarList,
  reader,
}: {
  group: boolean
  attendees?: string[]
  title: string
  /** What the host seldom offers: the downloads, her own file or link. */
  rare: RareActions
  /** What she says on a card's sheet too: Pausado and Larguei. */
  marks?: CardMarks
  /** Logs that she saw the film today, in this Casa. */
  watched?: () => Promise<unknown>
  /** A Casa of two or more: Registrar que vimos, in place of Já vi. */
  registration?: ReactNode
  /** Another one reads the page again: a Nota was saved on it. */
  revision?: number
  account: PersonalClient
  /** The synopsis on her card, which Sobre starts with (the page's when the
   * card has none, #3457). A film's on the TV is in the header, and Sobre has
   * it only when the header cuts it (#3576). */
  synopsis?: string | null
  /** A series: it opens on Episódios. */
  show?: boolean
  room: ComponentProps<typeof TitleScroll>['room']
  /** The host's page: its header with the page once it is read, her marks
   * (`actions`) and the ⋯ (`more`), drawn by `draw` over the tabs, with a
   * series' episodes. */
  children: (read: {
    audience: string[]
    setAudience: (people: string[]) => void
    page: TitlePage | undefined
    actions: ReactNode
    more: ReactNode
    draw: (head: ReactNode, episodes?: EpisodesPart) => ReactNode
    /** Opens a tab. */
    openTab: (tab: TitleTab) => void
    /** The header says whether it cuts the synopsis. */
    cutSynopsis: (cut: boolean) => void
  }) => ReactNode
  name: string
  person: string
  film: string
  listen: (handler: (event: PageEvent) => void) => () => void
  client: TitleClient
  television: boolean
  /** Opens the page of another title, from a card on this one. */
  open: (card: Film) => void
  /** Opens the page of a country, a language or a studio (#3818); the TV has
   * none of them. */
  openFacet?: (facet: Facet, name: string) => void
  /** Opens O que assistir? with the title as its Parecido. */
  askSimilar: () => void
  /** Opens a page of the site the app has none for: a person's. */
  openWeb: (path: string) => void
  /** Opens a voice actor’s titles, an anime tag or a theme of Parecidos. */
  explore: (filters: Filters, actor?: string) => void
  /** Its Parecidos past the first ones (#3841). */
  similarList: SimilarList
  /** Reads the Resenhas after the first few, and opens one's page. */
  reader: WriteupsReader
}) {
  const [similarView, chooseView] = useState<SimilarView>('all')
  const [cut, cutSynopsis] = useState(false)
  const [personal, setPersonal] = useState(false)
  useEffect(() => {
    if (!television)
      void account.reader().then(
        (reader) => setPersonal(reader === person),
        () => setPersonal(false),
      )
  }, [account, person, television])
  // The screen is keyed by the participants, including the chooser.
  const [audience, setAudience] = useState(() => attendees ?? [person])
  const viewers =
    audience.length === 1 && audience[0] === person ? undefined : audience
  // Only the read for this audience can supply songs. Actions return the chooser's page.
  const [songs, setSongs] = useState<{
    viewers?: string[]
    themes?: TitlePage['about']['animeThemes']
  }>()
  const [shown, setShown] = useState<{ page: TitlePage; notice?: string }>()
  const [attempt, retry] = useState(0)
  const [readRevision, setReadRevision] = useState(revision)
  if (readRevision !== revision) {
    setReadRevision(revision)
    retry((n) => n + 1)
  }
  const [failedAttempt, setFailedAttempt] = useState<number>()
  const [savedAt, setSavedAt] = useState<string>()
  const learn = useEffectEvent(({ you }: TitlePage) => {
    if (you?.showState !== undefined) marks?.learned(film, you.showState)
  })
  useEffect(() => {
    let active = true
    const stop = listen((event) => {
      if (
        !('key' in event) ||
        event.key !== pageKey('titulo', { person, film, attendees: viewers })
      )
        return
      if (event.kind === 'saved') setSavedAt(event.savedAt)
      if (event.kind === 'current') setSavedAt(undefined)
      if (event.kind === 'fresh') {
        setSavedAt(undefined)
        retry((n) => n + 1)
      }
    })
    const fail = () => {
      if (active) setFailedAttempt(attempt)
    }
    const load = client.title(person, film, viewers)
    void load.then((page) => {
      if (!active) return
      setSongs({ viewers, themes: page.about.animeThemes })
      setShown({ page })
      learn(page)
    }, fail)
    const leave = listRead(load)
    return () => {
      active = false
      leave()
      stop()
    }
  }, [client, person, film, viewers, attempt, listen])
  const [chosen, setChosen] = useState<TitleTab>()
  const choose = (tab: TitleTab) => {
    setChosen(tab)
    if (tab === 'similar') similarList.opened?.()
  }
  const unfolded = useUnfolded()
  const page = shown && {
    ...shown.page,
    about: {
      ...shown.page.about,
      animeThemes:
        songs && songs.viewers === viewers ? songs.themes : undefined,
    },
  }
  const writeups = useTitleWriteups(film, page?.writeups, reader)
  const outside = useOutsideReviews(client, person, film)
  const similar = useSimilarTitles({
    client,
    person,
    film,
    ready: page !== undefined,
    listen,
  })
  const act = useTitleActions({
    client,
    account,
    personal,
    page,
    person,
    film,
    title,
    marks,
    watched,
    show: setShown,
    again: () => retry((n) => n + 1),
  })
  const you = page?.you
  const hidden = { rare, you, actions: act }
  // Until the page is read, what she seldom does waits in the ⋯, where most
  // titles have it: buttons there would go from under the remote.
  const reading = !page && failedAttempt !== attempt
  const menu = rareInMenu(rare, you, reading, !!act.aside)
  const actions = (
    <View className="gap-3">
      {you && (
        <TitleMarks
          you={you}
          show={page.kind === 'show'}
          actions={act}
          name={name}
          group={group}
          registration={registration}
          notice={shown?.notice}
          television={television}
        />
      )}
      {!menu && <RareRow {...hidden} />}
    </View>
  )
  const more = menu && (
    <RareMenu {...hidden} title={title} television={television} />
  )
  const tabs = titleTabs({
    kind: show || page?.kind === 'show' ? 'show' : 'film',
    cast: page?.about.cast?.length ?? 0,
    similar: similar.titles.length,
  })
  const drawRow = (row: TitleRow, episodes?: EpisodesPart) => {
    switch (row.kind) {
      case 'head':
      case 'tabs':
        return null
      case 'about':
        return (
          <AboutPart
            synopsis={
              !television || show || cut
                ? (synopsis ?? page?.header?.synopsis)
                : undefined
            }
            page={page}
            television={television}
            open={open}
            openFacet={openFacet}
            explore={explore}
            unfolded={unfolded}
            openWeb={openWeb}
            reads={{ client, person, film }}
            writeups={
              writeups && (
                <TitleWriteups
                  read={writeups}
                  reader={reader}
                  television={television}
                  unfolded={unfolded}
                />
              )
            }
            outside={
              page?.outside && (
                <OutsideReviews read={outside} television={television} />
              )
            }
            news={
              page?.news &&
              !television && (
                <TitleNews
                  key={film}
                  client={client}
                  person={person}
                  film={film}
                  unfolded={unfolded}
                />
              )
            }
          />
        )
      case 'cast':
        return <Faces cast={page?.about.cast ?? []} television={television} />
      case 'similar':
        return (
          <SimilarTitles
            {...similar}
            list={similarList}
            view={similarView}
            choose={chooseView}
            kind={page?.anime ? 'anime' : show ? 'show' : 'film'}
            television={television}
            ask={askSimilar}
            explore={(tags) => explore(themeFilters(tags))}
            open={open}
          />
        )
      default:
        return episodes?.draw(row)
    }
  }
  const draw = (head: ReactNode, episodes?: EpisodesPart) => (
    <TitleScroll
      room={room}
      television={television}
      tabs={tabs}
      tab={chosen ?? tabs[0]!}
      choose={choose}
      head={
        <>
          {head}
          {you?.facts?.map((fact) => (
            <Text key={fact} className={quiet}>
              {fact}
            </Text>
          ))}
          {!page && failedAttempt === attempt && (
            <PartNotOpened again={() => retry((n) => n + 1)}>
              Só temos os dados da capa. Os detalhes não abriram.
            </PartNotOpened>
          )}
          {savedAt && (
            <Text className={quiet}>Salvo em {savedOn(savedAt)}</Text>
          )}
        </>
      }
      episodes={episodes?.rows ?? []}
      going={episodes?.going}
      long={episodes?.long}
      landing={episodes?.landing}
      draw={(row) => drawRow(row, episodes)}
      over={episodes?.over}
    />
  )
  return children({
    audience,
    setAudience,
    page,
    actions,
    more,
    draw,
    openTab: choose,
    cutSynopsis,
  })
}

/** Sobre, in the web's order: the synopsis, Por que, Onde assistir, the
 * friends, the Resenhas, the Notícias, the prizes, what it goes with, the Ficha,
 * and it elsewhere. */
function AboutPart({
  synopsis,
  page,
  television,
  open,
  openFacet,
  explore,
  unfolded,
  openWeb,
  reads,
  writeups,
  outside,
  news,
}: {
  synopsis?: string | null
  page?: TitlePage
  television: boolean
  open: (card: TitleCard) => void
  openFacet?: (facet: Facet, name: string) => void
  unfolded: Unfolded
  explore: (filters: Filters, actor?: string) => void
  openWeb: (path: string) => void
  /** What reads the closed lists: the crew, the dates and the names in other
   * countries, and the videos. */
  reads: {
    client: ReleasesClient &
      OtherTitlesClient &
      OtherVideosClient &
      CrewReader['client']
    person: string
    film: string
  }
  /** The Finder's Resenhas (#3832); none, no section. */
  writeups: ReactNode
  /** The ones from Trakt (#3833). */
  outside: ReactNode
  /** The Guardian's headlines (#3850), a film's on the phone. */
  news: ReactNode
}) {
  return (
    <View className="gap-section">
      {synopsis && (
        <ReadingRow
          television={television}
          className={cn('mx-[-3px]', READING)}
        >
          <Text
            // The remote has no tap for the rest.
            numberOfLines={
              unfolded.has('synopsis') || television ? undefined : 6
            }
            onPress={television ? undefined : () => unfolded.open('synopsis')}
            className="text-body-l text-fg"
          >
            {synopsis}
          </Text>
        </ReadingRow>
      )}
      {page?.about.animeScores && (
        <PublicScores scores={page.about.animeScores} />
      )}
      {page?.you && (
        <Why you={page.you} television={television} unfolded={unfolded} />
      )}
      {page &&
        (page.watch ? (
          <Watch page={page} television={television} />
        ) : (
          <Section title={WATCH.title}>
            <Text className={quiet}>{WATCH.unavailable}</Text>
          </Section>
        ))}
      {!!page?.friends?.friends.length && (
        <Friends page={page} television={television} />
      )}
      {writeups}
      {outside}
      {news}
      {page && (
        <>
          <Lines
            title={TITLE_PAGE.distinctions}
            lines={page.about.distinctions}
          />
          <Lines title={TITLE_PAGE.critics} lines={page.about.critics} />
          {page.about.watchOrder && (
            <Section title={TITLE_PAGE.watchOrder}>
              {page.about.watchOrder.map(({ card, label, next, simkl }) => (
                <View key={card.id} className="gap-1">
                  <Choice
                    quiet
                    onPress={() => open(card)}
                    accessibilityLabel={label}
                  >
                    <Text
                      className={
                        next ? 'text-body-m font-bold text-brand-ink' : text
                      }
                    >
                      {label}
                    </Text>
                  </Choice>
                  {simkl && (
                    <Choice
                      quiet
                      accessibilityLabel={'Simkl · ' + card.title}
                      onPress={() =>
                        void Linking.openURL(simkl).catch((error: unknown) => {
                          toast('Não foi possível abrir o link.')
                          reportFailure({ operation: 'action', error })
                        })
                      }
                    >
                      <Text className={link}>Simkl</Text>
                    </Choice>
                  )}
                </View>
              ))}
            </Section>
          )}
          <Related page={page} television={television} open={open} />
          <Social page={page} />
          <Ficha
            page={page}
            television={television}
            unfolded={unfolded}
            open={openFacet}
            explore={explore}
          >
            {!television && page.about.fullCrew && (
              <FullCrew {...reads} openWeb={openWeb} />
            )}
          </Ficha>
          {!television && page.about.foreignReleases && (
            <ForeignReleases
              {...reads}
              open={unfolded.has('releases')}
              turn={() => unfolded.turn('releases')}
            />
          )}
          {!television && page.about.otherTitles && (
            <OtherTitles
              {...reads}
              open={unfolded.has('titles')}
              turn={() => unfolded.turn('titles')}
            />
          )}
          {!television && page.about.otherVideos && (
            <OtherVideos
              {...reads}
              open={unfolded.has('videos')}
              turn={() => unfolded.turn('videos')}
            />
          )}
          {page.about.animeThemes && (
            <AnimeThemes
              themes={page.about.animeThemes}
              television={television}
            />
          )}
          {!television && <Links page={page} />}
          <OtherRelease about={page.about} open={open} />
        </>
      )}
    </View>
  )
}

/** Its series or collection, a row of posters each. */
function Related({
  page,
  television,
  open,
}: {
  page: TitlePage
  television: boolean
  open: (card: TitleCard) => void
}) {
  return page.about.related?.map((group) => (
    <Section key={group.heading} title={group.heading}>
      <ScrollView
        horizontal
        className="m-[-3px]"
        contentContainerClassName="gap-3 p-[3px]"
      >
        {group.films.map((card) => (
          <Choice key={card.id} card onPress={() => open(card)}>
            <View className={television ? 'w-37.5' : 'w-27.5'}>
              <Poster film={card} />
            </View>
          </Choice>
        ))}
      </ScrollView>
    </Section>
  ))
}

/** The trailer and the IMDb, as the web's foot of the page; a phone opens
 * them in its browser, and a TV has none. */
function AnimeThemes({
  themes,
  television,
}: {
  themes: readonly AnimeTheme[]
  television: boolean
}) {
  return (
    <Section title={TITLE_PAGE.animeThemes}>
      {themes.map((theme) => (
        <View key={theme.video ?? theme.label} className="gap-1">
          <ReadingRow television={television} className="gap-1">
            <Text className={small}>{theme.label}</Text>
            <Text className={text}>{theme.name}</Text>
            {!!theme.artist && <Text className={quiet}>{theme.artist}</Text>}
          </ReadingRow>
          {!television && (
            <View className="flex-row flex-wrap gap-3">
              {themeLinks(theme).map(({ label: words, url }) => (
                <Choice
                  key={url}
                  quiet
                  accessibilityLabel={words + ' · ' + theme.name}
                  onPress={() =>
                    void Linking.openURL(url).catch((error: unknown) => {
                      toast('Não foi possível abrir o link.')
                      reportFailure({ operation: 'action', error })
                    })
                  }
                >
                  <Text className={link}>{words}</Text>
                </Choice>
              ))}
            </View>
          )}
        </View>
      ))}
    </Section>
  )
}

function Links({ page }: { page: Pick<TitlePage, 'about'> }) {
  const { trailer, imdbUrl } = page.about
  const links = [
    ...(trailer ? [[TITLE_PAGE.trailer, trailer] as const] : []),
    [TITLE_PAGE.imdb, imdbUrl] as const,
  ]
  return (
    <View className="flex-row flex-wrap gap-3">
      {links.map(([words, url]) => (
        <Choice
          key={url}
          quiet
          onPress={() => void Linking.openURL(url).catch(() => undefined)}
        >
          <Text className={link}>{words}</Text>
        </Choice>
      ))}
    </View>
  )
}

/** The same work under its other IMDb id (#3377). */
function OtherRelease({
  about: { otherRelease },
  open,
}: {
  about: TitlePage['about']
  open: (card: TitleCard) => void
}) {
  return (
    otherRelease && (
      <View className="flex-row">
        <Choice quiet onPress={() => open(otherRelease.card)}>
          <Text className={link}>{otherRelease.words}</Text>
        </Choice>
      </View>
    )
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-2">
      <SectionTitle>{title}</SectionTitle>
      {children}
    </View>
  )
}

function Lines({ title, lines }: { title: string; lines?: readonly string[] }) {
  if (!lines?.length) return null
  return (
    <Section title={title}>
      {lines.map((line) => (
        <Text key={line} className={cn(quiet, READING)}>
          {line}
        </Text>
      ))}
    </Section>
  )
}

type SectionProps = {
  page: Pick<TitlePage, 'about' | 'watch'>
  television: boolean
}

/** Onde assistir: each kind of offer, its services by logo and name. */
function Watch({ page, television }: SectionProps) {
  const watch = page.watch!
  const groups = offerGroups(watch)
  return (
    <Section title={WATCH.title}>
      {groups.length === 0 && <Text className={quiet}>{WATCH.none}</Text>}
      {groups.map((group) => (
        <View key={group.label} className="gap-1.5">
          <Text className={small}>{group.label}</Text>
          <View className="flex-row flex-wrap gap-3">
            {group.offers.map((offer) => (
              <ReadingRow
                key={offer.id}
                accessibilityLabel={offer.name}
                television={television}
                className="items-center gap-1 w-19.5"
              >
                {offer.logo && (
                  <Image
                    source={{ uri: offer.logo }}
                    className="h-12 w-12 rounded-[10px]"
                  />
                )}
                <Text numberOfLines={2} className={small}>
                  {offer.name}
                </Text>
              </ReadingRow>
            ))}
          </View>
        </View>
      ))}
      <Text
        className={small}
      >{`${WATCH.attribution} · ${WATCH.checked(watch.checkedOn)}`}</Text>
    </Section>
  )
}

/** A reason: one stop of the remote and of the screen reader. */
function Reason({
  line,
  television,
}: {
  line: ReasonLine
  television: boolean
}) {
  return (
    <ReadingRow
      television={television}
      className={cn('mx-[-8px] gap-0.5 px-[5px]', READING)}
    >
      <Text className={text}>{line.text}</Text>
      {line.source && (
        <Text className={small}>{REASONS.source(line.source)}</Text>
      )}
    </ReadingRow>
  )
}

/** The three reasons that count most, and the rest under the button that
 * opens them, which keeps its place and the remote's focus. */
function ReasonLines({
  id,
  who,
  lines,
  television,
  unfolded,
}: {
  /** What the button folds, by name. */
  id: string
  /** Whose they are, where several Presentes have theirs. */
  who?: string
  lines: readonly ReasonLine[]
  television: boolean
  unfolded: Unfolded
}) {
  const { shown, rest } = splitReasons(lines)
  const open = unfolded.has(id)
  const more = REASONS.more(rest.length)
  return (
    <>
      {shown.map((line) => (
        <Reason key={line.text} line={line} television={television} />
      ))}
      {rest.length > 0 && (
        <Choice
          quiet
          expanded={open}
          accessibilityLabel={who ? `${who}: ${more}` : more}
          onPress={() => unfolded.turn(id)}
        >
          <Text className={label}>{more}</Text>
        </Choice>
      )}
      {open &&
        rest.map((line) => (
          <Reason key={line.text} line={line} television={television} />
        ))}
    </>
  )
}

/** Each Presente's reasons for a title of the Cartaz, under her name, then
 * the ones against it (#3826). */
export function GroupReasons({
  sides,
  television,
}: {
  sides: readonly ReasonSide[]
  television: boolean
}) {
  const unfolded = useUnfolded()
  return sides.map(({ title, people }) => (
    <Section key={title} title={title}>
      {people.map(({ name, lines }) => (
        <View key={name ?? title} className="gap-2">
          {name && <Text className={cn(text, 'font-strong')}>{name}</Text>}
          <ReasonLines
            id={`${title}:${name ?? ''}`}
            who={name}
            lines={lines}
            television={television}
            unfolded={unfolded}
          />
        </View>
      ))}
    </Section>
  ))
}

/** Her reasons for the title and against it, then how her Nota prevista came
 * about: the header says the Nota itself. */
function Why({
  you,
  television,
  unfolded,
}: {
  you: TitleYou
  television: boolean
  unfolded: Unfolded
}) {
  return (
    <>
      {reasonsOn(you).map(({ title, lines }) => (
        <Section key={title} title={title}>
          <ReasonLines
            id={title}
            lines={lines}
            television={television}
            unfolded={unfolded}
          />
        </Section>
      ))}
      {you.breakdown && (
        <Section title={TITLE_PAGE.predicted}>
          <Choice
            quiet
            expanded={unfolded.has('why')}
            onPress={() => unfolded.turn('why')}
          >
            <Text className={label}>{BREAKDOWN.title}</Text>
          </Choice>
          {unfolded.has('why') &&
            breakdownLines(you.breakdown).map((line) => (
              <Text key={line} className={cn(quiet, READING)}>
                {line}
              </Text>
            ))}
        </Section>
      )}
    </>
  )
}

/** Amigos que viram: who, when, her Nota, and their average. */
function Friends({
  page,
  television,
}: {
  page: TitlePage
  television: boolean
}) {
  const { friends, average } = page.friends!
  return (
    <Section title={TITLE_PAGE.friends}>
      {friends.map(({ person, entry }) => (
        <ReadingRow
          key={entry.id}
          television={television}
          className={cn('mx-[-3px] gap-0.5', READING)}
        >
          <Text className={text}>
            {TITLE_PAGE.friendSaw(person.name, entry.rewatched)}
          </Text>
          {entry.rating !== null && (
            <Stars rating={entry.rating} className="text-body-m" size={14} />
          )}
          {entry.writeup && (
            <Text numberOfLines={3} className={quiet}>
              {entry.spoiler ? TITLE_PAGE.spoiler : entry.writeup}
            </Text>
          )}
        </ReadingRow>
      ))}
      {average !== null && (
        <Text className={small}>{TITLE_PAGE.friendsAverage(average)}</Text>
      )}
    </Section>
  )
}

/** The cast, every face at once, a tab's; on the TV each takes the focus. */
function Faces({
  cast,
  television,
}: {
  cast: readonly CastEntry[]
  television: boolean
}) {
  return (
    <View className="flex-row flex-wrap gap-y-4">
      {cast.map((member) => (
        <ReadingRow
          key={member.id ?? member.name}
          television={television}
          accessibilityLabel={[member.name, member.character]
            .filter(Boolean)
            .join(', ')}
          className={cn(
            'items-center gap-1 px-1',
            television ? 'w-1/7' : 'w-1/3',
          )}
        >
          {member.photo ? (
            <Image
              source={{ uri: member.photo }}
              className="h-20 w-20 rounded-full"
            />
          ) : (
            <View className="h-20 w-20 items-center justify-center rounded-full border border-line bg-sunken">
              <Text className="text-title-s text-fg-2">
                {member.name.slice(0, 1)}
              </Text>
            </View>
          )}
          <Text numberOfLines={2} className="text-center text-body-m text-fg">
            {member.name}
          </Text>
          {member.character && (
            <Text numberOfLines={2} className={small + ' text-center'}>
              {member.character}
            </Text>
          )}
        </ReadingRow>
      ))}
    </View>
  )
}

/** The Listas it is in and whose Favoritos. */
function Social({ page }: { page: TitlePage }) {
  const social = page.social
  if (!social) return null
  const { lists, favorites } = social
  return (
    <>
      {lists.total > 0 && (
        <Section title={TITLE_PAGE.lists(lists.total)}>
          {lists.lists.map((list) => (
            <Text key={list.id} className={text}>
              {list.title}{' '}
              <Text className={small}>
                {TITLE_PAGE.listOf(list.owner.name, list.films)}
              </Text>
            </Text>
          ))}
        </Section>
      )}
      {favorites.total > 0 && (
        <Section title={TITLE_PAGE.favorites(favorites.total)}>
          <Text className={cn(quiet, READING)}>
            {favorites.everyone.map((person) => person.name).join(', ')}
          </Text>
        </Section>
      )}
    </>
  )
}

/** Its rating and the IMDb's votes, where no header shows them. */
function About({ page }: { page: Pick<TitlePage, 'about'> }) {
  const { ageRating, votes } = page.about
  const facts = [ageRating && TITLE_PAGE.rating(ageRating), votes].filter(
    Boolean,
  )
  if (!facts.length) return null
  return <Text className={quiet}>{facts.join(' · ')}</Text>
}

/** The Ficha técnica: a role of many people shows three, and the rest on a
 * tap. */
function Ficha({
  page,
  television,
  unfolded,
  open,
  explore,
  children,
}: SectionProps & {
  unfolded: Unfolded
  open?: (facet: Facet, name: string) => void
  explore?: (filters: Filters, actor?: string) => void
  /** Under its rows: the way to the whole crew. */
  children?: ReactNode
}) {
  const { ficha: rows, sourceWorks, voices, animeTags } = page.about
  if (!rows && !sourceWorks && !voices && !animeTags) return null
  const spoilers = unfolded.has('animeTags')
  const tags = (spoiler: boolean) =>
    animeTags
      ?.filter((t) => t.spoiler === spoiler)
      .map(({ tag, label }) => (
        <Choice key={tag} quiet onPress={() => explore?.({ 'tag-anime': tag })}>
          <Text className={link}>{label}</Text>
        </Choice>
      ))
  return (
    <Section title={TITLE_PAGE.ficha}>
      {sourceWorks?.map((work) => (
        <ReadingRow key={work} television={television}>
          <Text className={text}>{work}</Text>
        </ReadingRow>
      ))}
      <View>
        {rows?.map((row) => (
          <FichaLine
            key={row.label}
            row={row}
            television={television}
            all={unfolded.has('ficha ' + row.label)}
            show={() => unfolded.open('ficha ' + row.label)}
            open={open}
          />
        ))}
      </View>
      {voices && explore && (
        <View className="flex-row gap-4 border-b border-line">
          <Text className="w-28 pt-3.5 text-caption text-fg-2">
            {TITLE_PAGE.voices}
          </Text>
          <View className="min-w-0 flex-1 items-start">
            {voices.map(({ id, name, character }) => {
              const suffix = character ? ' · ' + character : ''
              return (
                <Choice
                  key={id}
                  quiet
                  accessibilityLabel={name + suffix}
                  onPress={() => explore({ com: id, ordem: 'ano' }, name)}
                >
                  <Text className={link}>
                    {name}
                    <Text className={quiet}>{suffix}</Text>
                  </Text>
                </Choice>
              )
            })}
          </View>
        </View>
      )}
      {children}
      {animeTags && explore && (
        <View className="items-start pt-3">
          <Text className={small}>{TITLE_PAGE.animeTags}</Text>
          <View className="flex-row flex-wrap gap-x-3">{tags(false)}</View>
          {animeTags.some((tag) => tag.spoiler) && (
            <Choice
              quiet
              expanded={spoilers}
              onPress={() => unfolded.turn('animeTags')}
            >
              <Text className={link}>{TITLE_PAGE.spoilerTags}</Text>
            </Choice>
          )}
          {spoilers && (
            <View className="flex-row flex-wrap gap-x-3">{tags(true)}</View>
          )}
        </View>
      )}
    </Section>
  )
}

function FichaLine({
  row: { label: role, value, names = [], links },
  television,
  all,
  show,
  open,
}: {
  row: FichaRow
  television: boolean
  /** Every name, not the first three. */
  all: boolean
  show: () => void
  open?: (facet: Facet, name: string) => void
}) {
  if (open && links) return <FichaNames role={role} links={links} open={open} />
  const { shown, more } = firstNames(names)
  const folded = more > 0 && !all
  return (
    <View className="border-b border-line">
      <ReadingRow television={television} className="mx-[-3px] flex-row gap-4">
        <Text className={small + ' w-28 pt-2'}>{role}</Text>
        <Text className={cn(text, 'flex-1 py-1.5', READING)}>
          {folded ? shown.join(', ') : value}
        </Text>
      </ReadingRow>
      {folded && (
        <View className="pl-32">
          <Choice
            quiet
            accessibilityLabel={role + ': ' + moreNames(more)}
            onPress={show}
          >
            <Text className={link}>{moreNames(more)}</Text>
          </Choice>
        </View>
      )}
    </View>
  )
}

/** The catalog sections only, without a profile lookup or personal actions. */
export function GroupDetails({
  page,
  television,
}: {
  page: Pick<TitlePage, 'id' | 'about' | 'watch'>
  television: boolean
}) {
  const unfolded = useUnfolded()
  return (
    <>
      <About page={page} />
      {page.watch && <Watch page={page} television={television} />}
      {page.about.cast && (
        <Section title={TITLE_PAGE.cast}>
          <Faces cast={page.about.cast} television={television} />
        </Section>
      )}
      <Ficha page={page} television={television} unfolded={unfolded} />
      {!television && <Links page={page} />}
    </>
  )
}

function PublicScores({ scores }: { scores: AnimeScores }) {
  const [expanded, setExpanded] = useState(false)
  const shown = expanded ? [...scores.visible, ...scores.more] : scores.visible
  return (
    <Section title={TITLE_PAGE.animeScores}>
      <View className="flex-row flex-wrap gap-3">
        {shown.map(({ label, url }) => (
          <Choice
            key={url}
            quiet
            accessibilityLabel={label}
            onPress={() =>
              void Linking.openURL(url).catch((error: unknown) => {
                toast('Não foi possível abrir o link.')
                reportFailure({ operation: 'action', error })
              })
            }
          >
            <Text className={link}>{label}</Text>
          </Choice>
        ))}
        {scores.more.length > 0 && (
          <Choice onPress={() => setExpanded(!expanded)}>
            <Text className={text}>
              {expanded ? TITLE_PAGE.fewerScores : TITLE_PAGE.moreScores}
            </Text>
          </Choice>
        )}
      </View>
    </Section>
  )
}
