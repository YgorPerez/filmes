import { Updates } from './updates'
import { lazy, Suspense } from 'react'
import { HISTORY_PATH, BLOCKED_PATH } from '#/content/person-action'
import {
  AUDIO_PROFILE_PATH,
  followerViewPath,
  ACCOUNT_PAGE,
  MY_DATA_PAGE,
} from '#/content/paths'
import { TAB_LANDINGS } from './dates'
import { buttonClass } from './ds/button-class'
import { Icon } from './ds/icons'
import { LinkList, LinkRow } from './ds/fold-row'
import { CREDITS_PATH } from './feed'
import { Landing } from './landing'

// Você's landing (#1419), apart from `feed.tsx` so Amigos' Feed does not
// carry it (#1976).

const InstallRow = lazy(async () => ({
  default: (await import('./install-sheet')).InstallRow,
}))

const { friends, you } = TAB_LANDINGS

const perfil = (handle: string) => `/u/${encodeURIComponent(handle)}`

/** "Amigos e privacidade": her follows, how a follower sees her, the
 * Pessoas and Bloqueados, folded under her Perfil (#1976). */
function FriendsPrivacy({ handle }: { handle: string }) {
  const profile = perfil(handle)
  const items = [
    { href: `${profile}/seguindo`, label: friends.following },
    { href: `${profile}/seguidores`, label: friends.followers },
    { href: followerViewPath(handle), label: friends.asFollower },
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
function RecordLinks({ handle, stats }: { handle: string; stats: string }) {
  return (
    <div className="min-[900px]:col-start-2 min-[900px]:row-span-2 min-[900px]:row-start-1">
      <LinkList
        title={you.record}
        items={[
          { href: HISTORY_PATH, ...you.history },
          { href: '/listas', ...you.lists },
          { href: stats, ...you.stats },
          { href: `/u/${encodeURIComponent(handle)}`, ...you.profile },
        ]}
      >
        <FriendsPrivacy handle={handle} />
        <li className="border-t border-line">
          <LinkRow item={{ href: '/casas', ...you.households }} />
        </li>
      </LinkList>
    </div>
  )
}

/** Você, the one menu of her own places (#1419): her name and e-mail,
 * her taste (one door, Meu gosto, which holds Notas and Importar, #1456),
 * her record, her account and devices (with "Instalar o app"
 * on a phone's browser, #1302), Operações for an admin, the sources'
 * credits (#1537), and Sair. Each
 * place once (#1230): what lives in Meu gosto (Programas, Como o app
 * escolhe, Importar, the queue, the Trakt) is reached from there, and
 * Meu gosto has no row of Você's (its Diário, Estatísticas, Dados and
 * Conta are here only). */
export function YouLanding({
  name,
  email,
  handle,
  stats,
  admin,
  pushFailing,
}: {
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
  return (
    <Landing
      title={name}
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
      <RecordLinks handle={handle} stats={stats} />
      <div className="flex flex-col gap-6">
        <LinkList
          title={you.settings}
          items={settingsLinks(admin, pushFailing)}
        >
          <Suspense fallback={null}>
            <InstallRow />
          </Suspense>
        </LinkList>
        <Updates />
        <Logout />
      </div>
    </Landing>
  )
}

/** Her account and devices, Operações for an admin, and the sources'
 * credits, last (#1537). */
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
  { href: CREDITS_PATH, ...you.credits },
]

function Logout() {
  return (
    <form method="post" action="/auth/logout">
      <button
        type="submit"
        className={buttonClass({ variant: 'secondary', className: 'w-full' })}
      >
        {you.logout}
      </button>
    </form>
  )
}
