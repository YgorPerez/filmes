import { homeLink } from '@filmes/finder/home-link'
import { cx } from './ds/cx'
import type { ReactNode, ComponentProps } from 'react'
import { JOIN_PATH } from '#/content/paths'
import { buttonClass } from './ds/button-class'
import { Logo } from './ds/logo'
import { SHELL, goesBack, plainClick } from './came-from'
import { Link, useRouter } from '@tanstack/react-router'

type Props = ComponentProps<'a'> & {
  'data-route'?: boolean | string
  'data-back'?: boolean | string
  'data-reload'?: boolean | string
}

/** Use the browser for downloads, external links, and pages that reset their
 * local state on a new query. Standalone pieces also render outside a router. */
export function AppLink(props: Props) {
  const router = useRouter({ warn: false })
  const { href, onClick, ...rest } = props
  if (
    !router ||
    !href?.startsWith('/') ||
    href.startsWith('//') ||
    props.target ||
    props.download !== undefined ||
    props['data-reload'] !== undefined
  )
    return <a {...props} />
  const url = new URL(href, 'https://app.invalid')
  const [, params, route] = router.getMatchedRoutes(url.pathname)
  const search = router.options.parseSearch(url.search)
  if (
    !route?.options.component ||
    params['**'] !== undefined ||
    (url.pathname === router.state.location.pathname && !props['data-route']) ||
    router.options.stringifySearch(search) !== url.search
  )
    return <a {...props} />
  return (
    <Link
      {...rest}
      to={url.pathname}
      search={search}
      hash={url.hash.slice(1)}
      activeProps={{}}
      onClick={(event) => {
        onClick?.(event)
        if (
          props['data-back'] !== undefined &&
          plainClick(event) &&
          goesBack(href)
        ) {
          event.preventDefault()
          router.history.back()
        }
      }}
    />
  )
}

const LOST = {
  home: homeLink.label,
  notFound: {
    title: 'Não achamos esta página',
    lead: 'O endereço pode ter mudado, ou o link veio cortado.',
    home: 'Ir para o início',
    sessions: 'Ver Sessões',
  },
  /** Logged out: no Sessão to have lost, and Entrar is the way in. */
  notFoundAlone: {
    lead: 'O endereço pode ter mudado, ou veio cortado.',
    signIn: 'Entrar',
    /** The guest who came for a Sessão (#1037). */
    joinCode: 'Tenho um código de Sessão',
  },
  sessionNotFound: {
    title: 'Não achamos esta Sessão',
    lead: 'Ela pode ter sido excluída, ou o endereço veio cortado. As outras continuam em Sessões.',
    home: 'Ir para o início',
    sessions: 'Ver todas as Sessões',
  },
  /** A Casa the Dono is not in looks the same as one that does not exist
   * (#485): the page never says which. */
  householdNotFound: {
    title: 'Não achamos esta Casa',
    lead: 'Ela pode ter sido excluída, você pode não estar nela, ou o endereço veio cortado.',
    home: 'Ir para o início',
    sessions: 'Ver as Casas',
  },
  error: {
    title: 'Esta página não abriu',
    lead: 'Algo deu errado do nosso lado, e o erro ficou registrado. Tente de novo, ou volte ao início.',
    retry: 'Tentar de novo',
    home: 'Ir para o início',
  },
} as const

// The pages for an address that leads nowhere (DESIGN.md, Página perdida, #268): a 404 and the error of a page that
// failed to open, in the shop's voice, with the way back. Inside the app shell they are only the page; outside it (no
// Dono, or the guest pages) `OutsideShell` (`outside-shell.tsx`) adds the raised bar with the Finder mark and the footer,
// and the way in is Entrar. Neither says why the address leads nowhere (a page only an admin opens is a 404 like any
// other).

function Page({
  title,
  lead,
  children,
}: {
  title: string
  lead: string
  children: ReactNode
}) {
  return (
    <main className="mx-auto flex w-full max-w-page flex-col gap-6 px-4 py-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-display text-balance font-stretch-condensed">
          {title}
        </h1>
        <p className="max-w-[60ch] text-pretty text-body-m text-fg-2">{lead}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </main>
  )
}

/** The 404: the one orange "Ir para o início", and Ver Sessões for a Dono.
 * A Sessão that does not exist (`what="session"`) says so; a Casa she is
 * not in (`what="household"`) too, with Ver as Casas. Logged out
 * (`owner={false}`), the way in is Entrar, or a Sessão's code for a guest
 * (#1037), and the lead names no Sessão. */
export function NotFound({
  owner = true,
  what = 'page',
}: {
  owner?: boolean
  what?: 'page' | 'session' | 'household'
}) {
  if (!owner)
    return (
      <Page title={LOST.notFound.title} lead={LOST.notFoundAlone.lead}>
        <AppLink href="/entrar" className={buttonClass()}>
          {LOST.notFoundAlone.signIn}
        </AppLink>
        <AppLink
          href={JOIN_PATH}
          className={buttonClass({ variant: 'secondary' })}
        >
          {LOST.notFoundAlone.joinCode}
        </AppLink>
      </Page>
    )
  const copy = {
    page: LOST.notFound,
    session: LOST.sessionNotFound,
    household: LOST.householdNotFound,
  }[what]
  return (
    <Page title={copy.title} lead={copy.lead}>
      <AppLink href="/" className={buttonClass()}>
        {copy.home}
      </AppLink>
      <AppLink
        href={what === 'household' ? '/casas' : '/sessoes'}
        className={buttonClass({ variant: 'secondary' })}
      >
        {copy.sessions}
      </AppLink>
    </Page>
  )
}

/** A page that failed to open: Tentar de novo loads it again (`onRetry`),
 * and the way home. */
export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  const copy = LOST.error
  return (
    <Page title={copy.title} lead={copy.lead}>
      <button type="button" onClick={onRetry} className={buttonClass()}>
        {copy.retry}
      </button>
      <AppLink href="/" className={buttonClass({ variant: 'secondary' })}>
        {copy.home}
      </AppLink>
    </Page>
  )
}

// "Pular para o conteúdo" (#1060): the first stop of the Tab key on every page, hidden until it has the focus, so the
// keyboard skips the tab bar and lands on the page. The shells (`shell.tsx`, `outside-shell.tsx`) and the offline
// page (`offline-page.tsx`) draw it first and wrap the page in `SkipTarget`. Small on purpose: the entry chunk carries it (AGENTS.md, "Peso do JavaScript").

const TARGET = 'conteudo'

/** The link, out of sight until the keyboard reaches it. */
export function SkipLink() {
  return (
    <a
      href={`#${TARGET}`}
      className="sr-only z-30 rounded-md bg-raised px-4 py-3 font-ui text-control-m text-brand-ink underline underline-offset-3 focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:min-h-11 focus:outline-2 focus:outline-offset-2 focus:outline-brand-ink"
    >
      {SHELL.skip}
    </a>
  )
}

/** Where the link lands: the page, past the bars. It takes the focus from
 * the link, so the next Tab goes on from there. A page marked `data-fill`
 * (`SessionFrame`) takes the window's height left, so its action bar can
 * sit at the foot on a short page (#1532). */
export function SkipTarget({ children }: { children: ReactNode }) {
  return (
    <div
      id={TARGET}
      tabIndex={-1}
      className="outline-none has-[>[data-fill]]:flex has-[>[data-fill]]:flex-1 has-[>[data-fill]]:flex-col min-[900px]:scroll-mt-16"
    >
      {children}
    </div>
  )
}

// The frame of a page with no Dono, apart from the app shell (`shell.tsx`) so `/entrar`, the 404 and the error
// outside the shell do not load the Dono's tabs (#898).

/** The Finder mark, leading home, in the 44px link of the bar: the design
 * system's word mark (#993), as the tab bar writes it from 900px. */
function Brand() {
  return (
    <AppLink
      href={homeLink.href}
      aria-label={SHELL.home}
      className="inline-flex min-h-11 min-w-11 items-center rounded-sm text-fg no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
    >
      <Logo variant="bar" height={24} />
    </AppLink>
  )
}

/** The design system's raised bar, as `OutsideShell` draws it (#1035: the
 * guest flow went from this black bar to the light pages), with the Finder
 * mark as a name, not a link, over a page someone opens without a Conta
 * (`/entrar`, the Session link): there, the start page would only be
 * Entrar again. `column` is the page's width, so the mark sits over its
 * left edge (#921: the guest's page had no name of the site at all). */
export function BrandBar({
  column,
  aside,
}: {
  column: string
  /** At the bar's right. */
  aside?: ReactNode
}) {
  return (
    <header className="border-b border-line bg-raised font-ui">
      <div
        className={`mx-auto flex min-h-14 items-center justify-between gap-4 px-4 text-fg ${column}`}
      >
        <Logo variant="bar" height={24} />
        {aside}
      </div>
    </header>
  )
}

type OutsideShellProps = {
  /** "Entrar" at the bar's right, for a public page a visitor reads
   * (the Perfil, #594); a path is where it leads, when the login comes
   * back to the page (a title's, #1175). */
  signIn?: boolean | string
  /** The Finder's screens (#1949): the room with the lights down, whatever
   * the device prefers, as on the phone and the TV. */
  dark?: boolean
  palette?: 'light' | 'dark'
  /** The Finder's home (#1953): the bar spans the screen, over the hero. */
  wide?: boolean
  /** What sits at the bar's right instead of "Entrar": the home's search
   * and profiles. */
  aside?: ReactNode
  children: ReactNode
}

/** A page with no Dono (the 404 and the error outside the shell,
 * `/creditos` logged out, the public Perfil for a visitor): the design
 * system's raised bar (#993) with the Finder mark leading home, over the page, in
 * the 720px column. No footer: the credits link lives only in Você,
 * `/entrar` and the Session link's pages (#1537). The page carries its own
 * way in, so the bar has no Entrar. */
export function OutsideShell({
  signIn = false,
  dark = false,
  palette,
  wide = false,
  aside,
  children,
}: OutsideShellProps) {
  return (
    <div
      data-theme={dark ? 'dark' : palette}
      className={cx(
        'flex min-h-dvh flex-col',
        (dark || palette) && 'bg-canvas font-ui text-fg',
        (dark || palette === 'dark') && 'scheme-dark',
        palette === 'light' && 'scheme-light',
      )}
    >
      <SkipLink />
      <header
        className={
          wide
            ? 'bg-canvas font-ui text-fg'
            : 'border-b border-line bg-raised font-ui text-fg'
        }
      >
        <div
          className={
            wide
              ? 'flex min-h-16 items-center justify-between px-4 sm:px-8 lg:px-12'
              : 'mx-auto flex min-h-14 max-w-page items-center justify-between px-4'
          }
        >
          <Brand />
          {aside}
          {!aside && signIn && (
            <AppLink
              href={typeof signIn === 'string' ? signIn : '/entrar'}
              className={buttonClass({ variant: 'secondary' })}
            >
              {SHELL.signIn}
            </AppLink>
          )}
        </div>
      </header>
      <SkipTarget>{children}</SkipTarget>
    </div>
  )
}
