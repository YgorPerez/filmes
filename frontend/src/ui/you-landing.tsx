import { forgetLinks } from '@filmes/finder/kept-links'
import { useQueryClient } from '@tanstack/react-query'
import {
  browserStorage,
  MY_PROFILE_PATH,
  SETTINGS,
} from '@filmes/finder/settings'
import {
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
    if (href)
      Array.from(document.querySelectorAll<HTMLAnchorElement>('main a'))
        .find((a) => a.href === href)
        ?.focus()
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

/** Você, the one menu of her own places (#1419, #2972): her face and name,
 * which open her Perfil, a row for each of her pages, and last Sair; a
 * notice on top while an update waits. What a page holds is reached from it:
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
}) {
  useRowFocus(handle)
  const pages: Partial<Record<YouRow, Omit<LinkListItem, 'label'>>> = {
    taste: { href: MY_TASTE },
    history: { href: HISTORY_PATH },
    lists: { href: '/listas' },
    stats: { href: stats },
    household: { href: '/casas' },
    settings: { href: SETTINGS_BACK.href },
    about: { href: ABOUT_PATH, aside: ABOUT.version(SITE_VERSION) },
  }
  const face = (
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
  return (
    <Landing
      head={
        profile ? (
          <AppLink
            href={`/u/${encodeURIComponent(handle)}`}
            className="flex items-center gap-4 rounded-md pr-4 text-fg no-underline transition-[background-color] duration-(--duration-state) hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-ink"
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
        )
      }
      notice={<WaitingUpdate />}
    >
      {toWatch}
      <LinkList items={linksOf(YOU_ROWS, pages)} />
      {casa ? <CasaDevice href={casa + '&ajustes=aparelho'} /> : <Logout />}
    </Landing>
  )
}

/** Ajustes (#2972): her Avatar and PIN (#2961), how she watches, her notices, her Conta and her data,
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
    profile: { href: MY_PROFILE_PATH },
    playback: { href: AUDIO_PROFILE_PATH },
    ...(!borrowed && {
      notifications: { href: `${ACCOUNT_PAGE}#avisos` },
      account: { href: ACCOUNT_PAGE },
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
      onSubmit={() => {
        forgetLinks(browserStorage())
        client.clear()
      }}
    >
      <Button type="submit" variant="secondary" className="w-full">
        {you.logout}
      </Button>
    </form>
  )
}
