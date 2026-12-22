import { useState } from 'react'
import { SessionScreen } from './session-screen'
import type { SessionCard, SessionView } from './session-view'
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
}: {
  television: boolean
  view: SessionView
  today?: string
}) {
  // One access per story: a new one each render would read the Sessão
  // again from the start.
  const [access] = useState(() => storySessions({ view }))
  return (
    <ScreenFrame television={television} tab="sessions" scrolls={false}>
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
