import { leaveHousehold, type HouseholdEdits } from './edit-feedback'
import type { Leaving } from './household-link-flow'
import { APP_INVITE_WORDS, INVITE_WORDS as WORDS } from './household-page'
import { ask, type Question } from './question'

// Before the link of another Casa takes this device out of its own (#3206).

/** Nobody's profile is open: the warning is for anyone, and names no one. */
export const leaveQuestion = (
  television: boolean,
  leave: () => void,
): Question => ({
  title: APP_INVITE_WORDS.leavesAnyone.title,
  text: APP_INVITE_WORDS.leavesAnyone.text(television),
  cancel: WORDS.notNow,
  answers: [{ text: WORDS.enter, danger: true, onPress: leave }],
})

export function leaveByLink(
  leaving: Leaving,
  television: boolean,
  network: HouseholdEdits,
  leave: () => void,
) {
  if (leaving === 'wait') return
  if (leaving === 'anyone') ask(leaveQuestion(television, leave))
  else leaveHousehold(leaving.person, network, leave)
}
