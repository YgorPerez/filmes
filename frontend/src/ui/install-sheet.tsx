import { AppLink } from '#/ui/app-link'
import { useState, type ReactNode } from 'react'
import { buttonClass } from './ds/button-class'
import { Icon, type IconName } from './ds/icons'
import { Sheet } from './ds/sheet'
import { browserIntent, type InstallPath, type StepsPath } from './install-app'
import { INSTALL_APP as COPY } from './install-app.copy'
import { promptInstall, useInstallPath } from './install-prompt'

// The sheet of "Instalar o app" (#1302, map #1209): the steps of each
// phone, each with a small drawing of what she taps (the Safari's
// Compartilhar, the row of the menu, the confirming button), and, inside
// another app's browser, the way out to the real one first: a link that
// opens the page there on Android, the copied link on the iPhone. Android
// with the browser's prompt never opens it: the button opens the prompt.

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
  'android-menu': [
    { key: 'androidMenu', picture: 'bar', icon: 'menuVertical' },
    { key: 'androidInstall', picture: 'row', icon: 'install' },
    { key: 'confirmAndroid', picture: 'button' },
  ],
  'in-app-android': [
    { key: 'inAppMenu', picture: 'bar', icon: 'menuVertical' },
    { key: 'inAppOpen', picture: 'row' },
  ],
  'in-app-ios': [
    { key: 'inAppMenu', picture: 'bar', icon: 'more' },
    { key: 'inAppOpen', picture: 'row' },
  ],
}

const LEADS: Record<StepsPath, string> = {
  ios: COPY.sheet.ios,
  'android-menu': COPY.sheet.androidMenu,
  'in-app-android': COPY.sheet.inApp,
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

/** The way out of another app's browser, before the steps. */
function OpenInBrowser({ path, href }: { path: StepsPath; href: string }) {
  if (path === 'in-app-android')
    return (
      <AppLink
        href={browserIntent(href)}
        className={buttonClass({ variant: 'primary', size: 'lg' })}
      >
        {COPY.openInBrowser}
      </AppLink>
    )
  if (path === 'in-app-ios') return <CopyLink href={href} />
  return null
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
      <OpenInBrowser path={path} href={href} />
      <StepList steps={STEPS[path]} />
    </div>
  )
}

/** The sheet with the steps of a path. */
export function InstallSheet({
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
export function useInstall(): {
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
    path === 'none' || path === 'prompt' ? null : (
      <InstallSheet
        path={path}
        href={href}
        open={open}
        onClose={() => setOpen(false)}
      />
    )
  return { path, start, sheet }
}
