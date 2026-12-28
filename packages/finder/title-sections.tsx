// The title page's parts on the phone and the TV (#2153, #2975): what the
// web's `/filme` shows, read from the same view model (title-page.ts), under
// the same tabs (title-scroll.tsx): Episódios, Sobre, Elenco and Parecidos. The play
// button, the downloads and the episodes stay in title-screen.tsx, the host's
// own, and it places what this reads: her marks (title-actions.tsx), under the
// header (title-header.tsx). The TV has no tabs (#3964): a line of its list
// (tv-title-list.tsx) opens the parts in two columns (tv-columns.tsx, #3966),
// Por que apart from Sobre and Episódios by its Temporadas (#3967), and Back
// returns to that line.

import { Image } from './image'
import { InPieces } from './in-pieces'
import { WATCH, offerGroups } from './watch-offers'
import type { PersonalClient } from './personal'
import type { CardMarks } from './card-marks'
import { FEED_ITEM } from './feed-words.ts'
import {
  type ComponentProps,
  Fragment,
  type ReactNode,
  use,
  useMemo,
  useEffect,
  useEffectEvent,
  useState,
} from 'react'
import { cn } from './cn'
import { Text, View } from 'react-native'
import { listRead } from './app-openings'
import type { Filters } from './discovery'
import type { Facet } from './facet-page.ts'
import { Credits } from './credits'
import { fichaParts } from './ficha.ts'
import { FichaNames } from './ficha-names'
import { FichaPictures } from './ficha-pictures'
import { PartNotOpened } from './not-opened'
import { pageKey, savedOn, type PageEvent } from './page-cache'
import { Choice, label, link } from './access'
import { openOutside } from './open-outside'
import { READING, ReadingRow, SectionTitle } from './page-parts'
import { PreviewReads } from './preview-section'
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
import { FullCrew, useCrewSheet, type CrewReader } from './title-crew'
import { TitlePrizes } from './title-prizes'
import { ReasonCards } from './title-reason-cards'
import { SeasonList, TitleScroll } from './title-scroll'
import { FilmReleases, type ReleasesClient } from './title-releases'
import { OtherTitles, type OtherTitlesClient } from './title-other-titles'
import { TvColumns, TvColumnGrid } from './tv-columns'
import { TvTitleList, type EpisodesLine } from './tv-title-list'
import type { TrailerControls } from './tv-title-header'
import {
  SimilarTitles,
  useSimilarTitles,
  type SimilarClient,
} from './title-similar'
import { TitleNews, type NewsClient } from './title-news'
import { TitleSagas } from './title-sagas'
import { TitleVideos, type OtherVideosClient } from './title-videos'
import {
  TitleWriteups,
  useTitleWriteups,
  type WriteupsReader,
} from './title-writeups'
import { OutsideReviews, type OutsideClient } from './title-outside'
import { type Unfolded, useUnfolded } from './use-unfolded'
import type { Film } from './screens'
import type { ReasonSide } from './session-view'
import type { SimilarList } from './similar-all'
import type { TitleCard } from './title-card.ts'
import type { TitleRow } from './title-rows'
import {
  APP_TITLE_PAGE,
  TITLE_PAGE,
  themeLinks,
  themeFilters,
  type AnimeTheme,
  type AnimeScores,
  TV_SECTIONS,
  reasonsOn,
  titleTabs,
  tvSections,
  firstNames,
  moreNames,
  BREAKDOWN,
  breakdownLines,
  type CastEntry,
  creditTab,
  type CreditVisit,
  type FichaRow,
  type SimilarView,
  type TitlePage,
  type TvSection,
  type TitleYou,
} from './title-page.ts'
import { REASONS, splitReasons, type ReasonLine } from './title-reasons.ts'

const text = 'text-body-m text-fg'
const quiet = 'text-body-m text-fg-2'
const small = 'text-caption text-fg-2'

type OpenFacet = (facet: Facet, name: string, role: string) => void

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
  openName,
  returned,
  arrived,
  openFacet,
  askSimilar,
  explore,
  similarList,
  reader,
}: {
  attendees: readonly string[]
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
   * card has none, #3457). The TV's is in the header, and Sobre has it only
   * when the header cuts it (#3576). */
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
    openTab: (tab: TvSection) => void
    /** The TV's list under the header (#3964), in place of `actions` and
     * `more`. */
    list: (host: {
      play: ReactNode
      episodes?: EpisodesLine
      trailer: TrailerControls
    }) => ReactNode
    /** The TV is in a section, over the list. */
    away: boolean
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
  /** Opens the page of a person of the cast or of the crew (#4518). */
  openName: (visit: CreditVisit) => void
  /** The name she is back from, a person's or a link of the Ficha técnica, on
   * the TV, which mounts the page again: its tab opens and it takes the focus.
   * `arrived` hears that it did. */
  returned?: CreditVisit
  arrived?: () => void
  /** Opens the page of a country, a language or a studio, from the row `role`
   * of the Ficha técnica. */
  openFacet?: OpenFacet
  /** Opens O que assistir? with the title as its Parecido. */
  askSimilar: () => void
  /** Opens Explorar with an anime tag or a theme of its Parecidos (#3842). */
  explore: (filters: Filters) => void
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
  const [audience, setAudience] = useState<string[]>(() => [...attendees])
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
  const [place, clearPlace] = useState(returned)
  const land = useEffectEvent(() => {
    if (place) arrived?.()
  })
  useEffect(() => land(), [])
  const credits = useMemo(
    () => ({ choose: openName, returned: place }),
    [openName, place],
  )
  const crew = useCrewSheet(openName, place)
  const [chosen, setChosen] = useState<TvSection | undefined>(
    place && creditTab(place),
  )
  // The TV's line she opened, which has the remote back.
  const [left, leave] = useState<TvSection | undefined>(chosen)
  const openTab = (tab: TvSection) => {
    leave(tab)
    setChosen(tab)
    if (tab === 'similar') similarList.opened?.()
  }
  const away = television && chosen !== undefined
  const goBack = () => {
    clearPlace(undefined)
    setChosen(undefined)
  }
  const unfolded = useUnfolded()
  const [previews] = useState(() => new Map())
  const page = shown && {
    ...shown.page,
    about: {
      ...shown.page.about,
      animeThemes:
        songs && songs.viewers === viewers ? songs.themes : undefined,
    },
  }
  const writeups = useTitleWriteups(film, page?.writeups, reader)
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
    television,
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
          group={attendees.length > 1}
          registration={registration}
          notice={shown?.notice}
        />
      )}
      {!menu && <RareRow {...hidden} />}
    </View>
  )
  const more = menu && <RareMenu {...hidden} title={title} />
  const parts = {
    kind: show || page?.kind === 'show' ? 'show' : 'film',
    cast: page?.about.cast?.length ?? 0,
    similar: similar.titles.length,
  } as const
  const tabs = television
    ? tvSections({
        ...parts,
        why: !!you && (!!you.breakdown || reasonsOn(you).length > 0),
      })
    : titleTabs(parts)
  const drawRow = (row: TitleRow, episodes?: EpisodesPart) => {
    switch (row.kind) {
      case 'head':
      case 'tabs':
        return null
      case 'why':
        return (
          you && <Why you={you} television={television} unfolded={unfolded} />
        )
      case 'about':
        return (
          <AboutPart
            whole={television && !!place}
            synopsis={
              !television || cut
                ? (synopsis ?? page?.header?.synopsis)
                : undefined
            }
            title={title}
            page={page}
            television={television}
            open={open}
            openFacet={openFacet}
            explore={explore}
            unfolded={unfolded}
            crew={crew}
            reads={{ client, person, film }}
            writeups={
              writeups && (
                <TitleWriteups
                  read={writeups}
                  reader={reader}
                  television={television}
                />
              )
            }
            outside={
              page?.outside && (
                <OutsideReviews
                  client={client}
                  person={person}
                  film={film}
                  television={television}
                  names={reviewNames(page)}
                  show={page.kind === 'show'}
                />
              )
            }
            news={
              page?.news && (
                <TitleNews
                  television={television}
                  key={film}
                  client={client}
                  person={person}
                  film={film}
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
  const notOpened = !page && failedAttempt === attempt && (
    <PartNotOpened again={() => retry((n) => n + 1)}>
      Só temos os dados da capa. Os detalhes não abriram.
    </PartNotOpened>
  )
  const seasons = (episodes?: EpisodesPart) =>
    episodes?.seasons && (
      <TvColumns
        {...episodes.seasons}
        title={title}
        startsInside={!!episodes.landing}
        scrolls
        leave={goBack}
      >
        {(_, room) =>
          !!episodes.rows.length && (
            <SeasonList
              room={room}
              episodes={episodes}
              draw={(row) => drawRow(row, episodes)}
            />
          )
        }
      </TvColumns>
    )
  const sections = television && chosen && chosen !== 'episodes' && (
    <TvColumns
      title={title}
      lines={tabs
        .filter((tab) => tab !== 'episodes')
        .map((key) => ({ key, name: TV_SECTIONS[key] }))}
      open={chosen}
      choose={(section) => setChosen(section)}
      leave={goBack}
      leftContent={() => clearPlace(undefined)}
    >
      {(kind) =>
        !reading && (
          <View className="gap-section">
            {notOpened}
            {drawRow({ kind, key: kind })}
          </View>
        )
      }
    </TvColumns>
  )
  const draw = (head: ReactNode, episodes?: EpisodesPart) => (
    <TitleScroll
      room={room}
      television={television}
      tabs={tabs}
      tab={
        television
          ? undefined
          : chosen && tabs.includes(chosen)
            ? chosen
            : tabs[0]!
      }
      choose={openTab}
      columns={away && (chosen === 'episodes' ? seasons(episodes) : sections)}
      head={
        <>
          {head}
          {you?.facts?.map((fact) => (
            <Text key={fact} className={quiet}>
              {fact}
            </Text>
          ))}
          {notOpened}
          {savedAt && (
            <Text className={quiet}>Salvo em {savedOn(savedAt)}</Text>
          )}
        </>
      }
      // The TV's are in the columns.
      episodes={(!television && episodes?.rows) || []}
      going={television ? undefined : episodes?.going}
      long={episodes?.long}
      draw={(row) => drawRow(row, episodes)}
      over={episodes?.over}
    />
  )
  return (
    <Credits value={credits}>
      <PreviewReads value={previews}>
        {children({
          audience,
          setAudience,
          page,
          actions,
          more,
          draw,
          openTab,
          away,
          list: (host) => (
            <TvTitleList
              {...host}
              sections={tabs}
              left={away ? undefined : left}
              open={openTab}
              you={you}
              marks={
                page && {
                  show: page.kind === 'show',
                  name,
                  group: attendees.length > 1,
                  registration,
                  notice: shown?.notice,
                }
              }
              actions={act}
              rare={rare}
            />
          ),
          cutSynopsis,
        })}
      </PreviewReads>
    </Credits>
  )
}

/** What she says of the title: her Nota, or a Já visto without one. */
const seenOf = ({ rating, watched }: TitleYou) =>
  rating ?? (watched ? 'seen' : null)

/** The parts of Sobre that come with it: they fill a phone's screen. */
const ABOUT_FIRST = 5

/** Sobre, in the web's order (#4515): the synopsis, Por que, Onde assistir,
 * the videos, the prizes, the friends, the Resenhas, the Notícias, what it goes
 * with, the Ficha, its dates and names in other countries, and it elsewhere. */
function AboutPart({
  whole,
  title,
  synopsis,
  page,
  television,
  open,
  openFacet,
  explore,
  unfolded,
  crew,
  reads,
  writeups,
  outside,
  news,
}: {
  /** The remote is back on a name in it: all of it comes at once. */
  whole: boolean
  title: string
  synopsis?: string | null
  page?: TitlePage
  television: boolean
  open: (card: TitleCard) => void
  openFacet?: OpenFacet
  unfolded: Unfolded
  explore: (filters: Filters) => void
  crew: ReturnType<typeof useCrewSheet>
  /** What reads the lists of the page's own: the crew, the videos, and the
   * dates and the names in other countries. */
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
  /** The Guardian's headlines, when offered for this profile. */
  news: ReactNode
}) {
  const pieces = [
    synopsis && (
      <ReadingRow
        key="synopsis"
        television={television}
        className={cn('mx-[-3px]', READING)}
      >
        <Text
          // The remote has no tap for the rest.
          numberOfLines={unfolded.has('synopsis') || television ? undefined : 6}
          onPress={television ? undefined : () => unfolded.open('synopsis')}
          className="text-body-l text-fg"
        >
          {synopsis}
        </Text>
      </ReadingRow>
    ),
    page?.about.animeScores && (
      <PublicScores key="scores" scores={page.about.animeScores} />
    ),
    page?.you && !television && (
      <Why
        key="why"
        you={page.you}
        television={television}
        unfolded={unfolded}
      />
    ),
    page &&
      (page.watch ? (
        <Watch key="watch" page={page} television={television} />
      ) : (
        <Section key="watch" title={WATCH.title}>
          <Text className={quiet}>{WATCH.unavailable}</Text>
        </Section>
      )),
    (page?.about.trailer || page?.about.otherVideos) && (
      <TitleVideos
        key="videos"
        {...reads}
        title={title}
        about={page.about}
        television={television}
      />
    ),
    page && (
      <TitlePrizes
        key="prizes"
        prizes={page.about.prizes}
        scores={page.about.scores}
        television={television}
      />
    ),
    !!page?.friends?.friends.length && (
      <Friends key="friends" page={page} television={television} />
    ),
    writeups && <Fragment key="writeups">{writeups}</Fragment>,
    outside && <Fragment key="outside">{outside}</Fragment>,
    news && <Fragment key="news">{news}</Fragment>,
    page && (
      <WatchOrder key="order" order={page.about.watchOrder} open={open} />
    ),
    page && (
      <TitleSagas
        key="sagas"
        sagas={page.about.sagas}
        mark={page.you && seenOf(page.you)}
        television={television}
        open={open}
      />
    ),
    page && <Social key="social" page={page} />,
    page && (
      <Ficha
        key="ficha"
        page={page}
        television={television}
        unfolded={unfolded}
        open={openFacet}
        explore={explore}
      >
        {page.about.fullCrew && (
          <FullCrew {...reads} {...crew} television={television} />
        )}
      </Ficha>
    ),
    page?.about.foreignReleases && (
      <FilmReleases key="releases" {...reads} television={television} />
    ),
    page?.about.otherTitles && (
      <OtherTitles key="names" {...reads} television={television} />
    ),
    page?.about.animeThemes && (
      <AnimeThemes
        key="themes"
        themes={page.about.animeThemes}
        television={television}
      />
    ),
    page && !television && <OutsideLinks key="links" page={page} />,
    page && <OtherRelease key="other" about={page.about} open={open} />,
  ].filter((piece) => !!piece)
  return (
    <View className="gap-section">
      <InPieces
        pieces={pieces}
        first={whole ? Infinity : ABOUT_FIRST}
        step={2}
        waits={!page}
      />
    </View>
  )
}

/** The order to watch an anime's titles in, with the page of each. */
function WatchOrder({
  order,
  open,
}: {
  order: TitlePage['about']['watchOrder']
  open: (card: TitleCard) => void
}) {
  if (!order) return null
  return (
    <Section title={TITLE_PAGE.watchOrder}>
      {order.map(({ card, label, next, simkl }) => (
        <View key={card.id} className="gap-1">
          <Choice quiet onPress={() => open(card)} accessibilityLabel={label}>
            <Text
              className={next ? 'text-body-m font-bold text-brand-ink' : text}
            >
              {label}
            </Text>
          </Choice>
          {simkl && (
            <Choice
              quiet
              accessibilityLabel={'Simkl · ' + card.title}
              onPress={() => openOutside(simkl, APP_TITLE_PAGE.notOpened.link)}
            >
              <Text className={link}>Simkl</Text>
            </Choice>
          )}
        </View>
      ))}
    </Section>
  )
}

/** An anime's openings and endings; a TV has no browser for their links. */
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
                    openOutside(url, APP_TITLE_PAGE.notOpened.link)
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

/** The IMDb and the services that brought it to her, as the web's foot of the
 * page; a phone opens them in its browser, and a TV has none. */
function OutsideLinks({ page }: { page: Pick<TitlePage, 'about'> }) {
  const { imdbUrl, services = [] } = page.about
  return (
    <View className="flex-row flex-wrap">
      <Choice
        quiet
        onPress={() => openOutside(imdbUrl, APP_TITLE_PAGE.notOpened.imdb)}
      >
        <Text className={link}>{APP_TITLE_PAGE.imdb}</Text>
      </Choice>
      {services.map(({ name, page: url }) => (
        <Choice
          key={name}
          quiet
          onPress={() => openOutside(url, APP_TITLE_PAGE.notOpened.link)}
        >
          <Text className={link}>{name}</Text>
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

/** The three reasons that count most, and the rest under the button that
 * opens them, which keeps its place and the remote's focus. */
function ReasonLines({
  id,
  who,
  lines,
  against,
  television,
  unfolded,
}: {
  /** What the button folds, by name. */
  id: string
  /** Whose they are, where several Presentes have theirs. */
  who?: string
  lines: readonly ReasonLine[]
  against: boolean | undefined
  television: boolean
  unfolded: Unfolded
}) {
  const { shown, rest } = splitReasons(lines)
  const open = unfolded.has(id)
  const more = REASONS.more(rest.length)
  return (
    <>
      <ReasonCards lines={shown} against={against} television={television} />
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
      {open && (
        <ReasonCards lines={rest} against={against} television={television} />
      )}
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
  return sides.map(({ title, against, people }) => (
    <Section key={title} title={title}>
      {people.map(({ name, lines }) => (
        <View key={name ?? title} className="gap-2">
          {name && <Text className={cn(text, 'font-strong')}>{name}</Text>}
          <ReasonLines
            id={`${title}:${name ?? ''}`}
            who={name}
            lines={lines}
            against={against}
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
      {reasonsOn(you).map(({ title, against, lines }) => (
        <Section key={title} title={title}>
          <ReasonLines
            id={title}
            lines={lines}
            against={against}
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
    <Section title={APP_TITLE_PAGE.friends}>
      {friends.map(({ person, entry }) => (
        <ReadingRow
          key={entry.id}
          television={television}
          className={cn('mx-[-3px] gap-0.5', READING)}
        >
          <Text className={text}>
            {FEED_ITEM.watched(person.name, entry.rewatched)}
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
        <Text className={small}>{APP_TITLE_PAGE.friendsAverage(average)}</Text>
      )}
    </Section>
  )
}

function Face({
  member,
  television,
  children,
}: {
  member: CastEntry
  television: boolean
  children: ReactNode
}) {
  const credits = use(Credits)
  const { id, name, photo, character } = member
  const words = [name, character].filter(Boolean).join(', ')
  if (!id || !credits)
    return (
      <ReadingRow television={television} accessibilityLabel={words}>
        {children}
      </ReadingRow>
    )
  return (
    <Choice
      card
      accessibilityLabel={words}
      accessibilityHint="Abrir a página"
      preferred={
        television && credits.returned?.id === id && !credits.returned.role
      }
      onPress={() => credits.choose({ id, name, photo })}
    >
      {children}
    </Choice>
  )
}

/** The cast, one stop per person. */
function Faces({
  cast,
  television,
}: {
  cast: readonly CastEntry[]
  television: boolean
}) {
  const nav = use(Credits)
  const face = (member: CastEntry) => (
    <View
      key={member.id ?? member.name}
      className={television ? 'w-1/5' : 'w-1/3'}
    >
      <Face member={member} television={television}>
        <View className="items-center gap-1 px-1">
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
          <Text
            numberOfLines={2}
            className={cn(
              'text-center text-body-m',
              member.id && nav ? 'text-brand-ink' : 'text-fg',
            )}
          >
            {member.name}
          </Text>
          {member.character && (
            <Text numberOfLines={2} className={small + ' text-center'}>
              {member.character}
            </Text>
          )}
        </View>
      </Face>
    </View>
  )
  const returned = nav?.returned
  return television ? (
    <TvColumnGrid
      items={cast}
      across={5}
      height={150}
      landing={
        returned && !returned.role
          ? cast.findIndex(({ id }) => id === returned.id)
          : -1
      }
    >
      {face}
    </TvColumnGrid>
  ) : (
    <View className="flex-row flex-wrap gap-y-4">{cast.map(face)}</View>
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
        <Section title={APP_TITLE_PAGE.lists(lists.total)}>
          {lists.lists.map((list) => (
            <Text key={list.id} className={text}>
              {list.title}{' '}
              <Text className={small}>
                {APP_TITLE_PAGE.listOf(list.owner.name, list.films)}
              </Text>
            </Text>
          ))}
        </Section>
      )}
      {favorites.total > 0 && (
        <Section title={APP_TITLE_PAGE.favorites(favorites.total)}>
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
  const facts = [ageRating && APP_TITLE_PAGE.rating(ageRating), votes].filter(
    Boolean,
  )
  if (!facts.length) return null
  return <Text className={quiet}>{facts.join(' · ')}</Text>
}

/** The Ficha técnica: its pictures, then the rows in words. A role of many
 * people shows three, and the rest on a tap. */
function Ficha({
  page,
  television,
  unfolded,
  open,
  explore,
  children,
}: SectionProps & {
  unfolded: Unfolded
  open?: OpenFacet
  explore?: (filters: Filters) => void
  /** Under its rows: the way to the whole crew. */
  children?: ReactNode
}) {
  const nav = use(Credits)
  const { ficha: rows, sourceWorks, voices, animeTags } = page.about
  if (!rows && !sourceWorks && !voices && !animeTags) return null
  const { list, ...pictures } = fichaParts(rows ?? [])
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
      <FichaPictures
        {...pictures}
        television={television}
        all={unfolded.has('ficha')}
        show={() => unfolded.open('ficha')}
        open={open}
      />
      <View>
        {list.map((row) => (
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
      {voices && nav && (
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
                  accessibilityHint="Abrir a página"
                  preferred={
                    television &&
                    nav.returned?.role === TITLE_PAGE.voices &&
                    nav.returned.id === id
                  }
                  onPress={() =>
                    nav.choose({ id, name, role: TITLE_PAGE.voices })
                  }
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
  row: { label: role, value, names = [], links, credits },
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
  open?: OpenFacet
}) {
  const nav = use(Credits)
  const line = { role, television, returned: nav?.returned }
  if (open && links) return <FichaNames {...line} links={links} open={open} />
  const { shown, more } = firstNames(names)
  const folded = more > 0 && !all && nav?.returned?.role !== role
  return (
    <View className="border-b border-line">
      {credits && nav ? (
        <FichaNames
          {...line}
          credits={folded ? firstNames(credits).shown : credits}
          choose={nav.choose}
        />
      ) : (
        <ReadingRow
          television={television}
          className="mx-[-3px] flex-row gap-4"
        >
          <Text className={small + ' w-28 pt-2'}>{role}</Text>
          <Text className={cn(text, 'flex-1 py-1.5', READING)}>
            {folded ? shown.join(', ') : value}
          </Text>
        </ReadingRow>
      )}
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
      {!television && <OutsideLinks page={page} />}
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
            onPress={() => openOutside(url, APP_TITLE_PAGE.notOpened.link)}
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

function reviewNames(page: TitlePage) {
  const direction = page.about.ficha?.find(({ label }) => label === 'Direção')
  return [
    page.title ?? '',
    page.header?.originalTitle ?? '',
    ...(direction?.names ?? direction?.value.split(', ') ?? []),
    ...(page.about.cast ?? []).map(({ name }) => name),
  ]
}
