import { RequestEditor } from './edit-request'
import { find, press, type Play } from './story-press'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { MEMBERS, storySessions } from './story-sessions'
import type { SessionView } from './session-view'

// Editar o pedido on the phone and the TV (#2980): O que assistir?'s screen,
// filled with the current request of an open Sessão.

export default {
  title: 'Screens/Editar',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const EDITOR = {
  person: 'ana',
  version: 1,
  choices: ['leve'],
  moods: ['leve'],
  presets: ['Noite curta', 'Com as crianças'],
}

const VIEW: SessionView = {
  id: 'sessao',
  date: '2026-11-20',
  request: 'Iara, Teo e Ana · leve',
  revision: '1',
  open: true,
  members: MEMBERS,
  cards: [],
  editor: EDITOR,
}

function Editar({
  television,
  refused,
}: {
  television: boolean
  refused?: string
}) {
  return (
    <ScreenFrame television={television} tab="sessions">
      <RequestEditor
        view={VIEW}
        editor={EDITOR}
        access={storySessions({ refused })}
        tv={television}
        saved={async () => undefined}
      />
    </ScreenFrame>
  )
}

/** It opens as the Sessão was asked: the time no chip says is typed, and
 * Mais ajustes says how many are set. */
async function open({ userEvent }: Play) {
  await press(userEvent)('Editar pedido')
  await find('[role=button]', 'leve, puxando')
  await find('[role=button]', 'tenso, nada de')
  await find('[role=button]', 'Mais ajustes, 3 ajustes')
  if (!document.body.textContent?.includes('Até 2h35'))
    throw new Error('The time is not the one asked')
}

/** Another time, in three taps from the Sessão (#2980): the form closes on
 * the Cartaz once the list is redone. */
async function changeTime({ userEvent }: Play) {
  const click = press(userEvent)
  await click('Editar pedido')
  await click('2h')
  await click('Salvar e refazer')
  for (let i = 0; i < 60; i++) {
    if (!document.body.textContent?.includes('Salvar e refazer')) return
    await new Promise(requestAnimationFrame)
  }
  throw new Error('The form stays open')
}

/** What she changed stays when she goes back to look at the Cartaz. */
async function comeBack({ userEvent }: Play) {
  const click = press(userEvent)
  await click('Editar pedido')
  await click('pra rir')
  await click('Voltar ao Cartaz')
  await click('Editar pedido')
  await find('[role=button]', 'pra rir, puxando')
  await find('[role=button]', 'Descartar edição')
}

/** The rows of Mais ajustes, with the names of what they hold. */
async function openMore({ userEvent }: Play) {
  const click = press(userEvent)
  await click('Editar pedido')
  await click('Mais ajustes, 3 ajustes')
  await find('[role=button]', 'Diretor ou ator, Fernanda Montenegro')
  await find('[role=button]', 'Só o que temos, Netflix')
}

/** Refused for the years: Mais ajustes opens on them, saying why. */
async function refuse({ userEvent }: Play) {
  const click = press(userEvent)
  await click('Editar pedido')
  await click('Salvar e refazer')
  await find('[role=heading]', 'Desde o ano')
  if (!document.body.textContent?.includes('Use anos de quatro dígitos'))
    throw new Error('The refusal is not said on its field')
}

export const Phone = {
  ...phone,
  render: () => <Editar television={false} />,
  play: open,
}

export const PhoneTime = { ...Phone, play: changeTime }

export const PhoneBack = { ...Phone, play: comeBack }

export const PhoneMore = { ...Phone, play: openMore }

export const PhoneRefused = {
  ...phone,
  render: () => <Editar television={false} refused="anos" />,
  play: refuse,
}

export const TV = { ...tv, render: () => <Editar television />, play: open }

export const TVMore = { ...TV, play: openMore }

export const TVRefused = {
  ...tv,
  render: () => <Editar television refused="anos" />,
  play: refuse,
}
