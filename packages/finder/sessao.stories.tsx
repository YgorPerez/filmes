import { useState } from 'react'
import { SessionScreen } from './session-screen'
import type { SessionAccess, SessionResponse } from './session-access'
import type { BillboardChange, SessionCard, SessionView } from './session-view'
import { FILMS } from './story-films'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { QR } from './story-you'
import { MEMBERS, storySessions } from './story-sessions'

// A Sessão on the phone and the TV (#2723): the Cartaz with its cards, who
// still owes her Votos, and the Código. On the phone Ana votes Sim or Não on
// each card; the TV is the room's shared screen, with the QR for the phones
// and the Hoje é este? the Votos suggest. The variants show the match, a
// Hoje é este already confirmed, and the day after, when Contar como foi
// comes first.

export default {
  title: 'Screens/Sessao',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

/** The Notas Contar como foi sent, and the Cartaz's replies. */
const saved: number[] = []
const marked: BillboardChange[] = []

const [farol, milagres] = FILMS

const CARDS: SessionCard[] = [
  {
    id: farol!.id,
    number: 1,
    title: farol!.title,
    year: 2012,
    poster: farol!.poster ?? undefined,
    imdbRating: 7.6,
    vote: 'yes',
  },
  {
    id: milagres!.id,
    number: 2,
    title: milagres!.title,
    year: 2019,
    poster: milagres!.poster ?? undefined,
    nomination: 'indicado por Teo',
  },
  {
    id: 'tt9000301',
    number: 3,
    title: 'Cais',
    year: 2008,
    imdbRating: 6.9,
    new: true,
  },
  {
    id: 'tt9000401',
    number: 4,
    title: 'A Última Sessão de Verão',
    year: 1997,
    outsideRequest: 'de 1997',
  },
]

const invite = {
  url: 'https://finder.temestudo.cloud/participar?sessao=s-1222&chave=fixture',
  code: 'K7M2QP',
  qr: QR,
}

const OPEN: SessionView = {
  id: 's-1222',
  date: '2026-12-22T21:00:00Z',
  open: true,
  members: MEMBERS,
  request: 'Iara, Teo e Ana · até 1h50 · leve',
  cards: CARDS,
  invite,
  revision: 'r1',
}

const VOTING: SessionView = { ...OPEN, canVote: true }

const SUGGESTED: SessionView = {
  ...OPEN,
  canConfirm: true,
  tonight: {
    film: farol!.id,
    title: farol!.title,
    poster: farol!.poster ?? undefined,
  },
}

const MATCHED: SessionView = {
  ...OPEN,
  members: MEMBERS.map((m) => ({ ...m, voted: true })),
  invite: undefined,
  allYes: [farol!.id],
  tonight: {
    film: farol!.id,
    title: farol!.title,
    confirmed: true,
    match: true,
  },
}

const CONFIRMED: SessionView = {
  ...MATCHED,
  tonight: { film: milagres!.id, title: milagres!.title, confirmed: true },
}

/** The day after: the film was seen, and telling how it went comes first. */
const NEXT_DAY = '2026-12-23'

function Sessao({
  television,
  view,
  today = '2026-12-22',
  told,
}: {
  television: boolean
  view: SessionView
  /** What Contar como foi opens with. */
  told?: Partial<SessionResponse>
  today?: string
}) {
  // One access per story: a new one each render would read the Sessão
  // again from the start.
  const [access] = useState((): SessionAccess => {
    const kept = storySessions({ view })
    return {
      ...kept,
      response: async (id) => ({ ...(await kept.response(id)), ...told }),
      tell: async (_id, { rating }) => void saved.push(rating),
      edit: async (change) => void ('marks' in change && marked.push(change)),
    }
  })
  return (
    <ScreenFrame television={television} tab="sessions">
      <SessionScreen
        practiced
        finishPractice={press}
        id={view.id}
        tv={television}
        access={access}
        back={press}
        backLabel="Voltar às Sessões"
        posterWidth={television ? 180 : 150}
        open={press}
        today={today}
      />
    </ScreenFrame>
  )
}

export const Phone = {
  ...phone,
  render: () => <Sessao television={false} view={VOTING} />,
}

export const TV = {
  ...tv,
  render: () => <Sessao television view={SUGGESTED} />,
}

export const PhoneMatch = {
  ...phone,
  render: () => <Sessao television={false} view={MATCHED} />,
}

export const TVTonight = {
  ...tv,
  render: () => <Sessao television view={CONFIRMED} />,
}

export const PhoneDayAfter = {
  ...phone,
  render: () => <Sessao television={false} view={MATCHED} today={NEXT_DAY} />,
}

export const TVDayAfter = {
  ...tv,
  render: () => <Sessao television view={CONFIRMED} today={NEXT_DAY} />,
}

type Play = { userEvent: { click: (element: Element) => Promise<void> } }

/** A button by its name, once it is on the page; a Modal's is outside the
 * story. */
async function button(name: string) {
  for (let i = 0; i < 50; i++) {
    const found = [...document.querySelectorAll('[role=button], button')].find(
      (node) => (node.getAttribute('aria-label') ?? node.textContent) === name,
    )
    if (found) return found
    await new Promise(requestAnimationFrame)
  }
  throw new Error('No button ' + name)
}

function check(holds: boolean, what: string) {
  if (!holds) throw new Error(what)
}

const isSelected = (node: Element) =>
  node.getAttribute('aria-selected') === 'true'

/** A Nota told before the stars opens on its stars, and goes back as it was
 * (#2965). */
const keeps = async ({ userEvent }: Play) => {
  saved.length = 0
  await userEvent.click(await button('Contar como foi'))
  check(isSelected(await button('3,5 de 5 estrelas')), 'A 7 is not 3,5 stars')
  await userEvent.click(await button('Gravar resposta'))
  await button('Contar como foi')
  check(saved.join() === '7', 'The Nota changed: ' + saved.join())
}

const TOLD = { rating: 7 }

export const PhoneTold = {
  ...phone,
  render: () => (
    <Sessao television={false} view={MATCHED} today={NEXT_DAY} told={TOLD} />
  ),
  play: keeps,
}

/** Half a star, by a tap on the phone and by OK on the remote. */
const tells = async ({ userEvent }: Play) => {
  saved.length = 0
  await userEvent.click(await button('Contar como foi'))
  await userEvent.click(await button('4,5 de 5 estrelas'))
  check(isSelected(await button('4,5 de 5 estrelas')), 'No Nota was taken')
}

export const PhoneTelling = { ...PhoneDayAfter, play: tells }
export const TVTelling = { ...TVDayAfter, play: tells }

/** The Cartaz's Já vi: each one's Nota in stars, and the same half again
 * takes it off. */
export const PhoneMarks = {
  ...phone,
  render: () => (
    <Sessao
      television={false}
      view={{
        ...OPEN,
        cards: CARDS.slice(0, 1),
        editor: { person: 'ana', version: 1, choices: ['leve'], moods: [] },
      }}
    />
  ),
  play: async ({ userEvent }: Play) => {
    marked.length = 0
    await userEvent.click(await button('Editar o Cartaz'))
    await userEvent.click(await button('Iara'))
    const half = await button('4 de 5 estrelas')
    await userEvent.click(half)
    check(isSelected(half), 'No Nota was taken')
    await button('Iara · 4 de 5 estrelas')
    await userEvent.click(half)
    check(!isSelected(half), 'The Nota stayed')
    await userEvent.click(half)
  },
}

/** Chamar's Código is nowhere on the page until it is asked for (#3039). */
const asksCode = async ({ userEvent }: Play) => {
  check(!document.body.innerHTML.includes(invite.code), 'The code was shown')
  await userEvent.click(await button('Não consigo ler o QR'))
  check(document.body.innerHTML.includes(invite.code), 'The code never came')
}

export const PhoneCode = { ...Phone, play: asksCode }
export const TVCode = { ...TV, play: asksCode }
