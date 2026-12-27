import { HouseholdLinkScreen } from './household-link-screen'
import type { LinkStep } from './household-link-flow'
import { ENTER_WORDS } from './household-page'
import { leaveQuestion } from './household-leave'
import { HouseholdSharePage } from './household-share-page'
import { QuestionDialog } from './questions'
import { LINK } from './story-casa'
import { QR } from './story-qr'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { ORIGIN } from './story-you'

// The Link da Casa on the phone and the TV (#3206): the page it opens in the
// app, and the TV's QR of it, once a Dono confirmed on their own Conta.

export default {
  title: 'Screens/Entrar na Casa no app',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

const opened = (step: LinkStep, television = false, waiting = false) => ({
  ...(television ? tv : phone),
  render: () => (
    <HouseholdLinkScreen
      step={step}
      television={television}
      waiting={waiting}
      enter={press}
      again={press}
      guide={press}
      close={press}
    />
  ),
})
const casa: LinkStep = {
  step: 'invite',
  name: 'Casa Moreira',
  here: false,
  leaves: false,
  busy: false,
}

export const Phone = opened(casa)
export const TV = opened(casa, true)

/** The device is in another Casa. */
export const PhoneLeaves = opened({ ...casa, leaves: true })
export const TVLeaves = opened({ ...casa, leaves: true }, true)

/** The profile is still opening: what it changed is not known yet. */
export const PhoneWaiting = opened({ ...casa, leaves: true }, false, true)
export const TVWaiting = opened({ ...casa, leaves: true }, true, true)

/** From the picker, where anyone may have changed something. */
const anyone = (television: boolean) => ({
  ...(television ? tv : phone),
  render: () => (
    <QuestionDialog
      question={leaveQuestion(television, press)}
      television={television}
      close={press}
    />
  ),
})
export const PhoneLeavesPicker = anyone(false)
export const TVLeavesPicker = anyone(true)

/** The device is in this one. */
export const PhoneHere = opened({ ...casa, here: true })

/** Once in, on the phone alone (#4027). */
export const PhoneJoined = opened({ step: 'joined' })

export const PhoneReading = opened({ step: 'reading' })
export const PhoneClosed = opened({ step: 'refused', why: 'closed' })
export const PhoneFailed = opened({ step: 'refused', why: 'failed' })
export const TVBusy = opened({ step: 'refused', why: 'busy' }, true)

const CODE = 'EU-0123ABCDEF'
const share = (answer: () => Promise<typeof LINK>) => ({
  ...tv,
  render: () => (
    <ScreenFrame television>
      <HouseholdSharePage
        id="3f2a9c0d1e4b7f3a"
        code={CODE}
        person="ana"
        approval={{
          url: `${ORIGIN}/casas/casa-moreira?aparelho=3f2a9c0d1e4b7f3a&aprovar=${CODE}&perfil=ana#tvs`,
          qr: QR,
        }}
        share={answer}
        exit={press}
      />
    </ScreenFrame>
  ),
})

type Play = {
  canvas: {
    getByText: (text: string) => HTMLElement
    findByText: (text: string) => Promise<HTMLElement>
  }
  userEvent: { click: (element: HTMLElement) => Promise<void> }
}

/** Before she confirms on her Conta. */
export const TVAsking = share(async () => LINK)

export const TVLink = {
  ...TVAsking,
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(canvas.getByText('Já autorizei'))
    await canvas.findByText(ENTER_WORDS.linkLead(LINK.until))
  },
}

/** Já autorizei before she did. */
export const TVRefused = {
  ...share(async () => {
    throw new Error('refused')
  }),
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(canvas.getByText('Já autorizei'))
    await canvas.findByText(ENTER_WORDS.failed)
  },
}
