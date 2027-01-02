import { PendingEdits } from './pending-edits'
import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import type { PushStatus } from '@filmes/engine'
import { useLocation, useRouteContext } from '@tanstack/react-router'
import { TabBar } from './ds/tab-bar'
import type { MenuFace } from './ds/profile-menu-props'
import { viewersOf } from './site-menu'
import { SiteProfileMenu } from './site-profile-menu'
import { useProfileFollow } from './profile-follow'
import { FRAME } from './ds/page-title'
import {
  OutsideShell,
  SkipLink,
  SkipTarget,
  VisitorNotFound,
} from './outside-shell'
import { InShell, waitingShell } from './waiting-shell'
import { ReportProblem } from './report-button'
import { TAB_HREFS, tabOf } from './came-from'
import { useCameFrom } from './came-from'
import { reportFailure } from '@filmes/finder/failure-report'

// The signed-in shell uses the same destinations on wide and narrow screens,
// fixed at the bottom on the phone and a bar at the top from 900px, with the Finder mark beside them. Her face
// (`site-profile-menu.tsx`, #3678) ends that bar; on a phone it is the icon of Você, whose page changes profile, and there is no header (#3685). There is no other menu: every screen is under one tab (`tab-of.ts`), at most two taps from it, and the tab's landing lists what lives
// there; the Dono's name, Sair and Operações are under Você. A screen with its own action bar (the Cartaz's Enviar,
// Contar, Dar notas, the Galeria's, Nova Sessão), marked `data-action-bar`, hides the bottom tabs on the phone while
// the bar is on the page: one fixed bar at the bottom, never two. An admin also sees, over the page, the strip of a
// push that keeps failing. No footer under the page: the sources' credits are a row of Você (#1537). The screens
// inside keep their own look until their tickets (#991–#994) move them.

// Once per Conta: every other page goes without it (`perf-budget.e2e.ts`).
const FailureNoticeStrip = lazy(async () => ({
  default: (await import('./failure-report-choice')).FailureNoticeStrip,
}))

// Only an admin's page has it, while pushes fail.
const PushStrip = lazy(async () => ({
  default: (await import('./failure-report-choice')).PushStrip,
}))

/** The 404's words load with a 404 alone. */
export const NotFound = lazy(async () => ({
  default: (await import('./not-found')).NotFound,
}))

/** Reports each request of this page that the server says failed (#2929), the
 * page's own too: most answers hide it behind what the page shows. One heard
 * twice is sent once (`web-failure-report.ts`). */
function useFailedRequests() {
  useEffect(() => {
    if (!('PerformanceObserver' in window)) return
    const requests = new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        // A report that failed is no failure to report.
        for (const { name, description } of (entry as PerformanceResourceTiming)
          .serverTiming ?? [])
          if (name === 'failure' && !entry.name.includes('/api/falhas'))
            reportFailure({
              operation: 'page',
              code: 'server_error',
              request: description,
            })
    })
    for (const type of ['navigation', 'resource'])
      requests.observe({ type, buffered: true })
    return () => requests.disconnect()
  }, [])
}

/** The room a screen's action bar takes at the bottom of the window, in
 * `--action-bar-room` on the page, so what is scrolled into view or
 * focused stops above it (`scroll-padding-bottom`, `base.css`). The bar
 * comes and goes with the screen (the Galeria's only while a film is
 * open), so the page is watched for it. */
function useActionBarRoom() {
  useEffect(() => {
    const root = document.documentElement
    let bar: Element | null = null
    let room = ''
    function measure() {
      const found = document.querySelector('[data-action-bar]')
      if (found !== bar) {
        if (bar) sizes.unobserve(bar)
        bar = found
        if (bar) sizes.observe(bar)
      }
      const next = bar
        ? `${Math.ceil(bar.getBoundingClientRect().height)}px`
        : ''
      if (next === room) return
      room = next
      if (next) root.style.setProperty('--action-bar-room', next)
      else root.style.removeProperty('--action-bar-room')
    }
    const sizes = new ResizeObserver(measure)
    const changes = new MutationObserver(measure)
    changes.observe(document.body, { childList: true, subtree: true })
    measure()
    return () => {
      changes.disconnect()
      sizes.disconnect()
      root.style.removeProperty('--action-bar-room')
    }
  }, [])
}

/** The Dono logged in: her name, her slug (her own pages are Você's) and
 * the e-mail she entered with, which Você shows her alone: none in a profile
 * someone else opened (#3677). */
export type ShellOwner = {
  name: string
  person: string
  admin: boolean
  email?: string | undefined
  borrowed?: boolean | undefined
  /** On a Casa's browser (#3679): the Casa's own page of who watches. */
  casa?: string | undefined
  /** There too: the group that watches. */
  group?: readonly MenuFace[] | undefined
  /** Her Avatar of the gallery. */
  avatar?: string | undefined
  /** The strip about the Relatórios de falha she still has (#2925). */
  failureNotice?: 'new' | 'shown' | undefined
}

/** The tab the bar marks: a landing's own; any other page keeps the tab
 * she came from (the Hoje guide's Importar stays under Hoje, #1039), else
 * the one its address is under (`tab-of.ts`). */
function useShellTab(path: string, self: string) {
  const came = useCameFrom()
  const own = tabOf(path, self)
  if (path === '' || LANDINGS.has(path)) return own
  return came?.tab ?? own
}

const LANDINGS: ReadonlySet<string> = new Set(Object.values(TAB_HREFS))

/** Every Dono page: the tabs (at the top from 900px), the push strip for
 * an admin, the page, and the tabs at the bottom on the phone.
 * `path` is the page's, to mark its tab (`""` marks none). Each page sets
 * its own column inside the frame's. */
export function AppShell({
  owner,
  path,
  alert,
  children,
}: {
  owner: ShellOwner
  path: string
  alert: PushStatus | null
  children: ReactNode
}) {
  useActionBarRoom()
  useFailedRequests()
  useProfileFollow(owner.person, Boolean(owner.casa))
  const tab = useShellTab(path, owner.person)
  return (
    <div className="group/shell flex min-h-dvh flex-col min-[900px]:[--page-top:4rem]">
      <SkipLink />
      <PendingEdits key={owner.person} person={owner.person} />
      <div
        data-tab-bar=""
        className="contents max-[899px]:group-has-[[data-action-bar]]/shell:hidden"
      >
        <TabBar
          current={tab}
          hrefs={TAB_HREFS}
          viewers={viewersOf(owner)}
          end={<SiteProfileMenu owner={owner} />}
        />
      </div>
      {/* On Operações the push's own section says it, first. */}
      {alert && !path.startsWith('/operacoes') && (
        <Suspense fallback={null}>
          <PushStrip status={alert} />
        </Suspense>
      )}
      {owner.failureNotice && (
        <Suspense fallback={null}>
          <FailureNoticeStrip state={owner.failureNotice} frame={FRAME} />
        </Suspense>
      )}
      <div
        data-app-frame=""
        className="flex flex-1 flex-col pb-tab-room min-[900px]:pb-section group-has-[[data-action-bar]]/shell:pb-0"
      >
        <SkipTarget>
          <InShell value>{children}</InShell>
        </SkipTarget>
        <ReportProblem />
      </div>
    </div>
  )
}

/** The shell of a page on its way, for a Dono on her way to one that has it. */
waitingShell.Frame = function WaitingShell({ children }) {
  const { owner } = useRouteContext({ from: '__root__' })
  const { pathname } = useLocation()
  if (!owner || !tabOf(pathname, owner.person)) return children
  return (
    <AppShell owner={owner} path={pathname} alert={null}>
      {children}
    </AppShell>
  )
}

/** The frame of a page anyone opens, for whoever looks: a visitor's bar
 * with "Entrar" (leading to `signIn`, when the login comes back to the
 * page), or a Dono's app shell at `path`, with the admin's push strip. A
 * title's page (#1175) and, through `PublicShell`, the Perfil's. */
export function OpenShell({
  owner,
  path,
  alert = null,
  signIn = true,
  children,
}: {
  owner: ShellOwner | null
  path: string
  alert?: PushStatus | null
  signIn?: string | true
  children: ReactNode
}) {
  if (!owner)
    return (
      // The home's first screen is Entrar itself (#2990).
      <OutsideShell signIn={path !== '/' && signIn} column={FRAME}>
        {children}
      </OutsideShell>
    )
  return (
    <AppShell owner={owner} path={path} alert={alert}>
      {children}
    </AppShell>
  )
}

/** The frame of a public page (the Perfil and its lists, #594, #599) for
 * whoever looks: a visitor's bar with "Entrar", or a Dono's app shell,
 * under Você on her own Perfil and Amigos on anyone else's. */
export function PublicShell({
  owner,
  handle,
  children,
}: {
  owner: ShellOwner | null
  /** The Perfil's handle, `/u/<handle>`. */
  handle: string
  children: ReactNode
}) {
  return (
    <OpenShell owner={owner} path={`/u/${encodeURIComponent(handle)}`}>
      {children}
    </OpenShell>
  )
}

/** A public page's pt-BR 404, in the frame of whoever looks. */
export function PublicNotFound({ owner }: { owner: ShellOwner | null }) {
  if (!owner)
    return (
      <OutsideShell>
        <VisitorNotFound />
      </OutsideShell>
    )
  return (
    <AppShell owner={owner} path="" alert={null}>
      <NotFound />
    </AppShell>
  )
}
