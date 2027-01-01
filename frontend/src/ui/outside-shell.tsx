import { homeLink } from '@filmes/finder/home-link'
import { cx } from './ds/cx'
import { type ReactNode, type ComponentProps } from 'react'
import { AUDIO_PROFILE_PATH, JOIN_PATH } from '#/content/paths'
import { buttonClass } from './ds/button-class'
import { Logo } from './ds/logo'
import { Page } from './lost-page-frame'
import { ReportProblem } from './report-button'
import { SHELL, goesBack } from './came-from'
import { plainClick } from './plain-click'
import { Link, useRouter } from '@tanstack/react-router'

type Props = ComponentProps<'a'> & {
  'data-route'?: boolean | string
  'data-back'?: boolean | string
  'data-reload'?: boolean | string
  /** Its page is not read ahead: a tap opens something else. */
  preload?: false
}

/** A title's card stays pressed until the router has its page, as the ones the
 * browser opens do (`early-press-script.ts`). */
function waitOnCard(link: Element, router: ReturnType<typeof useRouter>) {
  if (!link.querySelector('.title-card')) return
  link.setAttribute('data-going', '')
  const stop = router.subscribe('onResolved', () => {
    stop()
    link.removeAttribute('data-going')
  })
}

/** Use the browser for downloads, external links, and pages that reset their
 * local state on a new query. Standalone pieces also render outside a router. */
export function AppLink({ preload, ...props }: Props) {
  const router = useRouter({ warn: false })
  const { href, onClick, onMouseDown, ...rest } = props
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
  const to = { to: url.pathname, search, hash: url.hash.slice(1) }
  return (
    <Link
      {...rest}
      {...to}
      preload={preload}
      activeProps={{}}
      // Only reopening Reprodução benefited without delaying the first sign (#4814).
      onMouseDown={(event) => {
        onMouseDown?.(event)
        if (
          url.pathname === AUDIO_PROFILE_PATH &&
          preload !== false &&
          plainClick(event)
        )
          // One that fails is read again by the click, which says why.
          void router.preloadRoute(to).catch(() => undefined)
      }}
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
        if (plainClick(event)) waitOnCard(event.currentTarget, router)
      }}
    />
  )
}

// Logged out: no Sessão to have lost, and Entrar is the way in.
const LOST = {
  title: 'Não achamos esta página',
  lead: 'O endereço pode ter mudado, ou veio cortado.',
  /** The guest who came for a Sessão (#1037). */
  joinCode: 'Tenho um código de Sessão',
} as const

/** The 404 of whoever is logged out (#268), in
 * `OutsideShell`: the way in is Entrar, or a Sessão's code for a guest. It
 * never says why the address leads nowhere (a page only an admin opens is a
 * 404 like any other). The signed-in one is
 * `not-found.tsx`, out of the entry. */
export function VisitorNotFound() {
  return (
    <Page title={LOST.title} lead={LOST.lead}>
      <AppLink href="/entrar" className={buttonClass()}>
        {SHELL.signIn}
      </AppLink>
      <AppLink
        href={JOIN_PATH}
        className={buttonClass({ variant: 'secondary' })}
      >
        {LOST.joinCode}
      </AppLink>
    </Page>
  )
}

// "Pular para o conteúdo" (#1060): the first stop of the Tab key on every page, hidden until it has the focus, so the
// keyboard skips the tab bar and lands on the page. The shells (`shell.tsx`, `outside-shell.tsx`) and the offline
// page (`offline-page.tsx`) draw it first and wrap the page in `SkipTarget`. Small on purpose: the entry chunk carries it (docs/agents/frontend.md).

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
  /** The bar's column: the page's 720px, or the signed-in shell's for the
   * screens they share. */
  column?: string
  /** The tab bar is on the page (the Casa's): the end of the page clears it,
   * and the bar at the top stays in sight, with the face in it (#3674). A
   * phone has no bar at the top then, only the tabs of `aside` (#3685). */
  tabs?: boolean
  /** What sits at the bar's right instead of "Entrar": the home's search
   * and profiles. */
  aside?: ReactNode
  /** The profiles in use, on a Casa's browser. */
  watchers?: readonly string[]
  children: ReactNode
}

/** The bar at the top of a page with tabs, from 900px. A phone keeps only what
 * is in it: the tabs (#3685). */
function TabsHeader({
  wide,
  column,
  children,
}: {
  wide: boolean
  column: string
  children: ReactNode
}) {
  return (
    <header
      className={cx(
        'sticky top-0 z-10 flex h-16 items-center font-ui text-fg max-[899px]:contents',
        wide ? 'bg-canvas' : 'border-b border-line bg-raised',
      )}
    >
      <div
        className={cx(
          'flex w-full items-center justify-between max-[899px]:contents',
          wide ? 'px-gutter-wide' : cx('mx-auto px-gutter', column),
        )}
      >
        <div className="max-[899px]:hidden">
          <Brand />
        </div>
        {children}
      </div>
    </header>
  )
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
  column = 'max-w-page',
  tabs = false,
  aside,
  watchers,
  children,
}: OutsideShellProps) {
  return (
    <div
      data-theme={dark ? 'dark' : palette}
      className={cx(
        'flex min-h-dvh flex-col has-[[data-action-bar]]:pb-0',
        tabs
          ? 'group/shell pb-tab-room min-[900px]:pb-section min-[900px]:[--page-top:4rem]'
          : 'pb-section',
        (dark || palette) && 'bg-canvas font-ui text-fg',
        (dark || palette === 'dark') && 'scheme-dark',
        palette === 'light' && 'scheme-light',
      )}
    >
      <SkipLink />
      {tabs ? (
        <TabsHeader wide={wide} column={column}>
          {aside}
        </TabsHeader>
      ) : (
        <header className="border-b border-line bg-raised font-ui text-fg">
          <div
            className={cx(
              'mx-auto flex min-h-14 items-center justify-between px-gutter',
              column,
            )}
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
      )}
      <SkipTarget>{children}</SkipTarget>
      <ReportProblem watchers={watchers} />
    </div>
  )
}
