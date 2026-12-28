// Resenhas do Finder (#3832, spec #3810), on the page of a film and of a series: what was written of it in the Finder,
// as the site's page has it (frontend/src/ui/title-writeups.tsx). The first few come with the page, as a rail of cards
// (#4536), and each opens whole in a sheet; "Ver tudo" has all of them, a page at a time. In the sheet the author opens
// her Perfil, and the heart and the balloon answer; a profile without a Conta reads them alone.

import { personColors } from '@filmes/engine/person-colors'
import { useEffect, useEffectEvent, useState, type ComponentProps } from 'react'
import { Text, View } from 'react-native'
import { Choice, label, link, ProfileAvatar } from './access'
import { readFailed } from './failure-report'
import { READING, ReadingRow } from './page-parts'
import type { PersonalClient } from './personal'
import { PreviewSection, PreviewSheet } from './preview-section'
import { withHeart, writeupCard } from './review-card'
import { FACE, ReviewCard, ReviewText, useReviewCard } from './review-view'
import { Busy, Failed, HeartLine, type SocialRoute } from './social-parts'
import { StarRow } from './star-scale'
import {
  APP_TITLE_PAGE,
  TITLE_PAGE,
  type TitleWriteupsView,
  type TitleWriteupView,
} from './title-page'
import { shownWriteups, withPage, type WriteupsRead } from './writeup-pages'

const small = 'text-caption text-fg-2'
const WORDS = TITLE_PAGE.writeups

/** Who reads them, and where a tap on one goes. */
export type WriteupsReader = {
  account: Pick<PersonalClient, 'titleWriteups' | 'act'>
  /** Where the Avatars are. */
  origin: string
  go?: (route: SocialRoute) => void
}

/** The ones she asked for and the hearts she gave, which the page keeps: Sobre
 * may go while another tab is open (#3471). */
export function useTitleWriteups(
  id: string,
  first: TitleWriteupsView | undefined,
  { account }: WriteupsReader,
) {
  const [read, setRead] = useState<WriteupsRead>()
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed'>('idle')
  const [hearts, setHearts] = useState<Readonly<Record<string, boolean>>>({})
  if (!first) return
  const { cursor, ...shown } = shownWriteups(first, read)
  const more = () => {
    setStatus('busy')
    account
      .titleWriteups(id, cursor)
      .catch(readFailed)
      .then(
        (page) => {
          setRead(withPage(first, shown.items, page))
          setStatus('idle')
        },
        // `readFailed` said why; here she asks again.
        () => setStatus('failed'),
      )
  }
  return {
    ...shown,
    first,
    status,
    more,
    countsOf: ({ counts, target }: TitleWriteupView) =>
      withHeart(counts, hearts[target]),
    heart: (target: string, given: boolean) =>
      setHearts((now) => ({ ...now, [target]: given })),
  }
}

type Read = NonNullable<ReturnType<typeof useTitleWriteups>>

/** What a whole one needs, in either sheet. */
type Sheet = { read: Read; reader: WriteupsReader; television: boolean }

export function TitleWriteups({ read, reader, television }: Sheet) {
  const { items, total } = read.first
  // The one of the sheet stays while the sheet closes.
  const [target, choose] = useState<string>()
  const [open, setOpen] = useState(false)
  const chosen = items.find((item) => item.target === target)
  const sheet = { read, reader, television }
  return (
    <PreviewSection
      name="writeups"
      words={WORDS}
      read={items}
      card={useReviewCard()}
      television={television}
      sheet={
        total > items.length ? () => <AllWriteups {...sheet} /> : undefined
      }
      below={() =>
        chosen && (
          <PreviewSheet
            title={WORDS.by(chosen.person.name)}
            open={open}
            close={() => setOpen(false)}
            television={television}
          >
            <Writeup item={chosen} {...sheet} />
          </PreviewSheet>
        )
      }
    >
      {() =>
        items.map((item) => (
          <ReviewCard
            key={item.target}
            review={writeupCard(item)}
            face={<Face person={item.person} origin={reader.origin} />}
            onPress={() => {
              choose(item.target)
              setOpen(true)
            }}
          />
        ))
      }
    </PreviewSection>
  )
}

/** All of them, in the sheet of "Ver tudo", which asks for the ones the page
 * did not bring. A Spoiler has a lock of its own here. */
function AllWriteups(sheet: Sheet) {
  const { items, opened, hasMore, status, more, first } = sheet.read
  // The button goes with its press: the remote stands on the first one it
  // brought.
  const [landing, land] = useState<number>()
  const start = useEffectEvent(() => {
    if (!opened && status !== 'busy') more()
  })
  useEffect(() => start(), [])
  return (
    <>
      {items.map((item, at) => (
        <View
          key={item.target}
          className={at ? 'border-t border-line pt-3' : undefined}
        >
          <Writeup
            item={item}
            covered={item.spoiler}
            landing={at === landing}
            {...sheet}
          />
        </View>
      ))}
      {status === 'busy' && <Busy />}
      {status === 'failed' && <Failed>{WORDS.failed}</Failed>}
      {hasMore && status !== 'busy' && (
        <View className="flex-row">
          <Choice
            onPress={() => {
              land(items.length)
              more()
            }}
          >
            <Text className={label}>
              {opened ? WORDS.more : WORDS.all(first.total)}
            </Text>
          </Choice>
        </View>
      )}
    </>
  )
}

const Face = ({
  person: { handle, name, avatar },
  origin,
}: {
  person: TitleWriteupView['person']
  origin: string
}) => (
  <ProfileAvatar
    profile={{
      name,
      avatar: {
        initial: name.slice(0, 1).toUpperCase(),
        color: personColors([handle]).get(handle),
        ...(avatar && { id: avatar }),
      },
    }}
    size={FACE}
    origin={origin}
  />
)

/** The text by paragraphs, each with where it starts: on the TV each is a
 * stop, so that the remote scrolls it. */
const paragraphs = (text: string) =>
  [...text.matchAll(/\S(?:(?!\n\s*\n)[^])*/g)].map((found) => ({
    at: found.index,
    text: found[0],
  }))

/** A whole one, in a sheet. */
function Writeup({
  item,
  covered = false,
  landing = false,
  read,
  reader,
  television,
}: Sheet & {
  item: TitleWriteupView
  /** A Spoiler that no tap opened yet. */
  covered?: boolean
  /** The remote stands here once it comes. */
  landing?: boolean
}) {
  const { person, rating, target } = item
  const [uncovered, uncover] = useState(false)
  const { day, notice, dir } = writeupCard(item)
  const go = read.first.canReact ? reader.go : undefined
  const name = <Text className="text-title-s text-fg">{person.name}</Text>
  const face = <Face person={person} origin={reader.origin} />
  const nav: ComponentProps<typeof HeartLine>['nav'] = {
    account: reader.account,
    readOnly: !go,
    go: go ?? (() => undefined),
  }
  const hides = covered && !uncovered
  return (
    <View className="gap-2">
      {notice && <Text className={small}>{notice}</Text>}
      {go ? (
        <View className="flex-row items-center gap-2.5">
          {face}
          <View className="flex-1 items-start">
            <Choice
              quiet
              preferred={landing}
              accessibilityLabel={APP_TITLE_PAGE.writeups.profile(person.name)}
              onPress={() => go({ kind: 'profile', handle: person.handle })}
            >
              {name}
            </Choice>
            <Text className={small}>{day}</Text>
          </View>
        </View>
      ) : (
        <ReadingRow
          television={television}
          preferred={landing}
          className="mx-[-3px] flex-row items-center gap-2.5"
        >
          {face}
          <View className="flex-1">
            {name}
            <Text className={small}>{day}</Text>
          </View>
        </ReadingRow>
      )}
      {rating !== null && <StarRow rating={rating} />}
      {hides ? (
        <View className="flex-row">
          <Choice quiet onPress={() => uncover(true)}>
            <Text className={link}>{TITLE_PAGE.showSpoiler}</Text>
          </Choice>
        </View>
      ) : (
        <View>
          {paragraphs(item.text).map(({ at, text }, i) => (
            <ReadingRow
              key={at}
              television={television}
              // Its button left with the press.
              preferred={uncovered && i === 0}
              className={`mx-[-3px] ${READING}`}
            >
              <ReviewText dir={dir}>{text}</ReviewText>
            </ReadingRow>
          ))}
        </View>
      )}
      <HeartLine
        nav={nav}
        target={target}
        title={WORDS.by(person.name)}
        counts={read.countsOf(item)}
        given={(hearted) => read.heart(target, hearted)}
      />
    </View>
  )
}
