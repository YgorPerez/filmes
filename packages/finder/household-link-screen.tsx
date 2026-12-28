// The page a Link da Casa opens in the app (#3206, spec #3166, D31), the
// site's `/entrar-na-casa`: whose Casa it is and one button. A window over any
// page, so the link has no route and no page to go back to.
import { useEffect, useState } from 'react'
import { Modal, View } from 'react-native'
import { Choice } from './access'
import {
  householdLinkFlow,
  linkFocus,
  type LinkStep,
} from './household-link-flow'
import { APP_INVITE_WORDS, INVITE_WORDS as WORDS } from './household-page'
import { listenHouseholdLinks } from './incoming-link'
import { PageTitle } from './page-parts'
import { Failed } from './social-parts'
import { TV_GUIDE } from './tv-guide'
import { Text } from './ui/text'
import { BarRoom } from './viewport-root'

/** The link that opened the app, and the one Ler QR read (`follow`). */
export function useHouseholdLink(
  ask: Parameters<typeof householdLinkFlow>[0]['ask'],
  television: boolean,
) {
  const [step, show] = useState<LinkStep | null>(null)
  const [flow] = useState(() => householdLinkFlow({ ask, show, television }))
  useEffect(() => listenHouseholdLinks((link) => void flow.open(link)), [flow])
  return {
    step,
    follow: (link: string) => void flow.open(link),
    again: () => void flow.again(),
    enter: () => flow.enter(),
    close: () => flow.close(),
  }
}

export function HouseholdLinkScreen({
  step,
  television,
  waiting = false,
  enter,
  again,
  guide,
  close,
}: {
  step: LinkStep
  television: boolean
  /** It cannot leave the Casa it is in yet: her profile is still opening. */
  waiting?: boolean
  enter: () => void
  again: () => void
  /** Opens the guide of the TVs. */
  guide: () => void
  close: () => void
}) {
  return (
    <Modal visible onRequestClose={close}>
      <BarRoom className="bg-canvas">
        <View
          accessibilityState={{ busy: step.step === 'reading' }}
          className={
            television
              ? 'w-full max-w-[680px] flex-1 justify-center gap-4 self-center'
              : 'flex-1 justify-center gap-4 px-4.5'
          }
        >
          <Step
            step={step}
            television={television}
            waiting={waiting}
            enter={enter}
            again={again}
            guide={guide}
            close={close}
          />
        </View>
      </BarRoom>
    </Modal>
  )
}

function Step({
  step,
  television,
  waiting,
  enter,
  again,
  guide,
  close,
}: Parameters<typeof HouseholdLinkScreen>[0]) {
  if (step.step === 'reading')
    return (
      <>
        <View className="h-9 w-3/4 rounded-sm bg-sunken" />
        <View className="h-12 rounded-md bg-sunken" />
      </>
    )
  if (step.step === 'refused') {
    const { why } = step
    return why === 'closed' ? (
      <>
        <PageTitle alert>{WORDS.closedTitle}</PageTitle>
        <Text className="text-body-l text-fg-2">{WORDS.closed}</Text>
        <Choice preferred onPress={close}>
          <Text>{WORDS.home}</Text>
        </Choice>
      </>
    ) : (
      <>
        <PageTitle>{WORDS.enter}</PageTitle>
        <Failed>{WORDS[why]}</Failed>
        <Choice primary preferred onPress={again}>
          <Text>{WORDS.retry}</Text>
        </Choice>
        <Choice quiet onPress={close}>
          <Text>{WORDS.notNow}</Text>
        </Choice>
      </>
    )
  }
  if (step.step === 'joined')
    return (
      <>
        <PageTitle>{WORDS.tvTitle}</PageTitle>
        <Text className="text-body-l text-fg-2">{WORDS.tvLead}</Text>
        <Choice primary preferred onPress={guide}>
          <Text>{TV_GUIDE.open}</Text>
        </Choice>
        <Choice quiet onPress={close}>
          <Text>{WORDS.notNow}</Text>
        </Choice>
      </>
    )
  const { name, here, leaves, busy } = step
  const focus = linkFocus(step)
  if (here)
    return (
      <>
        <PageTitle>{name}</PageTitle>
        <Text className="text-body-l text-fg-2">{WORDS.here}</Text>
        <Choice primary preferred onPress={close}>
          <Text>{WORDS.home}</Text>
        </Choice>
      </>
    )
  return (
    <>
      <PageTitle>{WORDS.title(name)}</PageTitle>
      <Text className="text-body-l text-fg-2">{WORDS.lead}</Text>
      {leaves && (
        <Text className="text-body-l">
          {APP_INVITE_WORDS.leavesDevice(television)}
        </Text>
      )}
      <Choice
        primary
        preferred={focus.enter}
        onPress={enter}
        disabled={busy || waiting}
      >
        <Text>{WORDS.enter}</Text>
      </Choice>
      <Choice quiet preferred={focus.notNow} onPress={close}>
        <Text>{WORDS.notNow}</Text>
      </Choice>
    </>
  )
}
