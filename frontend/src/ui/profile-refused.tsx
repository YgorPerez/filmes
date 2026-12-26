import { useRouteContext } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { onProfileRefused } from '@filmes/finder/web-profile'
import {
  BORROWED_PROFILE,
  CHILD_LIMIT,
  CHOOSE_PROFILE,
  OTHER_PROFILE,
} from '#/content/required'
import { buttonClass } from './ds/button-class'
import { Page } from './lost-page'

// What the profile in use does not open (#3677): the page in its place, and the line over the page for what she did
// there. In the entry, with the error of every page.

const reload = () => window.location.reload()

function Reload() {
  return (
    <button
      type="button"
      onClick={reload}
      className={buttonClass({ variant: 'secondary' })}
    >
      Recarregar a página
    </button>
  )
}

const Home = () => (
  <a href="/" className={buttonClass({ variant: 'secondary' })}>
    Ir para o início
  </a>
)

/** The page the server refused, `reason` why. */
export function RefusedPage({
  reason,
  name,
}: {
  reason: string
  name?: string
}) {
  if (reason === BORROWED_PROFILE)
    return (
      <Page
        title="Esta página pede o login próprio"
        lead={`Você está no perfil de ${name ?? 'outra pessoa'}. Só quem entra com a própria conta Google abre esta página.`}
      >
        <Home />
      </Page>
    )
  if (reason === CHILD_LIMIT)
    return (
      <Page
        title="Acima da classificação deste perfil"
        lead={`O perfil de ${name ?? 'uma criança'} só mostra o que a idade permite.`}
      >
        <Home />
      </Page>
    )
  if (reason === OTHER_PROFILE)
    return (
      <Page
        title="Outro perfil está aberto"
        lead="Este navegador trocou de perfil depois que esta página abriu."
      >
        <Reload />
      </Page>
    )
  return (
    <Page
      title="Este perfil fechou"
      lead="Para abrir um perfil de novo, saia e entre com a sua conta."
    >
      <form method="post" action="/auth/logout">
        <button type="submit" className={buttonClass({ variant: 'secondary' })}>
          Sair
        </button>
      </form>
    </Page>
  )
}

export function RefusedRoute({ reason }: { reason: string }) {
  // The root itself may be what did not open: it has no owner then.
  const { owner } = useRouteContext({ strict: false })
  return <RefusedPage reason={reason} name={owner?.name} />
}

const LINES: Readonly<Record<string, string>> = {
  [BORROWED_PROFILE]:
    'Só quem entra com a própria conta Google muda isto. Nada foi gravado.',
  [OTHER_PROFILE]:
    'Outro perfil foi aberto neste navegador. Nada foi gravado aqui.',
  [CHILD_LIMIT]: 'Este título está acima da classificação deste perfil.',
  [CHOOSE_PROFILE]: 'Este perfil fechou. Nada foi gravado aqui.',
}

/** The page still shows whose profile is open: the line goes by itself. */
const PASSING = [BORROWED_PROFILE, CHILD_LIMIT]

/** The line over the page. */
export function RefusedLine({ reason }: { reason: string }) {
  const line = LINES[reason]
  return (
    line && (
      <div
        role="alert"
        className="fixed inset-x-0 top-0 z-50 flex flex-wrap items-center justify-center gap-3 border-b border-line bg-raised p-4 text-center text-body-m text-fg"
      >
        <p>{line}</p>
        {!PASSING.includes(reason) && <Reload />}
      </div>
    )
  )
}

/** Says each refusal of what the page asked: for a moment, or until she
 * reloads a page that no longer shows whose profile is open. */
export function ProfileRefusals() {
  const [refused, setRefused] = useState({ reason: '', times: 0 })
  useEffect(
    () =>
      onProfileRefused((reason) =>
        setRefused(({ times }) => ({ reason, times: times + 1 })),
      ),
    [],
  )
  const { reason, times } = refused
  useEffect(() => {
    if (!PASSING.includes(reason)) return
    const timer = window.setTimeout(
      () => setRefused({ reason: '', times: 0 }),
      8000,
    )
    return () => window.clearTimeout(timer)
  }, [reason, times])
  if (!reason) return null
  // Over the top layer when a dialog is open.
  const dialog = [...document.querySelectorAll('dialog[open]')].at(-1)
  const line = <RefusedLine key={times} reason={reason} />
  return dialog ? createPortal(line, dialog) : line
}
