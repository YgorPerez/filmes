// The title page's sections on the phone and the TV (#2153): what the web's
// `/filme` shows beside its header, read from the same view model
// (title-page.ts). The play button, the downloads and the episodes stay in
// title-screen.tsx, the host's own, and it places what this reads: her marks
// (title-actions.tsx), under the header (title-header.tsx), and the tabs. On the TV each row is focusable in D-pad
// order: the actions, Onde assistir, Por quê, the cast, the related films.

import type { PersonalClient } from './personal'
import { type ReactNode, useEffect, useState } from 'react'
import { Image, Linking, ScrollView, Text, View } from 'react-native'
import { phoneRead, pageKey, savedOn, type PageEvent } from './page-cache'
import { Choice, label, link } from './access'
import { TitleCard as Poster } from './cinema'
import { ReadingRow, SectionTitle } from './page-parts'
import { Stars } from './star-scale'
import {
  RareMenu,
  RareRow,
  rareInMenu,
  TitleMarks,
  useTitleActions,
  type ActionClient,
  type RareActions,
} from './title-actions'
import { Tabs, TabsList, TabsTrigger } from './ui/tabs'
import type { TitleCard } from './title-card.ts'
import {
  TITLE_PAGE,
  titleShortcuts,
  BREAKDOWN,
  breakdownLines,
  offerGroups,
  type TitlePage,
  type TitleYou,
} from './title-page.ts'

const text = 'text-body-m text-fg'
const quiet = 'text-body-m text-fg-2'
const small = 'text-caption text-fg-2'

/** The app's reads and writes of the title page (`finderClient`). */
type TitleClient = ActionClient & {
  title(person: string, film: string): Promise<TitlePage>
}

/** The page's sections under the header, for the profile `person`;
 * episodes remain available while the page loads or if it fails. */
export function TitleSections({
  group,
  title,
  rare,
  watched,
  registration,
  revision = 0,
  account,
  children,
  name,
  person,
  film,
  client,
  listen,
  television,
  open,
}: {
  group: boolean
  title: string
  /** What the host seldom offers: the downloads, her own file or link. */
  rare: RareActions
  /** Logs that she saw the film today, in this Casa. */
  watched?: () => Promise<unknown>
  /** A Casa of two or more: Registrar que vimos, in place of Já vi. */
  registration?: ReactNode
  /** Another one reads the page again: a Nota was saved on it. */
  revision?: number
  account: PersonalClient
  /** Everything above the friends: the host's header, with the page once it
   * is read, her marks (`actions`), the ⋯ (`more`), and what stands under them,
   * with the tabs (Onde assistir, Por que...). */
  children: (
    page: TitlePage | undefined,
    actions: ReactNode,
    tabs: ReactNode,
    more: ReactNode,
  ) => ReactNode
  name: string
  person: string
  film: string
  listen: (handler: (event: PageEvent) => void) => () => void
  client: TitleClient
  television: boolean
  /** Opens a related title's page. */
  open: (card: TitleCard) => void
}) {
  const [personal, setPersonal] = useState(false)
  useEffect(() => {
    if (!television)
      void account.reader().then(
        (reader) => setPersonal(reader === person),
        () => setPersonal(false),
      )
  }, [account, person, television])
  const [shown, setShown] = useState<{ page: TitlePage; notice?: string }>()
  const [attempt, retry] = useState(0)
  const [readRevision, setReadRevision] = useState(revision)
  if (readRevision !== revision) {
    setReadRevision(revision)
    retry((n) => n + 1)
  }
  const [failedAttempt, setFailedAttempt] = useState<number>()
  const [savedAt, setSavedAt] = useState<string>()
  useEffect(() => {
    let active = true
    const stop = listen((event) => {
      if (
        !('key' in event) ||
        event.key !== pageKey('titulo', { person, film })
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
    const read = client.title(person, film)
    void phoneRead(read, fail).then((page) => {
      if (active) setShown({ page })
    }, fail)
    return () => {
      active = false
      stop()
    }
  }, [client, person, film, attempt, listen])
  const [section, select] = useState<string>()
  const page = shown?.page
  const act = useTitleActions({
    client,
    account,
    personal,
    page,
    person,
    film,
    title,
    watched,
    show: setShown,
    again: () => retry((n) => n + 1),
  })
  const you = page?.you
  const hidden = { rare, you, actions: act }
  const menu = rareInMenu(rare, you)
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
        />
      )}
      {!menu && <RareRow {...hidden} />}
    </View>
  )
  const more = menu && (
    <RareMenu {...hidden} title={title} television={television} />
  )
  // A film opens on Onde assistir, as the web's page; a series keeps them
  // closed, so they do not push its episodes away.
  const tab = section ?? (page?.kind === 'show' ? '' : 'watch')
  const tabs = page && (
    <View className="gap-3">
      {you?.facts?.map((fact) => (
        <Text key={fact} className={quiet}>
          {fact}
        </Text>
      ))}
      <Tabs
        value={tab}
        onValueChange={(value) => select(value === tab ? '' : value)}
      >
        <TabsList>
          {titleShortcuts(page).map((key) => (
            <TabsTrigger key={key} value={key}>
              <Text className={label}>{TITLE_PAGE[key]}</Text>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {tab === 'watch' &&
        (page.watch ? (
          <Watch tab page={page} television={television} />
        ) : (
          <Text className={quiet}>{TITLE_PAGE.unavailable}</Text>
        ))}
      {tab === 'why' && you && <Why you={you} television={television} />}
      {tab === 'cast' && <Cast tab page={page} television={television} />}
      {tab === 'ficha' && <Ficha tab page={page} />}
    </View>
  )
  return (
    <>
      {children(page, actions, tabs, more)}
      {!page && failedAttempt === attempt && (
        <View className="gap-2">
          <Text className={quiet}>
            Só temos os dados da capa. Não foi possível carregar os detalhes
            ainda.
          </Text>
          <Choice
            onPress={() => {
              retry((n) => n + 1)
            }}
          >
            <Text className={label}>Tentar novamente</Text>
          </Choice>
        </View>
      )}
      {savedAt && <Text className={quiet}>Salvo em {savedOn(savedAt)}</Text>}
      {page && (
        <View className="gap-6">
          {page.friends && page.friends.friends.length > 0 && (
            <Friends page={page} />
          )}

          {page.about.related?.map((group) => (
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
          ))}
          <Social page={page} />
          <Lines
            title={TITLE_PAGE.distinctions}
            lines={page.about.distinctions}
          />
          <Lines title={TITLE_PAGE.critics} lines={page.about.critics} />
          {!television && <Links page={page} />}
        </View>
      )}
    </>
  )
}

/** The trailer and the IMDb, as the web's foot of the page; a phone opens
 * them in its browser, and a TV has none. */
function Links({ page }: { page: TitlePage }) {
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

function Section({
  title,
  children,
}: {
  /** None under a tab that already says it. */
  title?: string
  children: ReactNode
}) {
  return (
    <View className="gap-2">
      {title && <SectionTitle>{title}</SectionTitle>}
      {children}
    </View>
  )
}

function Lines({ title, lines }: { title: string; lines?: readonly string[] }) {
  if (!lines?.length) return null
  return (
    <Section title={title}>
      {lines.map((line) => (
        <Text key={line} className={quiet}>
          {line}
        </Text>
      ))}
    </Section>
  )
}

type SectionProps = {
  page: TitlePage
  television: boolean
  /** Its tab is its title. */
  tab?: boolean
}

/** Onde assistir: each kind of offer, its services by logo and name. */
function Watch({ page, television, tab }: SectionProps) {
  const watch = page.watch!
  const groups = offerGroups(watch)
  return (
    <Section title={tab ? undefined : TITLE_PAGE.watch}>
      {groups.length === 0 && (
        <Text className={quiet}>{TITLE_PAGE.noOffer}</Text>
      )}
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
      <Text className={small}>{TITLE_PAGE.checked(watch.checkedOn)}</Text>
    </Section>
  )
}

/** "Por que": her Nota prevista with how it came about, and her lines. */
function Why({ you, television }: { you: TitleYou; television: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <Section title={you.whyTitle}>
      {!you.predicted && !you.why.length && (
        <Text className={quiet}>{TITLE_PAGE.noReasons}</Text>
      )}
      {you.breakdown && (
        <Choice quiet onPress={() => setOpen(!open)}>
          <Text className={label}>{BREAKDOWN.title}</Text>
        </Choice>
      )}
      {open &&
        you.breakdown &&
        breakdownLines(you.breakdown).map((line) => (
          <Text key={line} className={quiet}>
            {line}
          </Text>
        ))}
      {you.why.map((line) => (
        <ReadingRow
          key={line.text}
          television={television}
          className="mx-[-8px] flex-row gap-2 px-[5px]"
        >
          <Text className={line.against ? 'text-body-m text-brand-ink' : text}>
            {line.against ? '−' : '+'}
          </Text>
          <Text className={`${text} shrink`}>
            {line.text}
            {line.source && <Text className={small}> · {line.source}</Text>}
          </Text>
        </ReadingRow>
      ))}
    </Section>
  )
}

/** Amigos que viram: who, when, her Nota, and their average. */
function Friends({ page }: { page: TitlePage }) {
  const { friends, average } = page.friends!
  return (
    <Section title={TITLE_PAGE.friends}>
      {friends.map(({ person, entry }) => (
        <View key={entry.id} className="gap-0.5">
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
        </View>
      ))}
      {average !== null && (
        <Text className={small}>{TITLE_PAGE.friendsAverage(average)}</Text>
      )}
    </Section>
  )
}

/** The cast, a row of faces; on the TV each one takes the focus. */
function Cast({ page, television, tab }: SectionProps) {
  const cast = page.about.cast
  if (!cast?.length) return null
  return (
    <Section title={tab ? undefined : TITLE_PAGE.cast}>
      <ScrollView
        horizontal
        className="mx-[-3px]"
        contentContainerClassName="gap-2.5"
      >
        {cast.map((member) => (
          <ReadingRow
            key={member.id ?? member.name}
            television={television}
            className="w-25.5 items-center gap-1"
          >
            {member.photo ? (
              <Image
                source={{ uri: member.photo }}
                className="h-16 w-16 rounded-full"
              />
            ) : (
              <View className="h-16 w-16 rounded-full bg-sunken" />
            )}
            <Text numberOfLines={2} className={small}>
              {member.name}
            </Text>
            {member.character && (
              <Text numberOfLines={1} className={small}>
                {member.character}
              </Text>
            )}
          </ReadingRow>
        ))}
      </ScrollView>
    </Section>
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
          <Text className={quiet}>
            {favorites.everyone.map((person) => person.name).join(', ')}
          </Text>
        </Section>
      )}
    </>
  )
}

/** Its rating and the IMDb's votes, where no header shows them. */
function About({ page }: { page: TitlePage }) {
  const { ageRating, votes } = page.about
  const facts = [ageRating && TITLE_PAGE.rating(ageRating), votes].filter(
    Boolean,
  )
  if (!facts.length) return null
  return <Text className={quiet}>{facts.join(' · ')}</Text>
}

function Ficha({ page, tab }: Omit<SectionProps, 'television'>) {
  return page.about.ficha ? (
    <Section title={tab ? undefined : TITLE_PAGE.ficha}>
      {page.about.ficha.map((row) => (
        <Text key={row.label} className={text}>
          <Text className="font-strong text-fg-2">{row.label}: </Text>
          {row.value}
        </Text>
      ))}
    </Section>
  ) : null
}

/** The catalog sections only, without a profile lookup or personal actions. */
export function GroupDetails({
  page,
  television,
}: {
  page: Pick<TitlePage, 'id' | 'about' | 'watch'>
  television: boolean
}) {
  return (
    <>
      <About page={page} />
      {page.watch && <Watch page={page} television={television} />}
      <Cast page={page} television={television} />
      <Ficha page={page} />
      {!television && <Links page={page} />}
    </>
  )
}
