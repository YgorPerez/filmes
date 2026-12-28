import { useState } from 'react'
import type { SessionRow } from './session-list'
import { SessionsScreen } from './sessions-screen'
import { FILMS } from './story-films'
import { menuOver } from './story-menu'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { onTv } from './story-press'
import { storySessions } from './story-sessions'
import type { TellFilm } from './tell'

// Sessões on the phone and the TV (#2723): the way to O que assistir?
// (`pedir.stories.tsx`), the notice of the ones to tell, then the Casa's
// Sessões by their posters, and the way in with a Código. As in the app, the page sits
// in the frame's own scroll and margin.

export default {
  title: 'Screens/Sessoes',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

const ana = { person: 'ana', name: 'Ana' }
const iara = { person: 'iara', name: 'Iara' }
const teo = { person: 'teo', name: 'Teo' }
const [FAROL, MILAGRES, CAIS] = FILMS.map(({ id, title, poster }) => ({
  id,
  title,
  poster,
})) as [TellFilm, TellFilm, TellFilm]

const ROWS: SessionRow[] = [
  {
    id: 's-1220',
    date: '2026-12-20',
    when: 'Hoje',
    people: [iara, ana],
    films: [FAROL, CAIS, { ...MILAGRES, progress: 0.4 }],
    more: 2,
    state: 'open',
  },
  {
    id: 's-1218',
    date: '2026-12-18',
    when: 'Sexta',
    people: [iara, teo, ana],
    films: [MILAGRES, FAROL, CAIS],
    state: 'to-tell',
  },
  {
    id: 's-1217',
    date: '2026-12-17',
    when: 'Quinta',
    people: [iara, ana],
    films: [CAIS],
    chosen: true,
    state: 'to-tell',
  },
  {
    id: 's-1213',
    date: '2026-12-13',
    when: '13 dez',
    people: [
      { ...iara, rating: 9 },
      { ...teo, level: 'liked' },
      { ...ana, rating: 6 },
    ],
    films: [FAROL],
    chosen: true,
    state: 'told',
  },
  {
    id: 's-1206',
    date: '2026-12-06',
    when: '6 dez',
    people: [{ ...iara, rating: 10 }, ana],
    films: [MILAGRES],
    chosen: true,
    state: 'told',
  },
]

const accessOf = (rows: readonly SessionRow[]) =>
  storySessions({
    listed: rows.map((row) => ({ id: row.id, date: row.date, row })),
  })

function Sessoes({
  television,
  rows = ROWS,
  failed = false,
  provided,
}: {
  television: boolean
  failed?: boolean
  provided?: ReturnType<typeof accessOf>
  rows?: readonly SessionRow[]
}) {
  const [access] = useState(() =>
    failed
      ? { ...accessOf(rows), sessions: () => Promise.reject(new Error()) }
      : accessOf(rows),
  )
  return (
    <ScreenFrame television={television} tab="sessions">
      <SessionsScreen
        enter={press}
        tv={television}
        access={provided ?? access}
        ask={press}
        back={press}
        open={press}
      />
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Sessoes television={false} /> }

type Play = {
  canvas: { findByText: (text: string) => Promise<HTMLElement> }
  userEvent: { click: (element: Element) => Promise<void> }
}

const buttons = () => [...document.querySelectorAll('[role=button]')]
const nameOf = (node: Element) =>
  node.getAttribute('aria-label') ?? node.textContent ?? ''

/** A button whose name starts with `words`, once it is on the page. */
async function button(words: string) {
  for (let i = 0; i < 50; i++) {
    const found = buttons().find((node) => nameOf(node).startsWith(words))
    if (found) return found
    await new Promise(requestAnimationFrame)
  }
  throw new Error('No button ' + words)
}

/** The notice opens the ones to tell; a tap there opens Contar como foi,
 * and its way back comes here. */
export const PhoneToTell = {
  ...phone,
  render: () => <Sessoes television={false} />,
  play: async ({ userEvent }: Play) => {
    await userEvent.click(await button('2 Sessões para contar'))
    await userEvent.click(await button('Cais'))
    await userEvent.click(await button('Voltar para Para contar'))
    await button('Cais')
    if (buttons().some((node) => nameOf(node).startsWith('O Farol')))
      throw new Error('A told Sessão among the ones to tell')
  },
}

/** Nothing to tell: no notice. */
export const PhoneAllTold = {
  ...phone,
  render: () => (
    <Sessoes
      television={false}
      rows={ROWS.filter((row) => row.state === 'told')}
    />
  ),
  play: async () => {
    await button('O Farol de Areia')
    if (buttons().some((node) => nameOf(node).includes('para contar')))
      throw new Error('A notice with nothing to tell')
  },
}

/** The list did not come: the way out stands alone. */
export const PhoneFailed = {
  ...phone,
  render: () => <Sessoes television={false} failed />,
  play: async () => {
    await button('Ir para o início')
    if (buttons().some((node) => nameOf(node).includes('O que assistir?')))
      throw new Error('Another button beside the way out')
  },
}

export const TV = { ...tv, render: () => <Sessoes television /> }

/** Back from the ones to tell, the remote is on the notice that opened them
 * (#4881). */
export const TVBackToNotice = {
  ...tv,
  render: () => <Sessoes television />,
  play: ({ userEvent }: Play) =>
    onTv(async () => {
      const notice = '2 Sessões para contar'
      await userEvent.click(await button(notice))
      await userEvent.click(await button('Voltar para Sessões'))
      await button(notice)
      const preferred = [...document.querySelectorAll('[data-tv-focus]')]
      if (preferred.length !== 1 || !nameOf(preferred[0]!).startsWith(notice))
        throw new Error('The remote lands on ' + preferred.map(nameOf).join())
    }),
}

/** The last save succeeded, but the list comes back after she leaves (#4881). */
let answer: () => void
export const TVLastTold = {
  ...tv,
  render: () => {
    const access = accessOf([ROWS[2]!])
    let told = false
    return (
      <Sessoes
        television
        provided={{
          ...access,
          tell: async () => {
            told = true
          },
          sessions: async () => {
            if (!told) return access.sessions()
            await new Promise<void>((resolve) => {
              answer = resolve
            })
            return []
          },
        }}
      />
    )
  },
  play: ({ canvas, userEvent }: Play) =>
    onTv(async () => {
      const notice = '1 Sessão para contar'
      await userEvent.click(await button(notice))
      await userEvent.click(await button('Cais'))
      await userEvent.click(await button('Não vimos nada'))
      await userEvent.click(await button('Gravar e fechar a Sessão'))
      await userEvent.click(await button('Voltar para Sessões'))
      await button(notice)
      answer()
      await canvas.findByText('Nenhuma Sessão ainda.')
      const preferred = [...document.querySelectorAll('[data-tv-focus]')]
      if (
        preferred.length !== 1 ||
        !nameOf(preferred[0]!).includes('O que assistir?')
      )
        throw new Error('The remote lands on ' + preferred.map(nameOf).join())
    }),
}

export const TVMenuOver = {
  ...tv,
  render: () => <Sessoes television />,
  play: menuOver('Sessões'),
}
