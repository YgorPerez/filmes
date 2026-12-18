// The title page's sections on the phone and the TV (#2153): what the web's
// `/filme` shows beside its header, read from the same view model
// (title-page.ts). The header, the play button and the episodes stay in
// index.tsx, the host's own. On the TV each row is focusable in D-pad
// order: the actions, Onde assistir, Por quê, the cast, the related films.

import { type ReactNode, useEffect, useState } from 'react'
import { Image, Linking, ScrollView, Text, View } from 'react-native'
import { Choice, label, link } from './access'
import { TitleCard as Poster } from './cinema'
import type { TitleCard } from './title-card.ts'
import {
  TITLE_PAGE,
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
  title(person: string, film: string): Promise<TitlePage>
  titleAction(
    person: string,
    film: string,
    action: TitleAction,
  ): Promise<TitleActionDone>
}

/** The page's sections under the header, for the profile `person`;
 * nothing until it comes, and nothing when it cannot (the header and the
 * play button still work). */
export function TitleSections({
  person,
  film,
  client,
  television,
  open,
}: {
  person: string
  film: string
  client: TitleClient
  television: boolean
  /** Opens a related title's page. */
  open: (card: TitleCard) => void
}) {
  // Keyed by the title it is of: a page read for another one never shows.
  const key = person + ' ' + film
  const [shown, setShown] = useState<{
    key: string
    page: TitlePage
    notice?: string
  }>()
  useEffect(() => {
    void client.title(person, film).then(
      (page) => setShown({ key: person + ' ' + film, page }),
      () => undefined,
    )
  }, [client, person, film])
  if (shown?.key !== key) return null
  const { page, notice } = shown
  const run = (action: TitleAction) =>
    client.titleAction(person, film, action).then(
      (done) => setShown({ key, page: done.page, notice: done.notice }),
      () => setShown({ key, page, notice: TITLE_PAGE.failed }),
    )
  return (
    <View style={{ gap: 24 }}>
      <About page={page} />
      {page.you && <Actions you={page.you} run={run} notice={notice} />}
      {page.watch && <Watch page={page} television={television} />}
      {page.you && <Why you={page.you} television={television} />}
      {page.friends && page.friends.friends.length > 0 && (
        <Friends page={page} />
      )}
      <Cast page={page} television={television} />
      {page.about.related?.map((group) => (
        <Section key={group.heading} title={group.heading}>
          <ScrollView horizontal contentContainerStyle={{ gap: 12 }}>
            {group.films.map((card) => (
              <Choice key={card.id} card onPress={() => open(card)}>
                <View style={{ width: television ? 150 : 110 }}>
                  <Poster film={card} tv={television} />
                </View>
              </Choice>
            ))}
          </ScrollView>
        </Section>
      ))}
      <Social page={page} />
      <Lines title={TITLE_PAGE.distinctions} lines={page.about.distinctions} />
      <Lines title={TITLE_PAGE.critics} lines={page.about.critics} />
      {page.about.ficha && (
        <Section title={TITLE_PAGE.ficha}>
          {page.about.ficha.map((row) => (
            <Text key={row.label} className={text}>
              <Text className="font-strong text-fg-2">{row.label}: </Text>
              {row.value}
            </Text>
          ))}
        </Section>
      )}
      {!television && <Links page={page} />}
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
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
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
    <View style={{ gap: 8 }}>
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

const actionLabel = (action: TitleAction) =>
  action.kind === 'unveto'
    ? TITLE_PAGE.actions.unveto(action.text)
    : TITLE_PAGE.actions[action.kind]

/** Quero ver or Tirar da lista, Nunca mais or Tirar o Veto, what the last
 * one did, and her facts on the title. */
function Actions({
  you,
  run,
  notice,
}: {
  you: TitleYou
  run: (action: TitleAction) => Promise<void>
  notice?: string
}) {
  const [busy, setBusy] = useState(false)
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {you.actions.map((action) => (
          <Choice
            key={action.kind + ('id' in action ? action.id : '')}
            onPress={() => {
              if (busy) return
              setBusy(true)
              void run(action).finally(() => setBusy(false))
            }}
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
        <View key={group.label} style={{ gap: 6 }}>
          <Text className={small}>{group.label}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            {group.offers.map((offer) => (
              <View
                key={offer.id}
                accessible
                accessibilityLabel={offer.name}
                focusable={television}
                style={{ alignItems: 'center', gap: 4, width: 72 }}
              >
                {offer.logo && (
                  <Image
                    source={{ uri: offer.logo }}
                    style={{ width: 48, height: 48, borderRadius: 10 }}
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
      {you.predicted && <Text className={quiet}>{you.predicted.caption}</Text>}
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
          style={{ flexDirection: 'row', gap: 8 }}
        >
          <Text className={line.against ? 'text-body-m text-brand-ink' : text}>
            {line.against ? '−' : '+'}
          </Text>
          <Text className={text} style={{ flexShrink: 1 }}>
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
        <View key={entry.id} style={{ gap: 2 }}>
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
      <ScrollView horizontal contentContainerStyle={{ gap: 16 }}>
        {cast.map((member) => (
          <View
            key={member.id ?? member.name}
            focusable={television}
            accessible
            style={{ width: 96, alignItems: 'center', gap: 4 }}
          >
            {member.photo ? (
              <Image
                source={{ uri: member.photo }}
                style={{ width: 64, height: 64, borderRadius: 32 }}
              />
            ) : (
              <View
                className="bg-sunken"
                style={{ width: 64, height: 64, borderRadius: 32 }}
              />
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
