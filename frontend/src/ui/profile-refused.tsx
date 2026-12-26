import { useRouteContext } from '@tanstack/react-router'
import { lazy, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  BORROWED_PROFILE,
  CHILD_LIMIT,
  CHOOSE_PROFILE,
  OTHER_PROFILE,
} from '#/content/profile-reasons'
import { buttonClass } from './ds/button-class'
import { Page } from './lost-page-frame'
import { useCasaSignIn } from './profile-follow'

// What the profile in use does not open (#3677): the page in its place, and the line over the page for what she did
// there. `profile-refusals.tsx` loads it when the site refuses something.

const ProfilePicker = lazy(() => import('./profile-picker'))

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

/** To the login, from a Casa's browser (#3679), where nobody is signed in. */
const SignIn = ({ href }: { href: string }) => (
  <a href={href} className={buttonClass({ variant: 'primary' })}>
    Entrar
  </a>
)

/** The page the server refused, `reason` why. */
export function RefusedPage({
  reason,
  name,
  signIn,
}: {
  reason: string
  name?: string
  signIn?: string
}) {
  if (reason === BORROWED_PROFILE)
    return (
      <Page
        title="Esta página pede o login próprio"
        lead={`Você está no perfil de ${name ?? 'outra pessoa'}. Só quem entra com a própria conta Google abre esta página.`}
      >
        {signIn && <SignIn href={signIn} />}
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
  return <ProfilePicker />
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

/** Open, it is the top layer: the line goes in it. */
const openDialog = () => [...document.querySelectorAll('dialog[open]')].at(-1)

/** The line over the page, for a moment, or until she reloads a page that no
 * longer shows whose profile is open. A new object `refused` is another one. */
function Line({ refused }: { refused: Refused }) {
  const [seen, setSeen] = useState<Refused>()
  const signIn = useCasaSignIn()
  const passes = PASSING.includes(refused.reason)
  useEffect(() => {
    if (!passes) return
    const timer = window.setTimeout(() => setSeen(refused), 8000)
    return () => window.clearTimeout(timer)
  }, [passes, refused])
  if (seen === refused) return null
  const dialog = openDialog()
  const line = (
    <div
      role="alert"
      className="fixed inset-x-0 top-0 z-50 flex flex-wrap items-center justify-center gap-3 border-b border-line bg-raised p-4 text-center text-body-m text-fg"
    >
      <p>{LINES[refused.reason]}</p>
      {!passes && <Reload />}
      {signIn && refused.reason === BORROWED_PROFILE && (
        <SignIn href={signIn} />
      )}
    </div>
  )
  return dialog ? createPortal(line, dialog) : line
}

type Refused = { readonly reason: string }

function InPlace({ reason }: Refused) {
  // The root itself may be what did not open: it has no owner then.
  const { owner } = useRouteContext({ strict: false })
  const signIn = useCasaSignIn()
  return (
    // `refusedStays` looks for it (`refused-stays.ts`).
    <div id="refused" className="contents">
      <RefusedPage reason={reason} name={owner?.name} signIn={signIn} />
    </div>
  )
}

/** What the site refused, over the page (`line`) or in its place. */
export default function ProfileRefused({
  line,
  reason = '',
}: {
  line?: Refused
  reason?: string
}) {
  return line ? <Line refused={line} /> : <InPlace reason={reason} />
}
