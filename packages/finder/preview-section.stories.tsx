import { useState } from 'react'
import { Text, useWindowDimensions, View } from 'react-native'
import { Choice, label } from './access'
import { receiveFailures } from './failure-report'
import { PreviewCard, PreviewReads, PreviewSection } from './preview-section'
import { PREVIEW, type PreviewWords } from './preview-words'
import { phone, tv, framed } from './story-rooms'
import { find, onTv, settles } from './story-press'
import { ScreenFrame } from './story-screen'

// The frame of a long section of a title's page (#4517), on the phone and the
// TV: the rail, "Ver tudo" and its sheet. It asks for its list once, near the
// screen, and is as tall before the list as after it. The TV's page has no
// such section yet: #4520, #4522 and #4523 bring them.

export default {
  title: 'Title page/PreviewSection (app)',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

/** The plain card's look: a name over a line about it. */
const TextCard = ({ name, detail }: { name: string; detail: string }) => (
  <View className="grow justify-between gap-1 rounded-md border border-line bg-raised p-3">
    <Text numberOfLines={2} className="text-title-s text-fg">
      {name}
    </Text>
    <Text numberOfLines={2} className="text-caption text-fg-2">
      {detail}
    </Text>
  </View>
)

/** Its size, with the two lines of each at her phone's font size. */
function useTextCard() {
  const { fontScale } = useWindowDimensions()
  return { width: 188, height: 40 + 84 * fontScale }
}

const PLACES = Array.from({ length: 12 }, (_, n) => `Lugar ${n + 1}`)
const WORDS = {
  title: 'Lugares',
  failed: 'Não deu para carregar os lugares.',
}
const LAST = 'Depois da seção'

type Ask = () => Promise<readonly string[]>

/** What the open story asks for, and how many times. */
let ask: Ask
let asked = 0
const read: Ask = () => {
  asked++
  return ask()
}
const answers = (next: Ask) => ({
  beforeEach: () => {
    ask = next
    asked = 0
  },
})

function Page({
  television,
  over = 0,
  words = WORDS,
  known,
}: {
  television: boolean
  words?: PreviewWords
  known?: readonly string[]
  /** The room over the section. */
  over?: number
}) {
  const [reads] = useState(() => new Map())
  const [shown, show] = useState(true)
  const [chosen, choose] = useState<string>()
  const card = useTextCard()
  return (
    <ScreenFrame television={television} tab="today">
      <PreviewReads value={reads}>
        <Choice onPress={() => show((now) => !now)}>
          <Text className={label}>Outra aba</Text>
        </Choice>
        <View style={{ height: over }} />
        {shown && (
          <PreviewSection
            name="places"
            words={words}
            read={read}
            known={known}
            card={card}
            television={television}
            sheet={(places) => (
              <Text className="text-body-m text-fg">{places.join(', ')}</Text>
            )}
            below={() =>
              chosen && (
                <Text className="text-body-m text-fg">Escolhido: {chosen}</Text>
              )
            }
          >
            {(places) =>
              places.map((place) => (
                <PreviewCard
                  key={place}
                  accessibilityLabel={place}
                  onPress={() => choose(place)}
                >
                  <TextCard name={place} detail="Onde o filme se passa" />
                </PreviewCard>
              ))
            }
          </PreviewSection>
        )}
        <Choice onPress={() => undefined}>
          <Text className={label}>{LAST}</Text>
        </Choice>
      </PreviewReads>
    </ScreenFrame>
  )
}

type Play = {
  canvas: {
    findByText: (words: string) => Promise<HTMLElement>
    getByText: (words: string) => HTMLElement
    queryByText: (words: string) => HTMLElement | null
    findByLabelText: (words: string) => Promise<HTMLElement>
    getByLabelText: (words: string) => HTMLElement
    queryByLabelText: (words: string) => HTMLElement | null
  }
  userEvent: {
    click: (node: HTMLElement) => Promise<void>
    keyboard: (keys: string) => Promise<void>
  }
}

const check = (holds: boolean, otherwise: string) => {
  if (!holds) throw new Error(otherwise)
}

/** Where what comes after the section starts. */
const after = ({ canvas }: Play) =>
  Math.round(canvas.getByText(LAST).getBoundingClientRect().top)

/** A card opens in place under the rail; "Ver tudo" has the whole list. */
const rail = async (play: Play) => {
  const { canvas, userEvent } = play
  await userEvent.click(await canvas.findByLabelText('Lugar 2'))
  await canvas.findByText('Escolhido: Lugar 2')
  await userEvent.click(canvas.getByLabelText(PREVIEW.allOf('Lugares')))
  const sheet = () => document.querySelector('[role="dialog"]')
  await settles(() =>
    check(!!sheet()?.textContent.includes('Lugar 11, Lugar 12'), 'No sheet'),
  )
  await userEvent.click(
    (await find('[role=button]', PREVIEW.close)) as HTMLElement,
  )
  await settles(() => check(!sheet(), 'The sheet stays'))
}

let answer: (places: readonly string[]) => void = () => undefined
const loads = {
  beforeEach: () => {
    ask = () =>
      new Promise((resolve) => {
        answer = resolve
      })
    asked = 0
  },
}

/** What comes after it stays where it is as the list comes. */
const holds = async (play: Play) => {
  await play.canvas.findByLabelText('Lugares, ' + PREVIEW.loading)
  await settles(() => check(asked === 1, 'Nothing was asked for'))
  const before = after(play)
  answer(PLACES)
  await play.canvas.findByLabelText('Lugar 1')
  check(after(play) === before, `It moved by ${after(play) - before}`)
}

const failures: unknown[] = []
const fails = {
  beforeEach: () => {
    failures.length = 0
    asked = 0
    ask = async () => {
      if (asked === 1) throw new TypeError('offline')
      return PLACES
    }
    return receiveFailures({
      leaves: async () => true,
      send: (failure) => failures.push(failure),
    })
  },
}

/** Nor does it move when the list fails, says why, and comes. */
const triesAgain = async (play: Play) => {
  const { canvas, userEvent } = play
  await canvas.findByText(WORDS.failed)
  const before = after(play)
  check(failures.length === 1, `${failures.length} reports`)
  check(
    !canvas.queryByLabelText(PREVIEW.allOf(WORDS.title)),
    'Ver tudo of nothing',
  )
  await userEvent.click(canvas.getByText(PREVIEW.again))
  await canvas.findByLabelText('Lugar 1')
  check(after(play) === before, `It moved by ${after(play) - before}`)
}

/** Nothing is asked for from afar; then once, whatever tab she goes to. */
const oncePerPage = async ({ canvas, userEvent }: Play) => {
  await settles(() => check(asked === 0, 'Asked from afar'))
  canvas.getByText(LAST).scrollIntoView()
  await canvas.findByLabelText('Lugar 1')
  await userEvent.click(canvas.getByText('Outra aba'))
  await settles(() => check(!canvas.queryByLabelText('Lugar 1'), 'It stays'))
  await userEvent.click(canvas.getByText('Outra aba'))
  await settles(() => check(!!canvas.queryByLabelText('Lugar 1'), 'It waits'))
  check(asked === 1, `Asked ${asked} times`)
}

export const Phone = {
  ...phone,
  ...answers(async () => PLACES),
  render: () => <Page television={false} />,
  play: rail,
}
export const PhoneLoading = {
  ...phone,
  ...loads,
  render: () => <Page television={false} />,
  play: holds,
}
export const PhoneFailed = {
  ...phone,
  ...fails,
  render: () => <Page television={false} />,
  play: triesAgain,
}
export const PhoneFarAway = {
  ...phone,
  ...answers(async () => PLACES),
  render: () => <Page television={false} over={2400} />,
  play: oncePerPage,
}
export const PhoneEmpty = {
  ...phone,
  ...answers(async () => []),
  render: () => <Page television={false} />,
  play: async ({ canvas }: Play) =>
    settles(() => check(!canvas.queryByText('Lugares'), 'An empty section')),
}

export const TV = {
  ...tv,
  ...answers(async () => PLACES),
  render: () => <Page television />,
  play: rail,
}

const remoteOnFirst = ({ canvas }: Play) =>
  settles(() =>
    check(
      document.activeElement === canvas.getByLabelText('Lugar 1'),
      'The remote is lost',
    ),
  )

/** The remote stops on the rail while it loads, and is on its first card once
 * it came. */
export const TVLoading = {
  ...tv,
  ...loads,
  render: () => <Page television />,
  play: (play: Play) =>
    onTv(async () => {
      const waiting = await play.canvas.findByLabelText(
        'Lugares, ' + PREVIEW.loading,
      )
      waiting.focus()
      check(document.activeElement === waiting, 'The remote jumps over it')
      await holds(play)
      await remoteOnFirst(play)
    }),
}
/** The remote is on "Tentar de novo", and then on what came. */
export const TVFailed = {
  ...tv,
  ...fails,
  render: () => <Page television />,
  play: (play: Play) =>
    onTv(async () => {
      await triesAgain(play)
      await remoteOnFirst(play)
    }),
}
export const TVFarAway = {
  ...tv,
  ...answers(async () => PLACES),
  render: () => <Page television over={2400} />,
  play: oncePerPage,
}

const SAGAS = {
  Trilogia: { places: PLACES.slice(0, 3), here: 1 },
  Universo: {
    places: Array.from({ length: 40 }, (_, n) => `Filme ${n + 1}`),
    here: 20,
  },
}

/** Chips over a rail that opens at a card of its own, each time, of a list the
 * page has already. */
function Sagas({ television }: { television: boolean }) {
  const [saga, choose] = useState<keyof typeof SAGAS>('Universo')
  const { places, here } = SAGAS[saga]
  const card = useTextCard()
  return (
    <ScreenFrame television={television} tab="today">
      <PreviewSection
        name="sagas"
        words={{ title: 'Sagas' }}
        read={places}
        card={card}
        television={television}
        start={here}
        rail={saga}
        above={() => (
          <View className="flex-row gap-3">
            {(['Trilogia', 'Universo'] as const).map((name) => (
              <Choice
                key={name}
                compact
                selected={name === saga}
                onPress={() => choose(name)}
              >
                <Text className={label}>{name}</Text>
              </Choice>
            ))}
          </View>
        )}
      >
        {(list) =>
          list.map((place, n) => (
            <PreviewCard
              key={place}
              accessibilityLabel={place}
              onPress={() => undefined}
            >
              <TextCard name={place} detail={n === here ? 'Este' : 'Outro'} />
            </PreviewCard>
          ))
        }
      </PreviewSection>
    </ScreenFrame>
  )
}

const opensAtACard = async ({ canvas, userEvent }: Play) => {
  const inSight = () =>
    settles(() => {
      const { left, right } = canvas.getByText('Este').getBoundingClientRect()
      check(left >= 0 && left < innerWidth && right > 0, `It is at ${left}`)
    })
  await inSight()
  check(!!canvas.queryByLabelText('Filme 40'), 'The remote stops short')
  check(!canvas.queryByText('Filme 40'), 'The last card is drawn from afar')
  canvas.getByLabelText('Filme 40').scrollIntoView()
  await canvas.findByText('Filme 40')
  await userEvent.click(canvas.getByText('Trilogia'))
  await inSight()
  await userEvent.click(canvas.getByText('Universo'))
  await inSight()
}

export const PhoneOpensAtACard = {
  ...phone,
  render: () => <Sagas television={false} />,
  play: opensAtACard,
}
export const TVOpensAtACard = {
  ...tv,
  render: () => <Sagas television />,
  play: async (play: Play) => {
    await settles(() =>
      check(
        !!document.querySelector('[data-goes-to="preview-card-20"]'),
        'The remote does not come to the open card',
      ),
    )
    await opensAtACard(play)
  },
}

/** With no words for a failure, the section goes away, and its cause is told
 * all the same. */
export const PhoneFailedAway = {
  ...phone,
  ...fails,
  render: () => <Page television={false} words={{ title: WORDS.title }} />,
  play: async ({ canvas }: Play) => {
    await settles(() => check(failures.length === 1, 'No report'))
    check(!canvas.queryByText(WORDS.title), 'It stays')
  },
}

/** What the page had at once (the trailer, in "Vídeos") is there as the rest
 * fails, and stays as it comes. */
const keepsTheFirst = async (play: Play) => {
  const { canvas, userEvent } = play
  const first = await canvas.findByLabelText('Lugar 1')
  const before = after(play)
  await canvas.findByText(WORDS.failed)
  check(first.isConnected, 'The first card went away')
  await userEvent.click(canvas.getByText(PREVIEW.again))
  await canvas.findByLabelText('Lugar 2')
  check(first.isConnected, 'The first card was drawn again')
  check(failures.length === 1, `${failures.length} reports`)
  check(after(play) === before, `It moved by ${after(play) - before}`)
}
export const PhoneRestFailed = {
  ...phone,
  ...fails,
  render: () => <Page television={false} known={PLACES.slice(0, 1)} />,
  play: keepsTheFirst,
}
/** The remote goes from "Tentar de novo" to the first card that came. */
export const TVRestFailed = {
  ...tv,
  ...fails,
  render: () => <Page television known={PLACES.slice(0, 1)} />,
  play: (play: Play) =>
    onTv(async () => {
      await keepsTheFirst(play)
      await settles(() =>
        check(
          document.activeElement === play.canvas.getByLabelText('Lugar 2'),
          'The remote is lost',
        ),
      )
    }),
}
