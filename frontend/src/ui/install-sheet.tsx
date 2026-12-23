import { ApkLink, useStableApk } from './finder-apk'
import { AppLink } from './ds/button'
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

// The app in Sobre o Finder (#1302, #2945): the way back to it after the invite (`app-invite.tsx`), always there.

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
    subscribeEdits,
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
