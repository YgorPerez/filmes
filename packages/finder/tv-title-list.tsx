// What she does with a title on the TV (#3964): one vertical list under its
// words, a line for each action, so that Up and Down reach them all. A section
// (Por que, Sobre, Elenco, Parecidos) and Episódios open from their line, and
// Back comes to that line again. The phone's are `title-actions.tsx`.
import { Fragment, type ReactNode, useState } from 'react'
import { TVFocusGuideView, View } from 'react-native'
import { LineChoices } from './access'
import { TRY_AGAIN } from './announce'
import { CARD_MENU } from './card-menu-words'
import { Chevron, MarkGlyph, type MarkIcon } from './mark-glyph'
import { ReadingRow, SectionTitle } from './page-parts'
import { Stars, StarScale } from './star-scale'
import { starsLabel } from './stars'
import {
  isWant,
  ratingTitle,
  Undo,
  vetoesOf,
  type RareActions,
  type TitleActions,
} from './title-actions'
import {
  actionKeys,
  actionLabel,
  TV_SECTIONS,
  type TitleYou,
  type TvSection,
} from './title-page'
import { TRAILER_PLAY, TRAILER_SOUND } from './trailer'
import type { TrailerControls } from './tv-title-header'
import { Button } from './ui/button'
import { Text } from './ui/text'
import { useBroughtIn } from './use-landing'
import { usePageBack } from './use-page-back'

const quiet = 'text-body-m text-fg-2'

/** A line: its words after the room of an icon, and at the right what it
 * stands at, or the arrow of what it opens. */
function Line({
  icon,
  detail,
  aside,
  opens = false,
  on,
  busy,
  disabled,
  preferred,
  press,
  children,
}: {
  icon?: MarkIcon
  /** How it stands, in words, which its name says too. */
  detail?: string
  /** The same, drawn. */
  aside?: ReactNode
  /** It opens a section. */
  opens?: boolean
  on?: boolean
  busy?: boolean
  disabled?: boolean
  /** The remote comes to it. */
  preferred?: boolean
  press: () => void
  children: string
}) {
  return (
    <Button
      variant="quiet"
      focusable
      disabled={disabled}
      hasTVPreferredFocus={preferred}
      accessibilityLabel={[children, detail].filter(Boolean).join(', ')}
      accessibilityState={{ selected: on, busy, disabled }}
      onPress={press}
      className="m-[-3px] px-3.5"
    >
      <View className="flex-row items-center gap-2.5">
        <View className="w-5">{icon && <MarkGlyph icon={icon} />}</View>
        <Text className="flex-1">{children}</Text>
        {aside ?? (!!detail && <Text className={quiet}>{detail}</Text>)}
        {opens && <Chevron to="right" />}
      </View>
    </Button>
  )
}

/** Her Nota: a line that turns into stars. Left and Right walk the halves, OK
 * keeps the one she is on, and Back leaves the Nota as it was. */
function RatingLine({
  title,
  rating,
  choose,
}: {
  title: string
  rating?: number
  choose: (rating: number) => void
}) {
  const [stars, open] = useState(false)
  // The line that comes back takes the remote from the stars.
  const [back, comeBack] = useState(false)
  const close = () => {
    open(false)
    comeBack(true)
  }
  usePageBack(stars, close)
  if (!stars)
    return (
      <Line
        preferred={back}
        detail={rating == null ? TV_LIST.unrated : starsLabel(rating)}
        aside={rating == null ? undefined : <Stars rating={rating} />}
        press={() => open(true)}
      >
        {title}
      </Line>
    )
  return (
    <TVFocusGuideView
      trapFocusUp
      trapFocusDown
      trapFocusLeft
      trapFocusRight
      style={{ paddingLeft: 11 }}
    >
      <StarScale
        rating={rating}
        title={null}
        ends={false}
        focus
        choose={(next) => {
          close()
          choose(next)
        }}
      />
    </TVFocusGuideView>
  )
}

/** The words of the list no other client has. */
const TV_LIST = {
  startOver: 'Começar do início',
  listed: 'Na lista',
  unlisted: 'Fora da lista',
  seen: 'Visto',
  unseen: 'Não visto',
  unrated: 'Sem nota',
} as const

/** What the site said of the last mark, and what she may do about it, under
 * the line she pressed. It comes into view: the line may be the last in
 * sight. */
function Said({
  notice,
  actions: { undoMs, undo, retry },
}: {
  notice?: string
  actions: TitleActions
}) {
  const brought = useBroughtIn()
  return (
    <View
      {...brought}
      collapsable={false}
      className="flex-row flex-wrap items-center gap-3 pl-11"
    >
      {!!notice && (
        <Text accessibilityLiveRegion="polite" className={quiet}>
          {notice}
        </Text>
      )}
      {!!undoMs && <Undo ms={undoMs} press={undo} />}
      {retry && (
        <Button focusable onPress={retry}>
          <Text>{TRY_AGAIN}</Text>
        </Button>
      )}
    </View>
  )
}

type MarksProps = {
  you: TitleYou
  /** A series: its Episódios are what a Casa logs. */
  show: boolean
  /** Who chooses. */
  name: string
  group: boolean
  registration?: ReactNode
  actions: TitleActions
  notice?: string
}

/** Minha lista, Já vi and Sua nota. A Casa of two or more logs the watch and
 * each one's Nota together (`registration`). */
function Marks({
  you,
  show,
  name,
  group,
  registration,
  actions,
  first,
  pressed,
  said,
}: MarksProps & {
  first: boolean
  pressed: (key: string) => void
  said: (key: string) => ReactNode
}) {
  const { busy } = actions
  const list = you.actions.find(isWant)
  const listed = list?.kind !== 'want'
  const seen = !!you.watched
  const together = group && !show
  return (
    <>
      <Line
        icon={listed ? 'check' : 'plus'}
        on={listed}
        detail={listed ? TV_LIST.listed : TV_LIST.unlisted}
        busy={busy}
        preferred={first}
        // An import put it there: it does not leave from here.
        disabled={!list}
        press={() => {
          pressed('list')
          if (list) actions.run(list)
        }}
      >
        {CARD_MENU.list}
      </Line>
      {said('list')}
      {together ? (
        registration
      ) : (
        <Line
          icon={seen ? 'check' : 'eye'}
          on={seen}
          detail={seen ? TV_LIST.seen : TV_LIST.unseen}
          busy={busy}
          disabled={seen && !!you.seenElsewhere}
          press={() => {
            pressed('seen')
            actions.see()
          }}
        >
          {CARD_MENU.seen}
        </Line>
      )}
      {said('seen')}
      {seen && !!you.seenElsewhere && (
        <Text className={quiet + ' pl-11'}>{you.seenElsewhere}</Text>
      )}
      {!together && (
        <RatingLine
          title={ratingTitle(you, group, name)}
          rating={you.rating}
          choose={(rating) => {
            pressed('rating')
            actions.rate(rating)
          }}
        />
      )}
      {said('rating')}
      {together && you.rating != null && (
        <View className="pl-11">
          <Stars rating={you.rating} lead={'Nota de ' + name + ' ·'} />
        </View>
      )}
    </>
  )
}

/** Right under Continuar (#3965), for what she stopped in the middle. */
export const StartOver = ({ press }: { press: () => void }) => (
  <Line press={press}>{TV_LIST.startOver}</Line>
)

const stay = () => undefined

/** How the host opens Episódios. */
export type EpisodesLine = {
  press: () => void
  /** Nothing plays: the page starts here. */
  preferred?: boolean
  detail?: string
}

export function TvTitleList({
  play,
  episodes,
  sections,
  left,
  open,
  marks,
  you,
  actions,
  rare,
  trailer,
}: {
  /** Assistir, or Continuar with `StartOver` under it; none where nothing
   * plays. */
  play: ReactNode
  episodes?: EpisodesLine
  sections: readonly TvSection[]
  /** The section she came back from: the remote goes to its line. */
  left?: TvSection
  open: (section: TvSection) => void
  /** None while the page is read, and for a visitor. */
  marks?: Omit<MarksProps, 'actions' | 'you'>
  you?: TitleYou
  actions: TitleActions
  /** What the host seldom offers. */
  rare: RareActions
  trailer: TrailerControls
}) {
  const [last, pressed] = useState<string>()
  const said = (key: string) =>
    last === key &&
    (!!marks?.notice || !!actions.undoMs || !!actions.retry) && (
      <Said notice={marks?.notice} actions={actions} />
    )
  const vetoes = vetoesOf(you)
  const keys = actionKeys(vetoes)
  return (
    <View testID="title-list" className="w-105 max-w-full gap-1">
      {play}
      {episodes && (
        <Line
          opens
          detail={episodes.detail}
          preferred={left ? left === 'episodes' : episodes.preferred}
          press={episodes.press}
        >
          {TV_SECTIONS.episodes}
        </Line>
      )}
      {you && marks && (
        <LineChoices value>
          <Marks
            {...marks}
            pressed={pressed}
            said={said}
            you={you}
            actions={actions}
            // A series with neither is asking a PIN, which has the remote.
            first={!play && !marks.show && !left}
          />
        </LineChoices>
      )}
      {sections
        .filter((section) => section !== 'episodes')
        .map((section) => (
          <Line
            key={section}
            opens
            preferred={left === section}
            press={() => open(section)}
          >
            {TV_SECTIONS[section]}
          </Line>
        ))}
      {trailer.stop && (
        <Line press={trailer.stop}>
          {trailer.stopped ? TRAILER_PLAY.on : TRAILER_PLAY.off}
        </Line>
      )}
      {trailer.sound && (
        <Line press={trailer.sound}>
          {trailer.loud ? TRAILER_SOUND.off : TRAILER_SOUND.on}
        </Line>
      )}
      <LineChoices value>{rare(false, stay)}</LineChoices>
      {vetoes.map((action, index) => {
        const key = keys[index]!
        return (
          <Fragment key={key}>
            <Line
              press={() => {
                pressed(key)
                actions.run(action)
              }}
            >
              {actionLabel(action)}
            </Line>
            {said(key)}
          </Fragment>
        )
      })}
    </View>
  )
}

/** The top of a section she opened, until the sections have two columns
 * (#3966). The remote starts on it, unless one of its Episódios takes it. */
export function TvSectionHead({
  title,
  section,
  lands,
}: {
  title: string
  section: TvSection
  lands: boolean
}) {
  // An Episódio that had the remote does not send it here.
  const [preferred] = useState(lands)
  return (
    <ReadingRow
      television
      preferred={preferred}
      accessibilityLabel={`${TV_SECTIONS[section]}, ${title}`}
      className="mx-[-8px] self-start px-[5px]"
    >
      <Text className={quiet}>{title}</Text>
      <SectionTitle>{TV_SECTIONS[section]}</SectionTitle>
    </ReadingRow>
  )
}
