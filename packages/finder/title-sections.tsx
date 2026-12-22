// The title page's sections on the phone and the TV (#2153): what the web's
// `/filme` shows beside its header, read from the same view model
// (title-page.ts). The play button, the downloads and the episodes stay in
// index.tsx, the host's own, and it places what this reads: the header's
// notes, the actions and the tabs. On the TV each row is focusable in D-pad
// order: the actions, Onde assistir, Por quê, the cast, the related films.

import { editResult, storageFailed } from './edit-feedback'
import type { PersonalClient } from './personal'
import { type ReactNode, useEffect, useState } from 'react'
import { Image, Linking, ScrollView, Text, View } from 'react-native'
import { phoneRead, pageKey, type PageEvent } from './page-cache'
import { Choice, FillsCell, label, link } from './access'
import { TitleCard as Poster } from './cinema'
import { SectionTitle } from './page-parts'
import { FilmIdentity, type Film } from './screens'
import { decimalText } from './title-card.ts'
import { titleFacts } from './title-facts'
import { Tabs, TabsList, TabsTrigger } from './ui/tabs'
import { useViewport } from './viewport-root'
import type { TitleCard } from './title-card.ts'
import {
  TITLE_PAGE,
  titleShortcuts,
  actionLabel,
  BREAKDOWN,
  breakdownLines,
  offerGroups,
  type TitleAction,
  type TitleActionDone,
  type TitlePage,
  type TitleYou,
} from './title-page.ts'

const text = 'text-body-m text-fg'
/** An action's words, over two lines when its half is narrow. */
const cellLabel = label + ' text-center'
const quiet = 'text-body-m text-fg-2'
const small = 'text-caption text-fg-2'

/** The app's reads and writes of the title page (`finderClient`). */
type TitleClient = {
  rateTitle(
    person: string,
    film: string,
    rating: number,
  ): Promise<TitleActionDone>
  title(person: string, film: string): Promise<TitlePage>
  titleAction(
    person: string,
    film: string,
    action: TitleAction,
  ): Promise<TitleActionDone>
}

/** The top of the title page: the poster beside the title, its facts and
 * its two notes, the IMDb's and, in amber, the app's for whoever chooses, as
 * the web's `FilmHeader`. `play` is the screen's main action: on the TV in
 * the header, beside the poster, on the phone under it, from edge to edge. */
export function TitleHeader({
  film,
  card = film,
  page,
  posterWidth,
  television,
  play,
}: {
  film: Film
  /** The poster's own card, with how much she saw. */
  card?: Film
  page?: TitlePage
  posterWidth: number
  television: boolean
  play?: ReactNode
}) {
  return (
    <>
      <View className="flex-row gap-4">
        <View style={{ width: posterWidth }}>
          <Poster film={card} caption={false} />
        </View>
        <FilmIdentity
          heading="h1"
          film={{
            title: film.title,
            originalTitle:
              film.originalTitle === film.title ? null : film.originalTitle,
            facts: [
              titleFacts({ ...film, imdbRating: null }),
              film.genres?.join(', '),
              page?.about.ageRating && TITLE_PAGE.rating(page.about.ageRating),
            ]
              .filter(Boolean)
              .join(' · '),
          }}
        >
          <Scores
            imdb={film.imdbRating}
            votes={page?.about.votes}
            predicted={page?.you?.predicted}
          />
          {television && film.kind !== 'show' && film.synopsis && (
            <Text
              numberOfLines={4}
              className="my-2 max-w-[540px] font-regular text-body-l text-fg leading-[24px]"
            >
              {film.synopsis}
            </Text>
          )}
          {television && play && <View className="pt-2">{play}</View>}
        </FilmIdentity>
      </View>
      {!television && play}
    </>
  )
}

function Scores({
  imdb,
  votes,
  predicted,
}: {
  imdb?: number | null
  votes?: string
  predicted?: TitleYou['predicted']
}) {
  if (imdb == null && !predicted) return null
  return (
    <View className="flex-row flex-wrap gap-x-5 gap-y-1 py-1.5">
      {imdb != null && (
        <View accessible className="shrink">
          <Text className="text-title-m text-fg">{decimalText(imdb)}</Text>
          <Text className={small}>
            {['IMDb', votes].filter(Boolean).join(' · ')}
          </Text>
        </View>
      )}
      {predicted && (
        <View
          accessible
          accessibilityLabel={predicted.caption}
          className="shrink"
        >
          <Text className="text-title-m text-mark-ink">
            {decimalText(predicted.value)}
          </Text>
          <Text className={small}>
            previsto · {Math.round(predicted.confidence * 100)}%
          </Text>
        </View>
      )}
    </View>
  )
}

/** The page's one-touch actions, equal outlines two to a row; one to a row
 * with the largest letters. */
export function ActionGrid({ children }: { children: ReactNode }) {
  return <View className="-mx-1 flex-row flex-wrap gap-y-2">{children}</View>
}

/** An action's half of the row, or the whole row once it `open`s. */
export function ActionCell({
  open = false,
  children,
}: {
  open?: boolean
  children: ReactNode
}) {
  const { fontScale } = useViewport()
  return (
    <View
      className={
        'gap-2 px-1 ' + (open || fontScale >= 1.4 ? 'w-full' : 'w-1/2')
      }
    >
      <FillsCell value={!open}>{children}</FillsCell>
    </View>
  )
}

/** The page's sections under the header, for the profile `person`;
 * episodes remain available while the page loads or if it fails. */
export function TitleSections({
  group,
  title,
  downloads,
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
  /** The host's downloads and its Registrar que assisti, each in an
   * `ActionCell`, before the page's own actions. */
  downloads?: ReactNode
  registration: ReactNode
  /** Another one reads the page again: a Nota was saved on it. */
  revision?: number
  account: PersonalClient
  /** Everything above the friends: the host's header, with the page once it
   * is read, the actions, and the tabs (Onde assistir, Por que...). */
  children: (
    page: TitlePage | undefined,
    actions: ReactNode,
    tabs: ReactNode,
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
  const [busy, setBusy] = useState(false)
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
      if (!television && event.kind === 'fresh') {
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
  }, [client, person, film, attempt, television, listen])
  const [section, select] = useState<string>()
  const page = shown?.page
  async function save(input: import('./edits').FilmInput) {
    const version = page?.you?.version
    if (busy || !version) return
    setBusy(true)
    return account
      .edits(person)
      .save({ film, input: { ...input, title }, version })
      .then((result) => {
        if (editResult(result)) {
          retry((n) => n + 1)
          return true
        }
      })
      .catch(() => {
        storageFailed()
        return false
      })
      .finally(() => setBusy(false))
  }
  async function run(action: TitleAction | number) {
    if (personal && page?.you?.version) {
      if (typeof action === 'number')
        return save({ action: 'nota', rating: String(action) })
      if (action.kind === 'want' || action.kind === 'unwant')
        return save({
          action: action.kind === 'want' ? 'quero-ver' : 'tirar-da-lista',
        })
    }
    if (busy || !page) return
    setBusy(true)
    const request =
      typeof action === 'number'
        ? client.rateTitle(person, film, action)
        : client.titleAction(person, film, action)
    return request
      .then(
        (done) => {
          setShown(typeof action === 'number' ? { page: done.page } : done)
          return true
        },
        () => {
          if (typeof action !== 'number')
            setShown({ page, notice: TITLE_PAGE.failed })
          return false
        },
      )
      .finally(() => setBusy(false))
  }
  const mine = !!personal && !!page?.you?.version
  const you = page?.you
  const rates = !!you && !television && (page.kind === 'show' || mine)
  const actions = (
    <View className="gap-3">
      <ActionGrid>
        {downloads}
        {(group || !mine) && registration}
        {mine && page.kind !== 'show' && (
          <ActionCell>
            <Choice
              onPress={() =>
                void save({ action: you?.watched ? 'nao-vi' : 'registrar' })
              }
            >
              <Text className={cellLabel}>
                {you?.watched ? 'Não vi' : 'Já vi'}
              </Text>
            </Choice>
          </ActionCell>
        )}
        {rates && <Rating busy={busy} rating={you.rating} save={run} />}
        {you?.actions.map((action) => (
          <ActionCell key={action.kind + ('id' in action ? action.id : '')}>
            <Choice onPress={() => void run(action)}>
              <Text className={cellLabel}>{actionLabel(action)}</Text>
            </Choice>
          </ActionCell>
        ))}
      </ActionGrid>
      {shown?.notice && (
        <Text accessibilityLiveRegion="polite" className={quiet}>
          {shown.notice}
        </Text>
      )}
      {you?.rating != null && (
        <Text className="text-title-s text-fg">
          {you.derived
            ? 'Nota calculada pelos episódios'
            : group
              ? 'Nota de ' + name
              : 'Sua nota'}{' '}
          · {you.rating}/10
        </Text>
      )}
      {you?.facts?.map((fact) => (
        <Text key={fact} className={quiet}>
          {fact}
        </Text>
      ))}
    </View>
  )
  // A film opens on Onde assistir, as the web's page; a series keeps them
  // closed, so they do not push its episodes away.
  const tab = section ?? (page?.kind === 'show' ? '' : 'watch')
  const tabs = page && (
    <View className="gap-3">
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
      {children(page, actions, tabs)}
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
      {savedAt && (
        <Text className={quiet}>
          Salvo em {new Date(savedAt).toLocaleString('pt-BR')}
        </Text>
      )}
      {page && (
        <View className="gap-6">
          {page.friends && page.friends.friends.length > 0 && (
            <Friends page={page} />
          )}

          {page.about.related?.map((group) => (
            <Section key={group.heading} title={group.heading}>
              <ScrollView horizontal contentContainerClassName="gap-3">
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

/** Dar nota, and the scale in the whole row while she gives it. */
function Rating({
  busy,
  rating,
  save,
}: {
  rating?: number
  busy: boolean
  save: (rating: number) => Promise<boolean | undefined>
}) {
  const [editing, setEditing] = useState(false)
  const [failed, setFailed] = useState(false)
  function toggle() {
    if (busy) return
    setFailed(false)
    setEditing(!editing)
  }
  return (
    <ActionCell open={editing}>
      <Choice onPress={toggle}>
        <Text className={cellLabel}>
          {editing ? 'Cancelar' : rating == null ? 'Dar nota' : 'Editar nota'}
        </Text>
      </Choice>
      {editing && (
        <RatingScale
          rating={rating}
          choose={(value) => {
            void save(value).then((ok) => {
              if (ok) setEditing(false)
              if (ok !== undefined) setFailed(!ok)
            })
          }}
        />
      )}
      {editing && failed && (
        <Text accessibilityLiveRegion="polite" className={quiet}>
          {TITLE_PAGE.failed}
        </Text>
      )}
    </ActionCell>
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
              <View
                key={offer.id}
                accessible
                accessibilityLabel={offer.name}
                focusable={television}
                className="items-center gap-1 w-18"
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
              </View>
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
        <View
          key={line.text}
          focusable={television}
          accessible
          className="flex-row gap-2"
        >
          <Text className={line.against ? 'text-body-m text-brand-ink' : text}>
            {line.against ? '−' : '+'}
          </Text>
          <Text className={`${text} shrink`}>
            {line.text}
            {line.source && <Text className={small}> · {line.source}</Text>}
          </Text>
        </View>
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
            {entry.rating !== null && ` · ${entry.rating}/10`}
          </Text>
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
      <ScrollView horizontal contentContainerClassName="gap-4">
        {cast.map((member) => (
          <View
            key={member.id ?? member.name}
            focusable={television}
            accessible
            className="w-24 items-center gap-1"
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
          </View>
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

export function RatingScale({
  rating,
  choose,
  focus = false,
}: {
  rating?: number
  choose: (value: number) => void
  focus?: boolean
}) {
  return (
    <>
      <Text className={label}>Nota de 1 a 10</Text>
      <View className="flex-row flex-wrap gap-2">
        {Array.from({ length: 10 }, (_, i) => i + 1).map((value) => (
          <Choice
            key={value}
            compact
            selected={rating === value}
            accessibilityLabel={'Nota ' + value}
            preferred={focus && value === (rating ?? 1)}
            onPress={() => choose(value)}
          >
            <Text className={rating === value ? link : label}>{value}</Text>
          </Choice>
        ))}
      </View>
      <View className="flex-row justify-between">
        <Text className={quiet}>1 · não gostei</Text>
        <Text className={quiet}>adorei · 10</Text>
      </View>
    </>
  )
}
