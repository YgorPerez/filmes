import { AppLink } from './ds/button'
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { buttonClass } from './ds/button-class'
import { Icon, type IconName } from './ds/icons'
import { Sheet } from './ds/sheet'
import {
  type InstallPath,
  type StepsPath,
  promptInstall,
  useInstallPath,
} from './page-pending'
import { hasPendingEdits, editEvent } from '#/content/edits'
import { openStorage } from './billboard-marks'
import { importsPath } from '#/content/paths'
import { IMPORT_SOURCES, sourcePath } from '#/content/gallery-search'
import { BRING_TASTE } from './session-actions'
import { FoldRow } from './ds/fold-row'

const COPY = {
  action: 'Instalar o app',
  /** The row in Você, under "Conta e aparelhos". */
  rowHint: 'O Finder na tela de início',
  invite: {
    title: 'O Finder na tela de início',
    lead: 'Instalado, ele abre como um app, com um toque, sem a barra do navegador.',
    later: 'Agora não',
  },
  sheet: {
    title: 'Instalar o app',
    ios: 'No Safari do iPhone ou do iPad, são três toques.',
    inApp:
      'Dentro do Instagram, do WhatsApp ou do Facebook o celular não instala apps. Abra esta página no navegador e instale de lá.',
  },
  /** Each step: what to tap, and where it is. */
  steps: {
    share: {
      title: 'Toque em Compartilhar',
      detail: 'O quadrado com a seta para cima, na barra do Safari.',
      picture: 'Compartilhar',
    },
    addToHome: {
      title: 'Escolha Adicionar à Tela de Início',
      detail: 'Se não estiver na lista, role para baixo.',
      picture: 'Adicionar à Tela de Início',
    },
    confirmIos: {
      title: 'Toque em Adicionar',
      detail: 'O Finder aparece entre os seus apps.',
      picture: 'Adicionar',
    },
    inAppMenu: {
      title: 'Abra o menu do app',
      detail: 'Os três pontos, no canto de cima ou de baixo da tela.',
      picture: 'Menu',
    },
    inAppOpen: {
      title: 'Escolha Abrir no navegador',
      detail: 'Ou Abrir no Safari. Lá, toque de novo em Instalar o app.',
      picture: 'Abrir no navegador',
    },
  },
  copyLink: 'Copiar o link',
  copied: 'Link copiado. Cole no Safari e instale de lá.',
} as const

type StepKey = keyof typeof COPY.steps

/** How a step's drawing shows what she taps: in the browser's bar, as a
 * row of a menu, or as the button of the last question. */
type Picture = 'bar' | 'row' | 'button'

interface Step {
  readonly key: StepKey
  readonly picture: Picture
  readonly icon?: IconName
}

const STEPS: Record<StepsPath, readonly Step[]> = {
  ios: [
    { key: 'share', picture: 'bar', icon: 'share' },
    { key: 'addToHome', picture: 'row', icon: 'addToHome' },
    { key: 'confirmIos', picture: 'button' },
  ],
  'in-app-ios': [
    { key: 'inAppMenu', picture: 'bar', icon: 'more' },
    { key: 'inAppOpen', picture: 'row' },
  ],
}

const LEADS: Record<StepsPath, string> = {
  ios: COPY.sheet.ios,
  'in-app-ios': COPY.sheet.inApp,
}

/** The drawing of a step: a strip of the phone with what she taps marked
 * in the brand's ink. Decoration: the step's words say it. */
function StepPicture({ step }: { step: Step }) {
  const label = COPY.steps[step.key].picture
  const mark =
    'rounded-sm border-(length:--border-width-stroke) border-brand-ink text-brand-ink'
  return (
    <div
      aria-hidden="true"
      className="mt-2 flex h-12 max-w-[280px] items-center gap-3 rounded-sm border border-line bg-sunken px-3 text-fg-2"
    >
      {step.picture === 'bar' && (
        <>
          <Icon name="back" size={20} />
          <span className="h-2 flex-1 rounded-full bg-line" />
          {step.icon && (
            <span className={`grid size-9 place-items-center ${mark}`}>
              <Icon name={step.icon} size={22} />
            </span>
          )}
        </>
      )}
      {step.picture === 'row' && (
        <span
          className={`flex h-9 flex-1 items-center justify-between gap-2 bg-raised px-3 text-caption ${mark}`}
        >
          <span className="truncate">{label}</span>
          {step.icon && <Icon name={step.icon} size={20} />}
        </span>
      )}
      {step.picture === 'button' && (
        <>
          <span className="h-2 flex-1 rounded-full bg-line" />
          <span className={`px-3 py-1.5 text-caption font-semibold ${mark}`}>
            {label}
          </span>
        </>
      )}
    </div>
  )
}

/** The steps, numbered: what to tap, where it is, and its drawing. */
function StepList({ steps }: { steps: readonly Step[] }) {
  return (
    <ol className="flex flex-col gap-5">
      {steps.map((step, index) => (
        <li key={step.key} className="flex gap-3">
          <span
            aria-hidden="true"
            className="grid size-7 shrink-0 place-items-center rounded-full border border-line-strong text-control-s tabular-nums"
          >
            {index + 1}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-title-s">{COPY.steps[step.key].title}</p>
            <p className="mt-0.5 text-body-m text-pretty text-fg-2">
              {COPY.steps[step.key].detail}
            </p>
            <StepPicture step={step} />
          </div>
        </li>
      ))}
    </ol>
  )
}

/** On the iPhone inside another app: the link copied, to paste in Safari. */
function CopyLink({ href }: { href: string }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    navigator.clipboard?.writeText(href).then(
      () => setCopied(true),
      () => {},
    )
  }
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={copy}
        className={buttonClass({ variant: 'secondary', size: 'lg' })}
      >
        {COPY.copyLink}
      </button>
      <p role="status" className="text-body-m text-fg-2">
        {copied ? COPY.copied : ''}
      </p>
    </div>
  )
}

/** What the sheet holds for a path: the way out first, then the steps. */
function InstallSteps({
  path,
  href,
}: {
  path: StepsPath
  /** This page's address, opened or copied from an in-app browser. */
  href: string
}) {
  return (
    <div className="flex flex-col gap-6">
      {path === 'in-app-ios' && <CopyLink href={href} />}
      <StepList steps={STEPS[path]} />
    </div>
  )
}

/** The sheet with the steps of a path. */
function InstallSheet({
  path,
  href,
  open,
  onClose,
}: {
  path: StepsPath
  href: string
  open: boolean
  onClose: () => void
}) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={COPY.sheet.title}
      description={LEADS[path]}
    >
      <InstallSteps path={path} href={href} />
    </Sheet>
  )
}

/** "Instalar o app" for a piece that offers it: the path of this browser,
 * what a tap does (the browser's prompt, or the sheet) and the sheet. */
function useInstall(): {
  path: InstallPath
  start: () => void
  sheet: ReactNode
} {
  const path = useInstallPath()
  const [open, setOpen] = useState(false)
  // The page's own address, read on the tap: the server has none.
  const [href, setHref] = useState('')
  const start = () => {
    if (path === 'prompt') void promptInstall()
    else {
      setHref(window.location.href)
      setOpen(true)
    }
  }
  const sheet =
    path !== 'ios' && path !== 'in-app-ios' ? null : (
      <InstallSheet
        path={path}
        href={href}
        open={open}
        onClose={() => setOpen(false)}
      />
    )
  return { path, start, sheet }
}

const apk = '/android/estavel/Finder.apk'
const dismissed = 'finder.android.dismissed'

function subscribe(refresh: () => void) {
  window.addEventListener(editEvent, refresh)
  const changed = (event: StorageEvent) => {
    if (
      !event.key ||
      event.key === dismissed ||
      event.key.startsWith('finder.edits.')
    )
      refresh()
  }
  window.addEventListener('storage', changed)
  return () => {
    window.removeEventListener(editEvent, refresh)
    window.removeEventListener('storage', changed)
  }
}

function blocked() {
  try {
    return hasPendingEdits() || !!openStorage()?.getItem(dismissed)
  } catch {
    return true
  }
}

function AndroidInstall({
  migration,
  row = false,
}: {
  migration: boolean
  row?: boolean
}) {
  const hidden = useSyncExternalStore(subscribe, blocked, () => true)
  const [ready, setReady] = useState(false)
  const [later, setLater] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    void fetch(apk, {
      method: 'HEAD',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
    })
      .then((response) =>
        setReady(
          response.status === 200 &&
            response.headers.get('content-type')?.split(';')[0] ===
              'application/vnd.android.package-archive' &&
            Number(response.headers.get('content-length')) > 0,
        ),
      )
      .catch(() => {})
    return () => controller.abort()
  }, [])
  if (!ready || later || ((migration || !row) && hidden)) return null
  const Tag = row ? 'li' : 'aside'
  return (
    <Tag className="flex flex-wrap items-center gap-sm p-4 text-body-m text-fg">
      {migration && (
        <p>
          Você pode continuar usando esta versão ou instalar o aplicativo para
          Android.
        </p>
      )}
      <a
        href={apk}
        download
        className={buttonClass({ variant: 'secondary' })}
        onClick={(event) => {
          if (migration && hasPendingEdits()) event.preventDefault()
        }}
      >
        Baixar o Finder para Android
      </a>
      {(migration || !row) && (
        <button
          type="button"
          className={buttonClass({ variant: 'quiet' })}
          onClick={() => {
            setLater(true)
            try {
              openStorage()?.setItem(dismissed, '1')
            } catch {
              /* Dismiss for this visit. */
            }
          }}
        >
          Agora não
        </button>
      )}
    </Tag>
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

function sayLater() {
  try {
    openStorage()?.setItem(LATER_KEY, '1')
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
          <button
            type="button"
            onClick={onInstall}
            className={buttonClass({ variant: 'secondary' })}
          >
            {COPY.action}
          </button>
          <button
            type="button"
            onClick={onLater}
            className={buttonClass({ variant: 'quiet' })}
          >
            {COPY.invite.later}
          </button>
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
          sayLater()
          setLater(true)
        }}
      />
      {sheet}
    </>
  )
}

// "Instalar o app" in Você (#1302, map #1209), the last row of "Conta e aparelhos": the same browser's prompt or
// steps as the invite on Início, any time. Drawn once the browser has
// said, so the server's page has no row.

/** The row as it shows; `InstallRow` runs it. A `<li>` of the list, with
 * the sheet it opens inside. */
function InstallRowButton({
  onInstall,
  children,
}: {
  onInstall: () => void
  children?: ReactNode
}) {
  return (
    <li className="not-first:border-t not-first:border-line">
      <button
        type="button"
        onClick={onInstall}
        className="flex min-h-14 w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left text-fg transition-[background-color] duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-title-s">{COPY.action}</span>
          <span className="mt-0.5 block text-caption text-fg-2">
            {COPY.rowHint}
          </span>
        </span>
        <Icon name="install" size={20} className="shrink-0 text-fg-2" />
      </button>
      {children}
    </li>
  )
}

/** The row, run against the browser; nothing where it has no use. */
export function InstallRow() {
  const { path, start, sheet } = useInstall()
  if (path === 'android' || path === 'migration')
    return <AndroidInstall migration={path === 'migration'} row />
  if (path === 'none') return null
  return <InstallRowButton onInstall={start}>{sheet}</InstallRowButton>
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
