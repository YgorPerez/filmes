import { useEffect, useState, type ReactNode } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Choice, label } from './access'
import { TitleCard as Poster, body, heading, alert } from './cinema'
import type { TitleCard } from './title-card'
import {
  TITLE_WORDS,
  type TitleAction,
  type TitlePage,
  type TitleViewer,
} from './title-page'

// The title page on the phone and the TV (#2153): what the web's `/filme`
// shows, from the same view model (`titulo`), under the poster and the play
// button. The TV draws the same sections; each action and each related film
// is a focusable choice, row after row for the D-pad.

type Answer = { page: TitlePage; message: string; refused?: true }

type Props = {
  film: string
  person: string
  tv: boolean
  load: (person: string, film: string) => Promise<TitlePage>
  act: (person: string, film: string, action: TitleAction) => Promise<Answer>
  /** Opens another title's page: a film of its series or collection. */
  open: (card: TitleCard) => void
}

const gap = { gap: 8 }
const row = { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } as const

/** The sections of the title page for `person`, read when the title opens:
 * the host keys it by the title and the Pessoa, so each starts afresh. */
export function TitleDetails({ film, person, tv, load, act, open }: Props) {
  const [page, setPage] = useState<TitlePage | 'failed' | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    load(person, film).then(
      (read) => live && setPage(read),
      () => live && setPage('failed'),
    )
    return () => {
      live = false
    }
  }, [film, person, load])
  if (page === null) return null
  if (page === 'failed') return null
  const run = (action: TitleAction) =>
    act(person, film, action).then(
      (done) => {
        setPage(done.page)
        setMessage(done.message)
      },
      () => setMessage(TITLE_WORDS.failed),
    )
  return (
    <View style={{ gap: 24 }}>
      {page.ageRating && (
        <Text accessibilityLabel={page.ageRating.label} className={body}>
          {page.ageRating.foreign
            ? page.ageRating.text
            : 'Classificação ' + page.ageRating.text}
        </Text>
      )}
      {page.you && <YourPart you={page.you} run={run} />}
      {message && (
        <Text accessibilityLiveRegion="polite" className={alert}>
          {message}
        </Text>
      )}
      {page.you && <Why you={page.you} />}
      <Watch page={page} />
      <Related page={page} tv={tv} open={open} />
      <Friends page={page} />
      <People page={page} />
      <Lines title={TITLE_WORDS.distinctions} lines={page.distinctions} />
      <Lines title={TITLE_WORDS.critics} lines={page.critics} />
      {page.lists && (
        <Lines
          title={page.lists.heading}
          lines={page.lists.items.map((list) => `${list.title}, ${list.owner}`)}
        />
      )}
    </View>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={gap}>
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
        <Text key={line} className={body}>
          {line}
        </Text>
      ))}
    </Section>
  )
}

/** Quero ver, her Nota from 1 to 10 and Nunca mais, each a choice. */
function YourPart({
  you,
  run,
}: {
  you: TitleViewer
  run: (action: TitleAction) => void
}) {
  const vetoes = you.vetoes ?? []
  return (
    <View style={gap}>
      <View style={row}>
        {you.want !== 'imported' && (
          <Choice
            selected={you.want === 'own'}
            onPress={() =>
              run({ action: you.want ? 'tirar-da-lista' : 'quero-ver' })
            }
          >
            <Text className={label}>
              {you.want ? TITLE_WORDS.unwant : TITLE_WORDS.want}
            </Text>
          </Choice>
        )}
        {vetoes.length === 0 ? (
          <Choice onPress={() => run({ action: 'vetar' })}>
            <Text className={label}>{TITLE_WORDS.veto}</Text>
          </Choice>
        ) : (
          vetoes.map((veto) => (
            <Choice
              key={veto.id}
              onPress={() => run({ action: 'remover-veto', id: veto.id })}
            >
              <Text className={label}>{TITLE_WORDS.unveto(veto.text)}</Text>
            </Choice>
          ))
        )}
      </View>
      <Rating you={you} run={run} />
    </View>
  )
}

function Rating({
  you,
  run,
}: {
  you: TitleViewer
  run: (action: TitleAction) => void
}) {
  const replaces = you.rating?.id
  return (
    <View style={gap}>
      <Text className={body}>{TITLE_WORDS.rate}</Text>
      <View style={row}>
        {Array.from({ length: 10 }, (_, i) => (
          <Choice
            key={i}
            accessibilityLabel={'Nota ' + (i + 1)}
            selected={you.rating?.value === i + 1}
            onPress={() =>
              run({
                action: 'nota',
                rating: String(i + 1),
                ...(replaces && { replaces }),
              })
            }
          >
            <Text className={label}>{i + 1}</Text>
          </Choice>
        ))}
      </View>
    </View>
  )
}

/** "Por que", her Nota prevista with "Como chegamos nisso" one choice away. */
function Why({ you }: { you: TitleViewer }) {
  const [explained, setExplained] = useState(false)
  const { predicted, why } = you
  return (
    <Section title={why.title}>
      {predicted && <Text className={body}>{predicted.caption}</Text>}
      {predicted && predicted.breakdown.length > 0 && (
        <Choice
          quiet
          selected={explained}
          onPress={() => setExplained(!explained)}
        >
          <Text className={label}>{TITLE_WORDS.breakdown}</Text>
        </Choice>
      )}
      {explained &&
        predicted?.breakdown.map((line) => (
          <Text key={line} className={body}>
            {line}
          </Text>
        ))}
      {why.lines.length === 0 && (
        <Text className={body}>{TITLE_WORDS.withoutFact}</Text>
      )}
      {why.lines.map((line) => (
        <Text key={line.text} className={line.against ? alert : body}>
          {line.text}
        </Text>
      ))}
    </Section>
  )
}

function Watch({ page }: { page: TitlePage }) {
  const { watch } = page
  if (!watch) return null
  return (
    <Section title={TITLE_WORDS.watch}>
      {watch.groups.length === 0 && (
        <Text className={body}>{TITLE_WORDS.noOffer}</Text>
      )}
      {watch.groups.map((group) => (
        <Text key={group.label} className={body}>
          {group.label}: {group.offers.map((offer) => offer.name).join(', ')}
        </Text>
      ))}
      <Text className={body}>
        {[watch.checked, TITLE_WORDS.watchSource].filter(Boolean).join(' · ')}
      </Text>
    </Section>
  )
}

/** The films of its series and collection, a row of posters. */
function Related({
  page,
  tv,
  open,
}: {
  page: TitlePage
  tv: boolean
  open: (card: TitleCard) => void
}) {
  return page.related?.map((group) => (
    <Section key={group.heading} title={group.heading}>
      <ScrollView horizontal contentContainerStyle={{ gap: 12 }}>
        {group.films.map((card) => (
          <Choice
            key={card.id}
            card
            width={tv ? 160 : 120}
            accessibilityLabel={card.title}
            onPress={() => open(card)}
          >
            <Poster film={card} tv={tv} />
          </Choice>
        ))}
      </ScrollView>
    </Section>
  ))
}

function Friends({ page }: { page: TitlePage }) {
  const { friends } = page
  if (!friends) return null
  return (
    <Section title={TITLE_WORDS.friends}>
      {friends.items.length === 0 && (
        <Text className={body}>{TITLE_WORDS.noFriends}</Text>
      )}
      {friends.items.map((friend) => (
        <View key={friend.handle + friend.line} style={{ gap: 2 }}>
          <Text className={label}>
            {[friend.line, friend.rating && friend.rating + '/10']
              .filter(Boolean)
              .join(' · ')}
          </Text>
          {friend.excerpt && !friend.spoiler && (
            <Text className={body}>{friend.excerpt}</Text>
          )}
        </View>
      ))}
      {friends.average && <Text className={body}>{friends.average}</Text>}
    </Section>
  )
}

/** The cast, each with her character, and the crew by role. */
function People({ page }: { page: TitlePage }) {
  return (
    <>
      <Lines
        title={TITLE_WORDS.cast}
        lines={page.cast?.map((member) =>
          [member.name, member.character].filter(Boolean).join(' · '),
        )}
      />
      <Lines
        title={TITLE_WORDS.crew}
        lines={page.crew?.map(
          (role) => `${role.label}: ${role.names.join(', ')}`,
        )}
      />
    </>
  )
}
