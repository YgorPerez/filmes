// Pausado and Larguei on the phone and the TV (#4230): the two buttons of a
// série's sheet, a card's (card-menu.tsx) and its page's (title-actions.tsx),
// and what the foot of the screen says once the sheet is gone. The words are
// the site's (show-state.ts).
import { View } from 'react-native'
import { announce, announceTrouble } from './announce'
import type { CardMarks, Stated } from './card-marks'
import { CARD_MENU } from './card-menu-words'
import type { Spot } from './question'
import { showStateChoices, showStateNotice, type ShowState } from './show-state'
import { Button } from './ui/button'
import { Text } from './ui/text'

/** Side by side: the one that is on takes itself off. */
export function ShowStates({
  now,
  preferred = false,
  choose,
}: {
  now: ShowState | null
  /** The TV's remote starts here: on the one that is on, or on the first. */
  preferred?: boolean
  choose: (state: ShowState | null) => void
}) {
  return (
    <View className="flex-row gap-3">
      {showStateChoices(now).map(({ state, label, on }) => (
        <Button
          key={state}
          focusable
          selected={on}
          hasTVPreferredFocus={preferred && state === (now ?? 'paused')}
          accessibilityState={{ selected: on }}
          className="flex-1"
          onPress={() => choose(on ? null : state)}
        >
          <Text className="text-center">{(on ? '✓ ' : '') + label}</Text>
        </Button>
      ))}
    </View>
  )
}

/** What Continuar assistindo does when a card leaves it. */
export type AsideRow = {
  /** Where the TV's remote goes once Desfazer is gone: to the card that took
   * the place of the one that left. */
  back: Spot
  /** Desfazer brings the card back. */
  undone: () => void
}

/** Says that the série is `state` from a sheet that closes: the app shows it
 * at once, and the foot of the screen has Desfazer, or what went wrong. */
export function sayAside({
  marks,
  film,
  state,
  before,
  back,
  undone,
  saved,
}: {
  marks: Pick<CardMarks, 'putAside'>
  film: Stated & { title: string }
  state: ShowState | null
  /** What it was, which Desfazer sets again. */
  before: ShowState | null
  back?: Spot | null
  undone?: () => void
  /** The server has it. */
  saved?: () => void
}) {
  const put = (next: ShowState | null, now: ShowState | null) =>
    void marks.putAside(film, next, now).then((told) => {
      announceTrouble(film.title, told, back)
      if (!told.retry) saved?.()
    })
  put(state, before)
  announce({
    text: showStateNotice(state),
    back,
    // To take it off is its own undo: the same button sets it again.
    ...(state && {
      action: {
        label: CARD_MENU.undo,
        press: () => {
          undone?.()
          put(before, state)
        },
      },
    }),
  })
}
