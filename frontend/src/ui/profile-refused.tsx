import { useRouteContext } from '@tanstack/react-router'
import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  BORROWED_PROFILE,
  CHILD_LIMIT,
  CHOOSE_PROFILE,
  OTHER_PROFILE,
} from '#/content/required'
import { buttonClass } from './ds/button-class'
import { Page } from './lost-page'

// What the profile in use does not open (#3677): the page in its place, and the line over the page for what she did
// there. `profile-refusals.tsx` and `lost-page.tsx` load it when the site refuses something.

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

/** The line over the page, for a moment, or until she reloads a page that no
 * longer shows whose profile is open. A new object `refused` is another one. */
function Line({ refused }: { refused: Refused }) {
  const [seen, setSeen] = useState<Refused>()
  const passes = PASSING.includes(refused.reason)
  useEffect(() => {
    if (!passes) return
    const timer = window.setTimeout(() => setSeen(refused), 8000)
    return () => window.clearTimeout(timer)
  }, [passes, refused])
  if (seen === refused) return null
  // Over the top layer when a dialog is open.
  const dialog = [...document.querySelectorAll('dialog[open]')].at(-1)
  const line = (
    <div
      role="alert"
      className="fixed inset-x-0 top-0 z-50 flex flex-wrap items-center justify-center gap-3 border-b border-line bg-raised p-4 text-center text-body-m text-fg"
    >
      <p>{LINES[refused.reason]}</p>
      {!passes && <Reload />}
    </div>
  )
  return dialog ? createPortal(line, dialog) : line
}

type Refused = { readonly reason: string }

/** The line for what the site refused, or none: a page that does not open says so itself. */
export const refusedLine = (reason: string, method = 'GET'): ReactNode =>
  reason === OTHER_PROFILE || method !== 'GET' ? (
    <Line refused={{ reason }} />
  ) : undefined

/** The page the server refused, in its place. */
export function ProfileRefused({ reason }: Refused) {
  // The root itself may be what did not open: it has no owner then.
  const { owner } = useRouteContext({ strict: false })
  return <RefusedPage reason={reason} name={owner?.name} />
}
