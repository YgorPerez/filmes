import { useState } from 'react'
import { AccessibilityInfo } from 'react-native'
import { SessionScreen } from './session-screen'
import type { SessionAccess } from './session-access'
import type { SessionCard, SessionView, SharedTurn } from './session-view'
import { FILMS } from './story-films'
import { fingerOn, type Finger } from './story-finger'
import { FontScale } from './story-react-native'
import { framed, framedLight, framedOnStage, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { MEMBERS, storySessions } from './story-sessions'
import { titleLine } from './title-card'

// The shared vote on the phone and the TV (#3313): each Presente's turn over
// the same titles, the card between the header and the four answers. On the
// phone it takes the whole screen, with no tab bar; on the TV it stands beside
// the rail. The variants are the steps of one turn: who starts, the training,
// the pass from hand to hand, a Já vi's two questions and what all said yes to.

export default {
  title: 'Screens/Votacao',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

const [farol, milagres] = FILMS

const DECK: SessionCard[] = [
  {
    id: farol!.id,
    title: farol!.title,
    secondTitle: 'Suna no Tōdai',
    year: 2012,
    runtimeMinutes: 104,
    imdbRating: 7.6,
    poster: farol!.poster ?? undefined,
  },
  {
    id: 'tt9000602',
    title: 'Aquele Querido Mês de Agosto em que Ninguém Voltou para Casa',
    year: 1998,
    runtimeMinutes: 147,
    imdbRating: 7.1,
    poster: milagres!.poster ?? undefined,
  },
  { id: 'tt9000301', title: 'Cais', year: 2008, runtimeMinutes: 88 },
  {
    id: 'tt9000605',
    title: 'Otorrinolaringologistas em Guaratinguetá',
    year: 1974,
  },
].map((film, index) => ({ ...film, number: index + 1 }))

const TURN: SharedTurn = {
  person: 'ana',
  films: DECK.map((film) => film.id),
  at: 0,
  accepted: 0,
  goal: 3,
  handoff: false,
  canPass: false,
}

const STARTING: SessionView = {
  id: 's-1222',
  date: '2026-12-22T21:00:00Z',
  open: true,
  members: MEMBERS,
  request: 'Iara, Teo e Ana · até 1h50 · leve',
  cards: DECK,
  canVote: true,
  canShareVoting: true,
  sharedPlan: { size: 11, goal: 3 },
  revision: 'r1',
}

const turnAt = (turn: Partial<SharedTurn>): SessionView => ({
  ...STARTING,
  canShareVoting: undefined,
  shared: { ...TURN, ...turn },
})

const FIRST = turnAt({})
const MIDDLE = turnAt({ at: 1, accepted: 1, canPass: true })
/** What the others said shows on the second turn. */
const NAMED: SessionView = {
  ...MIDDLE,
  sharedCard: {
    ...DECK[1]!,
    namedVotes: { want: ['Iara'], willing: ['Teo'] },
  },
}
const NO_POSTER = turnAt({ at: 2, accepted: 1, canPass: true })
const HANDOFF = turnAt({ handoff: true })
const NONE_LEFT = turnAt({ at: 4, retry: ['iara', 'teo'] })
const MATCHES: SessionView = {
  ...STARTING,
  canShareVoting: undefined,
  canConfirm: true,
  matches: [
    { ...DECK[0]!, namedVotes: { want: ['Iara', 'Ana'], willing: ['Teo'] } },
    { ...DECK[1]!, namedVotes: { want: [], willing: ['Iara', 'Teo', 'Ana'] } },
    { ...DECK[2]!, namedVotes: { want: ['Teo'], willing: ['Iara', 'Ana'] } },
  ],
}

/** What the screen sent, in order. */
const sent: string[] = []
/** Each time Relatar problema opened. */
const reports: true[] = []

function Votacao({
  television = false,
  view,
  practiced = true,
  refuses = false,
}: {
  television?: boolean
  view: SessionView
  practiced?: boolean
  /** The vote never reaches the server. */
  refuses?: boolean
}) {
  const [stage, setStage] = useState<string>()
  const [access] = useState((): SessionAccess => {
    const kept = storySessions({ view })
    const now = { view }
    return {
      ...kept,
      read: async (_id, revision) =>
        revision === now.view.revision ? null : now.view,
      sharedVote: async (_session, person, _film, value, action) => {
        sent.push([person, action, value].join(' '))
        if (refuses) throw new Error('No connection')
        const { shared } = now.view
        if (action !== 'answer' || !shared) return
        now.view = {
          ...now.view,
          shared: { ...shared, at: shared.at + 1, canPass: true },
          revision: 'r' + sent.length + 1,
        }
      },
    }
  })
  return (
    <ScreenFrame television={television} tab="sessions" stage={!!stage}>
      <SessionScreen
        practiced={practiced}
        finishPractice={press}
        id={view.id}
        tv={television}
        access={access}
        back={press}
        backLabel="Sessões"
        posterWidth={television ? 180 : 150}
        open={press}
        today="2026-12-22"
        stage={setStage}
        report={() => reports.push(true)}
      />
    </ScreenFrame>
  )
}

type Play = { userEvent: { click: (element: Element) => Promise<void> } }

const buttons = () => [
  ...document.querySelectorAll<HTMLElement>('[role=button], button'),
]

/** A button by its name, once it is on the page; `Topo: …` by its start. */
async function button(name: string) {
  for (let i = 0; i < 100; i++) {
    const found = buttons().find((node) => {
      const said = node.getAttribute('aria-label') ?? node.textContent
      return said === name || said.startsWith(name + ': ')
    })
    if (found) return found
    await new Promise(requestAnimationFrame)
  }
  throw new Error('No button ' + name)
}

async function says(text: string) {
  for (let i = 0; i < 100; i++) {
    if (document.body.textContent.includes(text)) return
    await new Promise(requestAnimationFrame)
  }
  throw new Error('The page does not say: ' + text)
}

function check(holds: boolean, what: string) {
  if (!holds) throw new Error(what)
}

/** Every one of `names` stands whole on the screen, with nothing to scroll. */
async function onScreen(...names: string[]) {
  for (const name of names) {
    const { top, left, right, bottom } = (
      await button(name)
    ).getBoundingClientRect()
    check(
      top >= -1 &&
        left >= -4 &&
        right <= window.innerWidth + 4 &&
        bottom <= window.innerHeight + 4,
      `${name} is off the screen: ${Math.round(top)} to ${Math.round(bottom)} of ${window.innerHeight}`,
    )
  }
}

const ANSWERS = ['Não', 'Já vi', 'Quero', 'Topo']

const answers = async () => onScreen(...ANSWERS)

export const Phone = {
  ...phone,
  render: () => <Votacao view={FIRST} />,
  play: answers,
}

/** The second title, a long one, under the system's bars. */
export const PhoneMiddle = {
  ...phone,
  decorators: [framedOnStage],
  render: () => <Votacao view={MIDDLE} />,
  play: () => onScreen(...ANSWERS, 'Desfazer', 'Passar a vez'),
}

export const PhoneNamed = {
  ...phone,
  render: () => <Votacao view={NAMED} />,
  play: answers,
}

export const PhoneNoPoster = {
  ...phone,
  render: () => <Votacao view={NO_POSTER} />,
  play: answers,
}

export const PhoneNoPosterLight = {
  ...PhoneNoPoster,
  decorators: [framedLight],
  play: async ({
    canvas,
  }: {
    canvas: { findByText: (text: string | RegExp) => Promise<HTMLElement> }
  }) => {
    await answers()
    for (const text of ['Cais', /^2008/]) {
      const words = await canvas.findByText(text)
      const { color } = getComputedStyle(words)
      check(
        color === 'rgb(246, 239, 242)',
        `Unreadable poster text: ${words.textContent} (${color})`,
      )
    }
  },
}

const larger = (fontScale: number) => ({
  ...phone,
  render: () => (
    <FontScale value={fontScale}>
      <Votacao view={MIDDLE} />
    </FontScale>
  ),
  play: answers,
})

export const PhoneLargeText = larger(1.3)
export const PhoneLargestText = larger(2)

/** Topo sends her Voto and brings the next title. */
export const PhoneAnswered = {
  ...phone,
  render: () => <Votacao view={FIRST} />,
  play: async ({ userEvent }: Play) => {
    sent.length = 0
    await userEvent.click(await button('Topo'))
    await says('Título 2 de 4')
    check(sent.join() === 'ana answer willing', 'Sent ' + sent.join())
  },
}

/** The finger on the first card, and where that card is and leans, from its
 * place. By its middle, which a lean turns it around: the title is far below
 * it, and a lean alone takes it 5 points back. */
async function onCard(title: string) {
  await says(title)
  const words = [
    ...document.querySelectorAll<HTMLElement>('[role=heading], h1, h2'),
  ].find((node) => node.textContent === title)!
  const card = words.closest('[data-testid=swipe-card]')
  if (!card) throw new Error('No card under ' + title)
  const box = () => {
    const { left, top, width, height } = card.getBoundingClientRect()
    return { x: left + width / 2, y: top + height / 2, height }
  }
  const start = box()
  return {
    finger: fingerOn(words),
    /** A card that leans has a taller box. */
    place: () => {
      const { x, y, height } = box()
      return {
        x: x - start.x,
        y: y - start.y,
        leans: height - start.height > 0.5,
      }
    },
  }
}

/** Waits for `holds`, a frame at a time. */
async function until(what: string, holds: () => boolean) {
  for (let i = 0; i < 240; i++) {
    if (holds()) return
    await new Promise(requestAnimationFrame)
  }
  throw new Error('Never: ' + what)
}

const near = (a: number, b: number) => Math.abs(a - b) < 1

const stamped = (words: string) =>
  document.querySelector('[data-testid=stamp]')?.textContent === words

const FIRST_TITLE = titleLine(DECK[0]!)

/** The card goes with the finger, says what letting go answers from 48
 * points, and Topo goes with it. */
export const PhoneSwiped = {
  ...phone,
  render: () => <Votacao view={FIRST} />,
  play: async () => {
    sent.length = 0
    const { finger, place } = await onCard(FIRST_TITLE)
    finger.down()
    finger.move(47, 0)
    await until('the card is under the finger', () => near(place().x, 47))
    check(place().leans, 'The card does not lean')
    check(!stamped('Topo'), 'Answers before the line')
    finger.move(60, 0)
    await until('the card says Topo', () => stamped('Topo'))
    check(sent.length === 0, 'Sent before letting go')
    finger.up()
    await says('Título 2 de 4')
    check(sent.join() === 'ana answer willing', 'Sent ' + sent.join())
  },
}

/** Let go halfway, the card comes back and nothing was said. */
export const PhoneLetGo = {
  ...phone,
  render: () => <Votacao view={FIRST} />,
  play: async () => {
    sent.length = 0
    const { finger, place } = await onCard(FIRST_TITLE)
    finger.down()
    finger.move(-40, 0)
    await until('the card is under the finger', () => near(place().x, -40))
    finger.up()
    await until('the card is back', () => near(place().x, 0))
    check(!stamped('Não'), 'Still says Não')
    check(sent.length === 0, 'Sent ' + sent.join())
    await says('Título 1 de 4')
  },
}

/** A drag down is Já vi: its question, and nothing sent yet. */
export const PhoneSwipedSeen = {
  ...phone,
  render: () => <Votacao view={FIRST} />,
  play: async () => {
    sent.length = 0
    const { finger } = await onCard(FIRST_TITLE)
    await drag(finger, 0, 80)
    await says('O que achou?')
    check(sent.length === 0, 'The question sent ' + sent.join())
  },
}

/** She asked the phone for less motion: the card goes with her finger, does
 * not lean, and is in its place at once when she lets it go. */
export const PhoneLessMotion = {
  ...phone,
  render: () => <Votacao view={FIRST} refuses />,
  beforeEach: () => {
    const asked = { ...AccessibilityInfo }
    AccessibilityInfo.isReduceMotionEnabled = async () => true
    return () => {
      Object.assign(AccessibilityInfo, asked)
    }
  },
  play: async ({ userEvent }: Play) => {
    const { finger, place } = await onCard(FIRST_TITLE)
    finger.down()
    finger.move(-40, 12)
    await until('the card is under the finger', () => near(place().x, -40))
    check(near(place().y, 12) && !place().leans, 'The card moves on its own')
    finger.up()
    const seen: number[] = []
    await until('the card is back', () => {
      seen.push(place().x)
      return near(place().x, 0)
    })
    check(
      seen.every((x) => near(x, 0) || near(x, -40)),
      'The card slid back: ' + seen.join(),
    )
    await userEvent.click(await button('Topo'))
    for (let i = 0; i < 30; i++) {
      check(near(place().x, 0), 'The card left on its own')
      await new Promise(requestAnimationFrame)
    }
  },
}

async function drag(finger: Finger, x: number, y: number) {
  finger.down()
  finger.move(x / 2, y / 2)
  await new Promise(requestAnimationFrame)
  finger.move(x, y)
  await new Promise(requestAnimationFrame)
  finger.up()
}

/** A Voto that did not get there: the card stays, with the way to go on. */
export const PhoneFailed = {
  ...phone,
  render: () => <Votacao view={FIRST} refuses />,
  play: async ({ userEvent }: Play) => {
    await userEvent.click(await button('Topo'))
    await onScreen('Atualizar votação', ...ANSWERS)
  },
}

/** Nunca mais and Relatar problema, behind the ••• of the header. */
export const PhoneMore = {
  ...phone,
  render: () => <Votacao view={MIDDLE} />,
  play: async ({ userEvent }: Play) => {
    reports.length = 0
    await userEvent.click(await button('Mais ações do título'))
    await userEvent.click(await button('Relatar problema'))
    check(reports.length === 1, 'No report opened')
    await userEvent.click(await button('Mais ações do título'))
    await button('Nunca mais')
  },
}

const seen = async ({ userEvent }: Play) => {
  sent.length = 0
  await userEvent.click(await button('Já vi'))
  await says('O que achou?')
  check(sent.length === 0, 'The question sent ' + sent.join())
}

const again = async (play: Play) => {
  await seen(play)
  await play.userEvent.click(await button('Gostei muito · 4,5\u00a0estrelas'))
  await says('Veria de novo hoje?')
}

export const PhoneSeen = { ...Phone, play: seen }
export const PhoneSeenLargestText = {
  ...phone,
  render: () => (
    <FontScale value={2}>
      <Votacao view={MIDDLE} />
    </FontScale>
  ),
  play: seen,
}
export const PhoneRewatch = { ...Phone, play: again }

export const PhoneStarter = {
  ...phone,
  render: () => <Votacao view={STARTING} />,
}

export const PhoneHandoff = {
  ...phone,
  render: () => <Votacao view={HANDOFF} />,
}

export const PhonePractice = {
  ...phone,
  render: () => <Votacao view={FIRST} practiced={false} />,
  play: answers,
}

/** The training asks for more of a short drag, and goes on after a whole one. */
export const PhonePracticeSwiped = {
  ...phone,
  render: () => <Votacao view={FIRST} practiced={false} />,
  play: async () => {
    sent.length = 0
    const { finger } = await onCard('Título de exemplo')
    await drag(finger, 30, 0)
    await says('Arraste um pouco mais')
    await drag(finger, 90, 0)
    await says('Arraste para a esquerda')
    check(sent.length === 0, 'The training sent ' + sent.join())
  },
}

export const PhoneNoneLeft = {
  ...phone,
  render: () => <Votacao view={NONE_LEFT} />,
}

export const PhoneMatches = {
  ...phone,
  render: () => <Votacao view={MATCHES} />,
}

export const TV = {
  ...tv,
  render: () => <Votacao television view={FIRST} />,
  play: answers,
}

export const TVMiddle = {
  ...tv,
  render: () => <Votacao television view={NAMED} />,
  play: () => onScreen(...ANSWERS, 'Desfazer', 'Passar a vez'),
}

export const TVSeen = { ...TV, play: seen }
export const TVRewatch = { ...TV, play: again }

export const TVStarter = {
  ...tv,
  render: () => <Votacao television view={STARTING} />,
}

export const TVHandoff = {
  ...tv,
  render: () => <Votacao television view={HANDOFF} />,
}

export const TVPractice = {
  ...tv,
  render: () => <Votacao television view={FIRST} practiced={false} />,
  play: answers,
}

export const TVMatches = {
  ...tv,
  render: () => <Votacao television view={MATCHES} />,
}
