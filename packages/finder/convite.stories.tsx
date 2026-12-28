import { useState } from 'react'
import { InvitationScreen } from './invitation-screen'
import {
  invitationStep,
  stepOf,
  type GuestAnswer,
  type GuestResponse,
  type Invitation,
} from './invitation'
import { inviteDrafts } from './invite-drafts'
import { FILMS } from './story-films'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'

// The convite on the phone and the TV (#2723): the guest types the Código of
// the Cartaz to enter one Sessão, with no Conta. It opens over whatever page
// is behind it, so it has no path. The variants show the next step, once
// the Link da Sessão is read: who she is among the Presentes.

export default {
  title: 'Screens/Convite',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

const PATH = '/participar?sessao=s-1222&chave=' + 'x'.repeat(43)

const WHO: Invitation = {
  path: PATH,
  step: '',
  names: [
    { person: 'iara', name: 'Iara' },
    { person: 'teo', name: 'Teo' },
    { person: 'ana', name: 'Ana' },
  ],
  films: [],
  version: 1,
}

const send = async (): Promise<GuestResponse> => ({ view: WHO })

/** The morning after: the guest's own link of Como foi. */
const HOW_IT_WAS: Invitation = {
  ...WHO,
  selected: 'Iara',
  confirmed: 'O Farol de Areia',
  film: 'tt9000101',
  rating: null,
}

/** The Notas the guest sent. */
const given: unknown[] = []

/** The server's answer to a Nota: the page with it. */
const rate = async (data: object): Promise<GuestResponse> => {
  if (!('rating' in data)) return { view: HOW_IT_WAS }
  given.push(data.rating)
  return { view: { ...HOW_IT_WAS, rating: data.rating as number } }
}

/** Her two titles to vote on, over the whole screen (#3313). */
const VOTING: Invitation = {
  ...WHO,
  step: '/votar',
  selected: 'Iara',
  films: FILMS.slice(0, 2).map(({ id, title, poster }, position) => ({
    position,
    id,
    title,
    new: false,
    card: { poster: poster ?? null, year: 2012 },
    mine: null,
  })),
}

const vote = async (): Promise<GuestResponse> => ({ view: VOTING })

/** A device with nothing kept, and the drafts of the app opened on it. */
function device() {
  let kept: unknown = {}
  return () =>
    inviteDrafts({
      read: async () => kept,
      write: async (memory) => {
        kept = memory
      },
      failed: (error) => {
        throw error
      },
    })
}

function Convite({
  television,
  initial = '',
  answer = send,
  drafts = device()(),
  exit = press,
}: {
  television: boolean
  answer?: typeof rate
  initial?: string
  drafts?: ReturnType<typeof inviteDrafts>
  exit?: () => void
}) {
  return (
    <ScreenFrame television={television}>
      <InvitationScreen
        initial={initial}
        browse={() => Promise.resolve()}
        send={answer}
        tv={television}
        posterWidth={television ? 180 : 150}
        report={() => undefined}
        drafts={drafts}
        exit={exit}
      />
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Convite television={false} /> }

export const TV = { ...tv, render: () => <Convite television /> }

export const PhoneWho = {
  ...phone,
  render: () => <Convite television={false} initial={PATH} />,
}

export const TVWho = {
  ...tv,
  render: () => <Convite television initial={PATH} />,
}

async function named(name: string) {
  for (let i = 0; i < 50; i++) {
    const found = [...document.querySelectorAll('[role=button]')].find(
      (node) => (node.getAttribute('aria-label') ?? node.textContent) === name,
    )
    if (found) return found
    await new Promise(requestAnimationFrame)
  }
  throw new Error('No button ' + name)
}

type Play = { userEvent: { click: (element: Element) => Promise<void> } }

const opens = async ({ userEvent }: Play) => {
  await userEvent.click(await named('Contar como foi'))
  await named('4,5 de 5 estrelas')
}

/** The guest's Nota is one tap on the stars, with no Conta (#2965). */
export const PhoneHowItWas = {
  ...phone,
  render: () => <Convite television={false} initial={PATH} answer={rate} />,
  play: opens,
}

export const TVHowItWas = {
  ...tv,
  render: () => <Convite television initial={PATH} answer={rate} />,
  play: opens,
}

export const PhoneRated = {
  ...PhoneHowItWas,
  play: async (play: Play) => {
    given.length = 0
    await opens(play)
    await play.userEvent.click(await named('4,5 de 5 estrelas'))
    for (let i = 0; i < 50; i++) {
      if (document.body.textContent.includes('Anotado: 4,5 de 5 estrelas'))
        break
      await new Promise(requestAnimationFrame)
    }
    if (given.join() !== '9') throw new Error('Sent ' + given.join())
    if (!document.body.textContent.includes('Anotado: 4,5 de 5 estrelas'))
      throw new Error('The page did not say her Nota')
  },
}

export const PhoneVoting = {
  ...phone,
  render: () => <Convite television={false} initial={PATH} answer={vote} />,
  play: () => named('Topo: ' + VOTING.films[0]!.title),
}

/** Every title answered: she reviews or sends. */
export const PhoneVoted = {
  ...PhoneVoting,
  play: async ({ userEvent }: Play) => {
    for (const { title } of VOTING.films)
      await userEvent.click(await named('Quero: ' + title))
    await named('Enviar meus votos')
  },
}

export const TVVoting = {
  ...tv,
  render: () => <Convite television initial={PATH} answer={vote} />,
  play: () => named('Topo: ' + VOTING.films[0]!.title),
}

/** A Sessão whose list changes as she is about to send: a title comes to the
 * front and the first one moves to the end (#5006). */
function changing() {
  const [first, second, third, late] = FILMS.slice(0, 4).map(
    ({ id, title, poster }, position) => ({
      position,
      id,
      title,
      new: false,
      card: { poster: poster ?? null, year: 2012 },
      mine: null,
    }),
  )
  const sent: GuestAnswer[][] = []
  let films = [first!, second!, third!]
  let version = 1
  const view = (path: string): GuestResponse => ({
    view: { ...VOTING, path, step: stepOf(path), films, version },
  })
  return {
    titles: [first!, second!, third!, late!],
    sent,
    change() {
      films = [late!, second!, third!, first!]
      version++
    },
    async answer(this: void, data: object): Promise<GuestResponse> {
      const { path, action, answers } = data as {
        path: string
        action?: string
        answers: GuestAnswer[]
      }
      if (action !== 'vote') return view(path)
      if ((data as { version: number }).version !== version)
        return {
          error: 'A lista mudou. Volte à lista e abra a votação de novo.',
        }
      sent.push(answers)
      return view(invitationStep(path, ''))
    },
  }
}
let session = changing()

/** Closing the invite opens the app again, on the same device. */
function Kept({ television }: { television: boolean }) {
  const [launch] = useState(device)
  const [visit, set] = useState(() => ({ at: 0, drafts: launch() }))
  return (
    <Convite
      key={visit.at}
      television={television}
      initial={PATH + '&presente=iara'}
      answer={session.answer}
      drafts={visit.drafts}
      exit={() => set({ at: visit.at + 1, drafts: launch() })}
    />
  )
}

/** Her answers wait on the device: through the list, the invite closed and a
 * list that changed, until she sends them (#5006). */
const keeps = async ({ userEvent }: Play) => {
  const tap = async (name: string) => userEvent.click(await named(name))
  const [first, second, third, late] = session.titles
  await tap('Votar')
  await tap('Topo: ' + first!.title)
  await tap('Não: ' + second!.title)
  await named('Topo: ' + third!.title)
  await tap('Voltar à lista')
  await tap('Votar')
  await named('Topo: ' + third!.title)
  await tap('Voltar à lista')
  await tap('Sair do convite')
  await tap('Votar')
  await tap('Quero: ' + third!.title)
  session.change()
  await tap('Enviar meus votos')
  await tap('Voltar à lista')
  await tap('Votar')
  await tap('Topo: ' + late!.title)
  await tap('Enviar meus votos')
  await tap('Votar')
  // Sent: the list is hers to answer again, from the first.
  await named('Topo: ' + late!.title)
  const votes = session.sent.map((answers) =>
    answers.map(({ film, vote }) => film + '=' + vote).join(' '),
  )
  const expected = `${late!.id}=willing ${second!.id}=no ${third!.id}=want ${first!.id}=willing`
  if (votes.join() !== expected) throw new Error('Sent ' + votes.join())
}

const kept = {
  beforeEach: () => {
    session = changing()
  },
  play: keeps,
}
export const PhoneKept = {
  ...phone,
  ...kept,
  render: () => <Kept television={false} />,
}
export const TVKept = { ...tv, ...kept, render: () => <Kept television /> }
