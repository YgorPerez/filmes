// Resenhas (#3832, spec #3810), on the page of a film and of a series: what was written of it in the Finder, as the
// site's page has it (frontend/src/ui/title-writeups.tsx). The first few come with the page and the rest when asked, a
// page at a time. On the phone the author opens her Perfil, and the heart and the balloon answer; a profile without a
// Conta, and the TV, read them alone.

import { useState, type ComponentProps } from 'react'
import { Text, View } from 'react-native'
import { Choice, label, link } from './access'
import { shortDate } from './dates'
import { excerpt } from './excerpt'
import { FEED_ITEM } from './feed-words'
import { READING, ReadingRow, SectionTitle } from './page-parts'
import type { PersonalClient } from './personal'
import { Busy, Failed, HeartLine, type SocialRoute } from './social-parts'
import { Stars } from './star-scale'
import {
  TITLE_PAGE,
  type TitleWriteupsView,
  type TitleWriteupView,
} from './title-page'
import { type Unfolded } from './use-unfolded'
import { shownWriteups, withPage, type WriteupsRead } from './writeup-pages'

const text = 'text-body-m text-fg'
const small = 'text-caption text-fg-2'

/** Who reads them, and where a tap on one goes; the TV has no such page. */
export type WriteupsReader = {
  account: Pick<PersonalClient, 'titleWriteups' | 'act'>
  go?: (route: SocialRoute) => void
}

/** The ones in sight, which the page keeps: Sobre may go while another tab
 * is open (#3471). */
export function useTitleWriteups(
  id: string,
  first: TitleWriteupsView | undefined,
  { account }: WriteupsReader,
) {
  const [read, setRead] = useState<WriteupsRead>()
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed'>('idle')
  if (!first) return
  const { cursor, ...shown } = shownWriteups(first, read)
  const more = () => {
    setStatus('busy')
    account.titleWriteups(id, cursor).then(
      (page) => {
        setRead(withPage(first, shown.items, page))
        setStatus('idle')
      },
      // The request reports why; here she asks again.
      () => setStatus('failed'),
    )
  }
  const { total, canReact } = first
  return { ...shown, total, canReact, status, more }
}

export function TitleWriteups({
  read: { items, total, canReact, opened, hasMore, status, more },
  reader,
  television,
  unfolded,
}: {
  read: NonNullable<ReturnType<typeof useTitleWriteups>>
  reader: WriteupsReader
  television: boolean
  unfolded: Unfolded
}) {
  // The button goes with its press: the remote stands on the first one it
  // brought.
  const [landing, land] = useState<number>()
  const { title, all } = TITLE_PAGE.writeups
  return (
    <View className="gap-2">
      <SectionTitle>{title}</SectionTitle>
      {items.map((item, i) => (
        <Writeup
          key={item.target}
          item={item}
          account={reader.account}
          go={canReact ? reader.go : undefined}
          television={television}
          landing={i === landing}
          unfolded={unfolded}
        />
      ))}
      {status === 'busy' && <Busy />}
      {status === 'failed' && <Failed>Não deu para trazer mais.</Failed>}
      {hasMore && status !== 'busy' && (
        <View className="flex-row">
          <Choice
            onPress={() => {
              land(items.length)
              more()
            }}
          >
            <Text className={label}>
              {opened ? 'Carregar mais' : all(total)}
            </Text>
          </Choice>
        </View>
      )}
    </View>
  )
}

function Writeup({
  item,
  account,
  go,
  television,
  landing,
  unfolded,
}: {
  item: TitleWriteupView
  account: WriteupsReader['account']
  go: WriteupsReader['go']
  television: boolean
  landing: boolean
  unfolded: Unfolded
}) {
  const { person, hidden, target } = item
  const { when, whole, of, by, profile } = TITLE_PAGE.writeups
  // Its button left with the press.
  const [pressed, press] = useState(false)
  const unfold = (name: string) => {
    unfolded.open(name)
    press(true)
  }
  const [spoiler, entire] = [`spoiler ${target}`, `inteira ${target}`]
  const folded = item.spoiler && !unfolded.has(spoiler)
  const start = excerpt(item.text)
  const cut = start !== item.text && !unfolded.has(entire)
  const name = <Text className="text-title-s text-fg">{person.name}</Text>
  const said = (
    <>
      <Text className={small}>{when(item)}</Text>
      {item.rating !== null && (
        <Stars rating={item.rating} className="text-body-m" size={14} />
      )}
      {!folded && <Text className={text}>{cut ? start : item.text}</Text>}
    </>
  )
  const nav: ComponentProps<typeof HeartLine>['nav'] = {
    account,
    paired: !go,
    go: go ?? (() => undefined),
  }
  return (
    <View className="gap-1">
      {hidden && (
        <Text className={small}>
          {FEED_ITEM.hidden(shortDate(hidden.on), hidden.reason)}
        </Text>
      )}
      {go && (
        <View className="flex-row">
          <Choice
            quiet
            accessibilityLabel={profile(person.name)}
            onPress={() => go({ kind: 'profile', handle: person.handle })}
          >
            {name}
          </Choice>
        </View>
      )}
      <ReadingRow
        television={television}
        preferred={landing || pressed}
        className={`mx-[-3px] gap-0.5 ${READING}`}
      >
        {!go && name}
        {said}
      </ReadingRow>
      {(folded || cut) && (
        <View className="flex-row">
          {folded ? (
            <Choice quiet onPress={() => unfold(spoiler)}>
              <Text className={link}>Mostrar spoiler</Text>
            </Choice>
          ) : (
            <Choice
              quiet
              accessibilityLabel={of(whole, person.name)}
              onPress={() => unfold(entire)}
            >
              <Text className={link}>{whole}</Text>
            </Choice>
          )}
        </View>
      )}
      <HeartLine
        nav={nav}
        target={target}
        title={by(person.name)}
        counts={item.counts}
      />
    </View>
  )
}
