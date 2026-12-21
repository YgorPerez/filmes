// The title page's sections on the phone and the TV (#2153): what the web's
// `/filme` shows beside its header, read from the same view model
// (title-page.ts). The header, the play button and the episodes stay in
// index.tsx, the host's own. On the TV each row is focusable in D-pad
// order: the actions, Onde assistir, Por quê, the cast, the related films.

import { editResult, storageFailed } from './edit-feedback'
import type { PersonalClient } from './personal'
import { type ReactNode, useEffect, useState } from 'react'
import { Image, Linking, ScrollView, Text, View } from 'react-native'
import { phoneRead, pageKey, type PageEvent } from './page-cache'
import { Choice, label, link } from './access'
import { TitleCard as Poster } from './cinema'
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

const heading = 'text-title-m text-fg'
const text = 'text-body-m text-fg'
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

/** The page's sections under the header, for the profile `person`;
 * episodes remain available while the page loads or if it fails. */
export function TitleSections({
  group,
  title,
  registration,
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
  registration: ReactNode
  account: PersonalClient
  children: (
    viewerProgress: TitlePage['viewerProgress'],
    actions: ReactNode,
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
  const [failedAttempt, setFailedAttempt] = useState<number>()
  const [savedAt, setSavedAt] = useState<string>()
  useEffect(() => {
    let active = true
    const stop = listen((event) => {
      if (
        television ||
        !('key' in event) ||
        event.key !== pageKey('titulo', { person, film })
      )
        return
      if (event.kind === 'saved') setSavedAt(event.savedAt)
      if (event.kind === 'fresh') {
        setSavedAt(undefined)
        retry((n) => n + 1)
      }
    })
    const fail = () => {
      if (active && !television) setFailedAttempt(attempt)
    }
    const read = client.title(person, film)
    void (television ? read : phoneRead(read, fail)).then((page) => {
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
  const actions = (
    <>
      {(group || !personal || !page?.you?.version) && registration}
      {personal && page?.you?.version && page.kind !== 'show' && (
        <Choice
          onPress={() =>
            void save({ action: page.you?.watched ? 'nao-vi' : 'registrar' })
          }
        >
          <Text className={label}>{page.you.watched ? 'Não vi' : 'Já vi'}</Text>
        </Choice>
      )}
      {!television &&
        page?.you &&
        (page.kind === 'show' || (personal && page.you.version)) && (
          <ShowRating
            busy={busy}
            name={name}
            rating={page.you.rating}
            save={run}
          />
        )}
      {page && (
        <>
          {page.you?.derived && (
            <Text className={quiet}>
              Nota calculada pelos episódios · {page.you.rating}/10
            </Text>
          )}
          <About page={page} />
          {page.you?.predicted && (
            <Text className={quiet}>{page.you.predicted.caption}</Text>
          )}
          {(television || page.kind !== 'show') && page.you?.rating != null && (
            <Text className={heading}>Sua nota · {page.you.rating}/10</Text>
          )}
          {page.you && (
            <Actions you={page.you} run={run} notice={shown.notice} />
          )}
          <View className="flex-row flex-wrap gap-2">
            {titleShortcuts(page).map((key) => (
              <Choice
                key={key}
                compact
                selected={section === key}
                onPress={() => select(section === key ? undefined : key)}
              >
                <Text className={label}>{TITLE_PAGE[key]}</Text>
              </Choice>
            ))}
          </View>
          {section === 'watch' &&
            (page.watch ? (
              <Watch page={page} television={television} />
            ) : (
              <Text className={quiet}>{TITLE_PAGE.unavailable}</Text>
            ))}
          {section === 'why' && page.you && (
            <Why you={page.you} television={television} />
          )}
          {section === 'cast' && <Cast page={page} television={television} />}
          {section === 'ficha' && <Ficha page={page} />}
        </>
      )}
    </>
  )
  return (
    <>
      {children(page?.viewerProgress, actions)}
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
                      <Poster film={card} tv={television} />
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

function ShowRating({
  busy,
  name,
  rating,
  save,
}: {
  name: string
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
    <View className="gap-2">
      <View className="flex-row flex-wrap items-center gap-2">
        <Choice compact onPress={toggle}>
          <Text className={label}>
            {editing ? 'Cancelar' : rating == null ? 'Dar nota' : 'Editar nota'}
          </Text>
        </Choice>
        <Text className={quiet}>
          {name}
          {rating != null && ` · ${rating}/10`}
        </Text>
      </View>
      {editing && (
        <>
          <RatingScale
            rating={rating}
            choose={(value) => {
              void save(value).then((ok) => {
                if (ok) setEditing(false)
                if (ok !== undefined) setFailed(!ok)
              })
            }}
          />
          {failed && (
            <Text accessibilityLiveRegion="polite" className={quiet}>
              {TITLE_PAGE.failed}
            </Text>
          )}
        </>
      )}
    </View>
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

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-2">
      <Text accessibilityRole="header" className={heading}>
        {title}
      </Text>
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

/** Quero ver or Tirar da lista, Nunca mais or Tirar o Veto, what the last
 * one did, and her facts on the title. */
function Actions({
  you,
  run,
  notice,
}: {
  you: TitleYou
  run: (action: TitleAction) => Promise<boolean | undefined>
  notice?: string
}) {
  return (
    <View className="gap-2">
      <View className="flex-row flex-wrap gap-2">
        {you.actions.map((action) => (
          <Choice
            key={action.kind + ('id' in action ? action.id : '')}
            onPress={() => void run(action)}
          >
            <Text className={label}>{actionLabel(action)}</Text>
          </Choice>
        ))}
      </View>
      {notice && (
        <Text accessibilityLiveRegion="polite" className={quiet}>
          {notice}
        </Text>
      )}
      {you.facts?.map((fact) => (
        <Text key={fact} className={quiet}>
          {fact}
        </Text>
      ))}
    </View>
  )
}

/** Onde assistir: each kind of offer, its services by logo and name. */
function Watch({ page, television }: { page: TitlePage; television: boolean }) {
  const watch = page.watch!
  const groups = offerGroups(watch)
  return (
    <Section title={TITLE_PAGE.watch}>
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
function Cast({ page, television }: { page: TitlePage; television: boolean }) {
  const cast = page.about.cast
  if (!cast?.length) return null
  return (
    <Section title={TITLE_PAGE.cast}>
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

/** Its rating and the IMDb's votes, beside the header's facts. */
function About({ page }: { page: TitlePage }) {
  const { ageRating, votes } = page.about
  const facts = [ageRating && TITLE_PAGE.rating(ageRating), votes].filter(
    Boolean,
  )
  if (!facts.length) return null
  return <Text className={quiet}>{facts.join(' · ')}</Text>
}

function Ficha({ page }: { page: TitlePage }) {
  return page.about.ficha ? (
    <Section title={TITLE_PAGE.ficha}>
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
