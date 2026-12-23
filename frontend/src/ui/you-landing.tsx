import { forgetLinks } from '@filmes/finder/kept-links'
import { browserStorage } from '@filmes/finder/settings'
import { Button } from './ds/button'
import { useRouter } from '@tanstack/react-router'
import { useLayoutEffect } from 'react'
import { Avatar } from './ds/avatar'
import { Updates } from './updates'
import { InstallRow } from './install-sheet'
import { HISTORY_PATH, BLOCKED_PATH } from '#/content/person-action'
import {
  AUDIO_PROFILE_PATH,
  followerViewPath,
  ACCOUNT_PAGE,
  MY_DATA_PAGE,
  CREDITS_PATH,
} from '#/content/paths'
import { PRIVACY_PATH, TERMS_PATH } from '#/content/terms'
import { TAB_LANDINGS } from './dates'
import { Icon } from './ds/icons'
import { LinkList, LinkRow } from './ds/fold-row'
import { Landing } from './landing'

// Você's landing (#1419), apart from `feed.tsx` so Amigos' Feed does not
// carry it (#1976).

const { friends, you } = TAB_LANDINGS

const perfil = (handle: string) => `/u/${encodeURIComponent(handle)}`

/** "Amigos e privacidade": her follows, how a follower sees her, the
 * Pessoas and Bloqueados, folded under her Perfil (#1976). */
function FriendsPrivacy({
  handle,
  visibility,
}: {
  handle: string
  visibility: boolean | null
}) {
  const profile = perfil(handle)
  const items = [
    { href: `${profile}/seguindo`, label: friends.following },
    { href: `${profile}/seguidores`, label: friends.followers },
    ...(visibility
      ? [{ href: followerViewPath(handle), label: friends.asFollower }]
      : []),
    { href: '/pessoas', label: friends.people },
    { href: BLOCKED_PATH, label: friends.blocked },
  ]
  return (
    <li className="border-t border-line">
      <details className="group">
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-2.5 text-fg transition-[background-color] duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">
            <span className="block text-title-s">{friends.privacy.label}</span>
            <span className="mt-0.5 block text-caption text-fg-2">
              {friends.privacy.hint}
            </span>
          </span>
          <Icon
            name="chevronDown"
            size={20}
            className="shrink-0 text-fg-2 transition-[rotate] duration-(--duration-state) group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        {!visibility && (
          <p className="px-4 py-2 text-body-m text-fg-2">
            {visibility === false
              ? 'Seu Perfil está fechado.'
              : 'Você não tem um Perfil público.'}
          </p>
        )}
        <ul className="pl-4">
          {items.map((item) => (
            <li key={item.href} className="border-t border-line">
              <LinkRow item={item} />
            </li>
          ))}
        </ul>
      </details>
    </li>
  )
}

/** Her record: Histórico, Listas, Estatísticas, Perfil, Amigos and Casas.
 * The longest list owns the right column on a desktop, so her settings sit
 * under her taste with no hole between (#1427). */
function RecordLinks({
  handle,
  stats,
  review,
  visibility,
}: {
  handle: string
  stats: string
  review: string | null
  visibility: boolean | null
}) {
  return (
    <div className="min-[900px]:col-start-2 min-[900px]:row-span-2 min-[900px]:row-start-1">
      <LinkList
        title={you.record}
        items={[
          { href: HISTORY_PATH, ...you.history },
          { href: '/listas', ...you.lists },
          { href: stats, ...you.stats },
          ...(review ? [{ href: review, label: 'Retrospectiva' }] : []),
          ...(visibility !== null
            ? [{ href: perfil(handle), ...you.profile }]
            : []),
        ]}
      >
        <FriendsPrivacy handle={handle} visibility={visibility} />
        <li className="border-t border-line">
          <LinkRow item={{ href: '/casas', ...you.households }} />
        </li>
      </LinkList>
    </div>
  )
}

// Back reuses the history entry that opened the shortcut.
let previous: { key: string; handle: string; href: string } | undefined
function useShortcutFocus(handle: string) {
  const router = useRouter()
  // While the next page's code loads, React hides this one, which drops the
  // focus. Back then shows it again without mounting it, and only a layout
  // effect runs again there (#3013).
  useLayoutEffect(() => {
    const key = router.state.location.state.__TSR_key
    if (!key) return
    if (previous && previous.key === key && previous.handle === handle) {
      const href = previous.href
      const link = Array.from(
        document.querySelectorAll<HTMLAnchorElement>('main a'),
      ).find((a) => a.href === href)
      const fold = link?.closest('details')
      if (fold) fold.open = true
      link?.focus()
    }
    const remember = (event: MouseEvent) => {
      const link =
        event.target instanceof Element
          ? event.target.closest<HTMLAnchorElement>('main a')
          : null
      if (link) previous = { key, handle, href: link.href }
    }
    document.addEventListener('click', remember, true)
    return () => document.removeEventListener('click', remember, true)
  }, [handle, router])
}

/** Você, the one menu of her own places (#1419): her name and e-mail,
 * her taste (one door, Meu gosto, which holds Notas and Importar, #1456),
 * her record, her account and devices (with "Instalar o app"
 * on a phone's browser, #1302), Operações for an admin, the sources'
 * credits (#1537), Sair, and last, quiet, the version (#2834). Each
 * place once (#1230): what lives in Meu gosto (Programas, Como o app
 * escolhe, Importar, the queue, the Trakt) is reached from there, and
 * Meu gosto has no row of Você's (its Diário, Estatísticas, Dados and
 * Conta are here only). */
export function YouLanding({
  avatar,
  visibility,
  review,
  name,
  email,
  handle,
  stats,
  admin,
  pushFailing,
}: {
  avatar: string | undefined
  visibility: boolean | null
  review: string | null
  name: string
  email: string
  /** Her Perfil's handle (her slug). */
  handle: string
  /** Her Estatísticas' address. */
  stats: string
  admin: boolean
  /** The push keeps failing: Operações says so, for an admin. */
  pushFailing: boolean
}) {
  useShortcutFocus(handle)
  return (
    <Landing
      title={name}
      avatar={
        <Avatar
          medium
          person={{
            name,
            color: 1,
            initial: name.slice(0, 1).toUpperCase(),
            ...(avatar && { id: avatar }),
          }}
        />
      }
      lead={
        <>
          <span className="sr-only">{you.signedInAs} </span>
          {email}
        </>
      }
    >
      <LinkList
        title={you.taste}
        items={[{ href: '/meu-gosto', ...you.myTaste }]}
      />
      <RecordLinks
        handle={handle}
        stats={stats}
        review={review}
        visibility={visibility}
      />
      <div className="flex flex-col gap-6">
        <LinkList
          title={you.settings}
          items={settingsLinks(admin, pushFailing)}
        >
          <InstallRow />
        </LinkList>
        <Logout />
        <Updates />
      </div>
    </Landing>
  )
}

/** Her account and devices, Operações for an admin, and last the privacy
 * policy, the terms (#2532) and the sources' credits (#1537). */
const settingsLinks = (admin: boolean, pushFailing: boolean) => [
  { href: AUDIO_PROFILE_PATH, ...you.playback },
  { href: MY_DATA_PAGE, ...you.data },
  { href: `${ACCOUNT_PAGE}#avisos`, ...you.notifications },
  { href: ACCOUNT_PAGE, ...you.account },
  ...(admin
    ? [
        {
          href: '/operacoes',
          ...you.operations,
          aside: pushFailing ? you.pushFailing : undefined,
        },
      ]
    : []),
  { href: PRIVACY_PATH, ...you.privacy },
  { href: TERMS_PATH, ...you.terms },
  { href: CREDITS_PATH, ...you.credits },
]

function Logout() {
  return (
    <form
      method="post"
      action="/auth/logout"
      onSubmit={() => forgetLinks(browserStorage())}
    >
      <Button type="submit" variant="secondary" className="w-full">
        {you.logout}
      </Button>
    </form>
  )
}
