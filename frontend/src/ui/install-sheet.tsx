import { ApkLink, useStableApk } from './finder-apk'
import { Button, AppLink } from './ds/button'
import {
  lazy,
  Suspense,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { Icon } from './ds/icons'
import { type InstallPath, useInstallPath } from './page-pending'
import { hasPendingEdits, subscribeEdits } from '#/content/edits'
import { openStorage } from './billboard-marks'
import { importsPath } from '#/content/paths'
import { IMPORT_SOURCES, sourcePath } from '#/content/gallery-search'
import { BRING_TASTE } from './session-actions'
import { FoldRow } from './ds/fold-row'

const COPY = {
  action: 'Instalar o app',
  /** The row in Sobre o Finder (#2945). */
  rowTitle: 'Aplicativo',
  rowHint: 'O Finder na tela de início',
  apk: 'Baixar o Finder para Android',
  apkHint: 'Toque no arquivo baixado para instalar',
  invite: {
    title: 'O Finder na tela de início',
    lead: 'Instalado, ele abre como um app, com um toque, sem a barra do navegador.',
    later: 'Agora não',
  },
} as const
const AppleInstall = lazy(() => import('./apple-install'))
function useInstall(): {
  path: InstallPath
  start: () => void
  sheet: ReactNode
} {
  const path = useInstallPath()
  const [href, setHref] = useState('')
  const start = () => setHref(window.location.href)
  const sheet =
    !href || (path !== 'ios' && path !== 'in-app-ios') ? null : (
      <Suspense fallback={null}>
        <AppleInstall path={path} href={href} onClose={() => setHref('')} />
      </Suspense>
    )
  return { path, start, sheet }
}

const dismissed = 'finder.android.dismissed'

const subscribe = (refresh: () => void) => subscribeEdits(refresh, dismissed)

function blocked() {
  try {
    return hasPendingEdits() || !!openStorage()?.getItem(dismissed)
  } catch {
    return true
  }
}

function AndroidInstall({ migration }: { migration: boolean }) {
  const hidden = useSyncExternalStore(subscribe, blocked, () => true)
  const [later, setLater] = useState(false)
  const { data: ready } = useStableApk()
  if (!ready || later || hidden) return null
  return (
    <aside className="flex flex-wrap items-center gap-sm p-4 text-body-m text-fg">
      {migration && (
        <p>
          Você pode continuar usando esta versão ou instalar o aplicativo para
          Android.
        </p>
      )}
      <ApkLink
        onClick={(event) => {
          if (migration && hasPendingEdits()) event.preventDefault()
        }}
      >
        {COPY.apk}
      </ApkLink>
      <Button
        type="button"
        variant="quiet"
        onClick={() => {
          setLater(true)
          sayLater(dismissed)
        }}
      >
        Agora não
      </Button>
    </aside>
  )
}

const LATER_KEY = 'filmes:instalar-agora-nao'

// Storage can be missing or refuse (a private window): then "Agora não" hides it only until the page reloads.
function saidLater(): boolean {
  try {
    return openStorage()?.getItem(LATER_KEY) != null
  } catch {
    return false
  }
}

function sayLater(key: string) {
  try {
    openStorage()?.setItem(key, '1')
  } catch {
    // A full storage keeps nothing either.
  }
}

/** The card as it shows; `InstallInvite` runs it. */
function InstallInvitePanel({
  onInstall,
  onLater,
}: {
  onInstall: () => void
  onLater: () => void
}) {
  return (
    <aside
      aria-labelledby="instalar-o-app"
      className="flex gap-4 rounded-md border border-line bg-raised p-4 font-ui text-fg"
    >
      <Icon name="install" size={28} className="mt-0.5 shrink-0 text-fg-2" />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div>
          <h2 id="instalar-o-app" className="text-title-s">
            {COPY.invite.title}
          </h2>
          <p className="mt-1 max-w-[60ch] text-body-m text-pretty text-fg-2">
            {COPY.invite.lead}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" onClick={onInstall} variant="secondary">
            {COPY.action}
          </Button>
          <Button type="button" onClick={onLater} variant="quiet">
            {COPY.invite.later}
          </Button>
        </div>
      </div>
    </aside>
  )
}

/** The invite, run against the browser; hidden where it has no use. */
export function InstallInvite() {
  const { path, start, sheet } = useInstall()
  const [later, setLater] = useState(false)
  if (path === 'android' || path === 'migration')
    return <AndroidInstall migration={path === 'migration'} />
  if (path === 'none' || later || saidLater()) return null
  return (
    <>
      <InstallInvitePanel
        onInstall={start}
        onLater={() => {
          sayLater(LATER_KEY)
          setLater(true)
        }}
      />
      {sheet}
    </>
  )
}

// The app in Sobre o Finder (#1302, #2945): the same ways as on Início, always there, also after "Agora não".

const ROW =
  'flex min-h-14 w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left text-fg no-underline transition-[background-color] duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink'

function RowWords({ title, hint }: { title: string; hint: string }) {
  return (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-title-s">{title}</span>
        <span className="mt-0.5 block text-caption text-fg-2">{hint}</span>
      </span>
      <Icon name="install" size={20} className="shrink-0 text-fg-2" />
    </>
  )
}

function RowSection({ children }: { children: ReactNode }) {
  return (
    <section aria-labelledby="aplicativo" className="flex flex-col gap-group">
      <h2 id="aplicativo" className="text-title-m">
        {COPY.rowTitle}
      </h2>
      <div className="overflow-hidden rounded-md border border-line bg-raised">
        {children}
      </div>
    </section>
  )
}

/** The stable APK, once it is there; the installed web app keeps it until
 * her edits are sent. */
function ApkRow({ migration }: { migration: boolean }) {
  const pending = useSyncExternalStore(
    subscribe,
    () => migration && hasPendingEdits(),
    () => true,
  )
  const { data: ready } = useStableApk()
  if (!ready || pending) return null
  return (
    <RowSection>
      <ApkLink className={ROW}>
        <RowWords title={COPY.apk} hint={COPY.apkHint} />
      </ApkLink>
    </RowSection>
  )
}

/** The section, run against the browser; nothing where it has no use. */
export function InstallSection() {
  const { path, start, sheet } = useInstall()
  if (path === 'android' || path === 'migration')
    return <ApkRow migration={path === 'migration'} />
  if (path === 'none') return null
  return (
    <RowSection>
      <button type="button" onClick={start} className={ROW}>
        <RowWords title={COPY.action} hint={COPY.rowHint} />
      </button>
      {sheet}
    </RowSection>
  )
}

// "Traga o seu gosto" (#1512) and "Traga o gosto de <nome>" (#1538): every source the import reads as its own card,
// each opening its row of the Pessoa's import page.

type Whose = {
  /** Her slug. */
  person: string
  name: string
  /** The logged-in Dono's own taste. */
  self: boolean
}

/** The source cards, then the line that points to the rating. */
export function BringTasteSources({
  person,
  self,
  orRate,
}: Omit<Whose, 'name'> & {
  /** The line under the cards. */
  orRate: string
}) {
  const imports = importsPath(person, self)
  const sources = BRING_TASTE.sources(self)
  return (
    <>
      <ul
        aria-label={BRING_TASTE.sourcesLabel}
        className="grid grid-cols-2 gap-xs min-[560px]:grid-cols-3"
      >
        {IMPORT_SOURCES.map((source) => {
          const { name: label, hint } = sources[source]
          return (
            <li key={source} className="flex">
              <AppLink
                href={sourcePath(imports, source)}
                className="flex min-h-14 w-full flex-col justify-center gap-2xs rounded-md border border-line px-md py-sm text-fg no-underline transition-[background-color] duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
              >
                <span className="text-title-s">{label}</span>
                <span className="text-caption text-pretty text-fg-2">
                  {hint}
                </span>
              </AppLink>
            </li>
          )
        })}
      </ul>
      <p className="text-body-m text-pretty text-fg-2">{orRate}</p>
    </>
  )
}

/** Avaliar's head (#1538): while she has no Nota and no import, one line,
 * "Trazer de outro site", that opens on every source (#1596: the seven
 * cards above the grid pushed the first poster a third of the way down);
 * after, one discreet line to the import page. */
export function BringTaste({
  person,
  name,
  self,
  open,
}: Whose & {
  /** No Nota and no import yet. */
  open: boolean
}) {
  if (!open)
    return (
      <p className="text-body-m text-pretty text-fg-2">
        {BRING_TASTE.line(name, self)}{' '}
        <AppLink
          href={importsPath(person, self)}
          className="text-fg underline underline-offset-3"
        >
          {BRING_TASTE.lineLink}
        </AppLink>
      </p>
    )
  return (
    <FoldRow id="trazer-gosto" summary={BRING_TASTE.fold}>
      <p className="text-body-m text-pretty text-fg-2">
        {BRING_TASTE.text(name, self)}
      </p>
      <BringTasteSources
        person={person}
        self={self}
        orRate={BRING_TASTE.orRateBelow(name, self)}
      />
    </FoldRow>
  )
}
