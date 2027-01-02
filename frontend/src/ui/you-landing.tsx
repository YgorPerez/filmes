import { forgetFiles } from '@filmes/finder/forget-links'
import { useQueryClient } from '@tanstack/react-query'
import {
  browserStorage,
  MY_PROFILE_PATH,
  SETTINGS,
} from '@filmes/finder/settings'
import { pageTitle } from '@filmes/finder/profile-menu'
import {
  EDIT_PROFILE,
  SETTINGS_ROWS,
  YOU_ROWS,
  type SettingsRow,
  type YouRow,
} from '@filmes/finder/you-words'
import { AppLink, Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { useRouter } from '@tanstack/react-router'
import { useLayoutEffect, type ReactNode } from 'react'
import { personColors } from '@filmes/engine/person-colors'
import { Avatar } from './ds/avatar'
import { WaitingUpdate } from './updates'
import { ABOUT } from '@filmes/finder/about-words'
import { SITE_VERSION } from '@filmes/finder/release-notes'
import { SERVICES_PATH } from '#/content/connected-services'
import { HISTORY_PATH } from '#/content/history-paths'
import {
  ABOUT_PATH,
  ACCOUNT_PAGE,
  AUDIO_PROFILE_PATH,
  MY_DATA_PAGE,
  MY_TASTE,
} from '#/content/paths'
import { SETTINGS_BACK, YOU_BACK } from './dates'
import { TAB_LANDINGS } from './tab-landings'
import { Icon } from './ds/icons'
import { LinkList, type LinkListItem } from './ds/link-list'
import { PageHeader } from './ds/page-header'
import { BESIDE, LEVEL } from './ds/page-title'
import { cx } from './ds/cx'
import { Landing } from './landing'
import { ProfileMenuPanel } from './ds/profile-menu-panel'
import type { ProfileMenuProps } from './ds/profile-menu-props'
import { ShadcnSkeleton as Skeleton } from './shadcn/skeleton'
import { UntilOpen } from './lost-page'
import { PageShapes } from './page-skeleton'
import { OPENING } from '@filmes/finder/page-shape'

// Você's landing (#1419) and Ajustes under it (#2972), apart from `feed.tsx`
// so Amigos' Feed does not carry them (#1976).

const { you } = TAB_LANDINGS

// Back reuses the history entry that opened the row, on Você and on Ajustes.
const opened = new Map<string, string>()
function useRowFocus(page: string) {
  const router = useRouter()
  // While the next page's code loads, React hides this one, which drops the
  // focus. Back then shows it again without mounting it, and only a layout
  // effect runs again there (#3013).
  useLayoutEffect(() => {
    const entry = router.state.location.state.__TSR_key
    if (!entry) return
    const key = `${page} ${entry}`
    const href = opened.get(key)
    // A hidden one takes no focus: Você has two of some, one per width.
    for (const link of document.querySelectorAll<HTMLAnchorElement>('main a'))
      if (href && link.href === href) link.focus()
    const remember = (event: MouseEvent) => {
      const link =
        event.target instanceof Element
          ? event.target.closest<HTMLAnchorElement>('main a')
          : null
      if (link) opened.set(key, link.href)
    }
    document.addEventListener('click', remember, true)
    return () => document.removeEventListener('click', remember, true)
  }, [page, router])
}

/** The rows the site has a page for, in the order the app shares. */
const linksOf = <Row extends string>(
  rows: readonly { id: Row; label: string }[],
  pages: Partial<Record<Row, Omit<LinkListItem, 'label'>>>,
): LinkListItem[] =>
  rows.flatMap(({ id, label }) => {
    const page = pages[id]
    return page ? [{ ...page, label }] : []
  })

/** Você, the one menu of her own places (#1419, #2972): who watches, a
 * notice while an update waits, a row for each of her pages, and last Sair.
 * On a phone it opens with the faces of the Casa, to change profile (#3685);
 * from 900px, where the bar has them, with hers and her name, which open her
 * Perfil. What a page holds is reached from it:
 * the Retrospectiva from Estatísticas, Importar from Meu gosto, her follows
 * and the Pessoas from Amigos. */
export function YouLanding({
  avatar,
  profile,
  name,
  email,
  handle,
  stats,
  toWatch,
  casa,
  menu,
}: {
  avatar: string | undefined
  /** Whether she has a Perfil: without a Conta there is none to open. */
  profile: boolean
  name: string
  /** None in a profile someone else opened (#3677). */
  email: string | undefined
  /** Her Perfil's handle (her slug). */
  handle: string
  /** Her Estatísticas' address. */
  stats: string
  /** Para ver: the row of its posters (#3683). */
  toWatch: ReactNode
  /** On a Casa's browser (#3679): the Casa's own page of who watches. */
  casa?: string | undefined
  /** The faces she may change to, as in the bar's menu. */
  menu: ProfileMenuProps
}) {
  useRowFocus(handle)
  const perfil = profile ? `/u/${encodeURIComponent(handle)}` : undefined
  return (
    <Landing
      head={
        <YouHead
          avatar={avatar}
          perfil={perfil}
          name={name}
          email={email}
          handle={handle}
          menu={menu}
        />
      }
      notice={<WaitingUpdate />}
    >
      {toWatch}
      <YouRows perfil={perfil} stats={stats} />
      <div className="flex flex-col gap-group">
        {email && (
          <p className="text-body-m wrap-anywhere text-fg-2 min-[900px]:hidden">
            {you.signedInAs} {email}
          </p>
        )}
        {casa ? <CasaDevice href={casa + '&ajustes=aparelho'} /> : <Logout />}
      </div>
    </Landing>
  )
}

/** Você on its way: on a phone, its title, the faces and the rows (#3685).
 * Here, and not in `page-skeleton.tsx`, which every page loads. */
export const YouPending = () => (
  <UntilOpen>
    <div className="max-[899px]:hidden">
      <PageShapes shape="person" />
    </div>
    <main
      aria-busy="true"
      className="flex flex-col gap-group px-gutter pt-4 min-[900px]:hidden"
    >
      <p role="status" className="sr-only">
        {OPENING}
      </p>
      <Skeleton className="h-8 w-2/3" />
      <div className="flex overflow-hidden">
        {['a', 'b', 'c', 'd'].map((face) => (
          <div
            key={face}
            className="flex w-24 shrink-0 flex-col items-center gap-3 py-3"
          >
            <Skeleton shape="full" className="size-14" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        ))}
      </div>
      <Skeleton shape="md" className="h-96" />
    </main>
  </UntilOpen>
)

/** A row for each of her pages. */
function YouRows({
  perfil,
  stats,
}: {
  perfil: string | undefined
  stats: string
}) {
  const pages: Partial<Record<YouRow, Omit<LinkListItem, 'label'>>> = {
    taste: { href: MY_TASTE },
    history: { href: HISTORY_PATH },
    lists: { href: '/listas' },
    stats: { href: stats },
    household: { href: '/casas' },
    settings: { href: SETTINGS_BACK.href },
    // From 900px her face and name open it.
    ...(perfil && { preview: { href: perfil, phone: true } }),
    about: { href: ABOUT_PATH, aside: ABOUT.version(SITE_VERSION) },
  }
  return <LinkList items={linksOf(YOU_ROWS, pages)} />
}

/** The top of Você: on a phone, the faces to change profile; from 900px, hers
 * and her name, which open her Perfil (`perfil`, none without one). */
function YouHead({
  avatar,
  perfil,
  name,
  email,
  handle,
  menu,
}: {
  avatar: string | undefined
  perfil: string | undefined
  name: string
  email: string | undefined
  handle: string
  menu: ProfileMenuProps
}) {
  const face = <OwnFace {...{ avatar, name, email, handle }} />
  return (
    <>
      <div className="flex flex-col items-start gap-6 max-[899px]:hidden">
        {perfil ? (
          <AppLink
            href={perfil}
            className="flex w-full items-center gap-4 rounded-md pr-4 text-fg no-underline transition-[background-color] duration-(--duration-state) hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-ink"
          >
            {face}
            <span className="sr-only">{you.profile}</span>
            <Icon
              name="chevronRight"
              size={20}
              className="shrink-0 text-fg-2"
            />
          </AppLink>
        ) : (
          <div className="flex items-center gap-4">{face}</div>
        )}
        <EditProfile variant="secondary" />
      </div>
      <div className="flex flex-col gap-group min-[900px]:hidden">
        <PageHeader
          title={pageTitle(menu.viewers)}
          aside={<EditProfile variant="quiet" />}
        />
        <ProfileMenuPanel across {...menu} close={() => {}} focus={false} />
      </div>
    </>
  )
}

/** Her face, her name and the e-mail she entered with. */
function OwnFace({
  avatar,
  name,
  email,
  handle,
}: {
  avatar: string | undefined
  name: string
  email: string | undefined
  handle: string
}) {
  return (
    <>
      <Avatar
        medium
        person={{
          name,
          color: personColors([handle]).get(handle) ?? 1,
          initial: name.slice(0, 1).toUpperCase(),
          ...(avatar && { id: avatar }),
        }}
      />
      <div className="min-w-0 flex-1">
        <h1 className="text-display wrap-anywhere font-stretch-condensed min-[900px]:text-display-wide">
          {name}
        </h1>
        {email && (
          <p className="mt-1 text-body-m wrap-anywhere text-fg-2">
            <span className="sr-only">{you.signedInAs} </span>
            {email}
          </p>
        )}
      </div>
    </>
  )
}

/** To the profile of whoever watches: her Avatar, her PIN and the theme. */
const EditProfile = ({ variant }: { variant: 'secondary' | 'quiet' }) => (
  <AppLink href={MY_PROFILE_PATH} className={buttonClass({ variant })}>
    {EDIT_PROFILE.label}
  </AppLink>
)

/** Ajustes (#2972): how she watches, her notices, her Conta and her data,
 * and Operações for an admin, saying so while the push keeps failing. In a
 * profile someone else opened, only what opens there, as on the app. */
export function SettingsLanding({
  handle,
  admin,
  pushFailing,
  borrowed = false,
}: {
  handle: string
  admin: boolean
  pushFailing: boolean
  borrowed?: boolean | undefined
}) {
  useRowFocus(handle)
  const pages: Partial<Record<SettingsRow, Omit<LinkListItem, 'label'>>> = {
    playback: { href: AUDIO_PROFILE_PATH },
    ...(!borrowed && {
      notifications: { href: `${ACCOUNT_PAGE}#avisos` },
      account: { href: ACCOUNT_PAGE },
      services: { href: SERVICES_PATH },
      reports: { href: `${ACCOUNT_PAGE}#relatorios` },
      data: { href: MY_DATA_PAGE },
    }),
    ...(admin && {
      operations: {
        href: '/operacoes',
        aside: pushFailing ? you.pushFailing : undefined,
      },
    }),
  }
  return (
    <main className="bg-canvas font-ui text-fg">
      <div
        className={cx(
          'mx-auto max-w-page px-gutter pt-2 min-[900px]:max-w-wide min-[900px]:pt-6',
          BESIDE,
        )}
      >
        <PageHeader title={you.settings} back={YOU_BACK} />
        <div className={LEVEL}>
          <LinkList items={linksOf(SETTINGS_ROWS, pages)} />
        </div>
      </div>
    </main>
  )
}

/** Nobody is signed in there: leaving is the Casa's, in the settings of this
 * browser. */
const CasaDevice = ({ href }: { href: string }) => (
  <AppLink
    href={href}
    data-reload
    className={buttonClass({ variant: 'secondary', className: 'w-full' })}
  >
    {SETTINGS.device.title}
  </AppLink>
)

function Logout() {
  const client = useQueryClient()
  return (
    <form
      method="post"
      action="/auth/logout"
      onSubmit={async (event) => {
        event.preventDefault()
        const form = event.currentTarget
        await forgetFiles(browserStorage())
        form.submit()
        client.clear()
      }}
    >
      <Button type="submit" variant="secondary" className="w-full">
        {you.logout}
      </Button>
    </form>
  )
}
