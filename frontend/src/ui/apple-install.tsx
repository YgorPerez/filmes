import { Button } from './ds/button'
import { lazy, useState } from 'react'
import { Icon, type IconName } from './ds/icons'
import type { StepsPath } from './page-pending'

/** What to do, in a sentence, over the steps. */
export const STEPS_LEAD: Record<StepsPath, string> = {
  ios: 'No Safari do iPhone ou do iPad, são três toques.',
  'in-app-ios':
    'Dentro do Instagram, do WhatsApp ou do Facebook o celular não instala apps. Abra esta página no navegador e instale de lá.',
}

/** The open sheet, without `ds/sheet.tsx`: that one shares a file with the
 * social screens, which the invite would bring to a phone's first page. */
export const loadInstallSheet = () => import('./ds/sheet-dialog')
export const InstallSheet = lazy(loadInstallSheet)

const COPY = {
  title: 'Instalar o app',
  copyLink: 'Copiar o link',
  copied: 'Link copiado. Cole no Safari e instale de lá.',
} as const

interface Step {
  title: string
  detail: string
  label: string
  picture: 'bar' | 'row' | 'button'
  icon?: IconName
}

const STEPS: Record<StepsPath, readonly Step[]> = {
  ios: [
    {
      title: 'Toque em Compartilhar',
      detail: 'O quadrado com a seta para cima, na barra do Safari.',
      label: 'Compartilhar',
      picture: 'bar',
      icon: 'share',
    },
    {
      title: 'Escolha Adicionar à Tela de Início',
      detail: 'Se não estiver na lista, role para baixo.',
      label: 'Adicionar à Tela de Início',
      picture: 'row',
      icon: 'addToHome',
    },
    {
      title: 'Toque em Adicionar',
      detail: 'O Finder aparece entre os seus apps.',
      label: 'Adicionar',
      picture: 'button',
    },
  ],
  'in-app-ios': [
    {
      title: 'Abra o menu do app',
      detail: 'Os três pontos, no canto de cima ou de baixo da tela.',
      label: 'Menu',
      picture: 'bar',
      icon: 'more',
    },
    {
      title: 'Escolha Abrir no navegador',
      detail: 'Ou Abrir no Safari. Lá, toque de novo em Instalar o app.',
      label: 'Abrir no navegador',
      picture: 'row',
    },
  ],
}

/** The drawing of a step: a strip of the phone with what she taps marked
 * in the brand's ink. Decoration: the step's words say it. */
function stepPicture(step: Step) {
  const label = step.label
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
function stepList(steps: readonly Step[]) {
  return (
    <ol className="flex flex-col gap-5">
      {steps.map((step, index) => (
        <li key={step.title} className="flex gap-3">
          <span
            aria-hidden="true"
            className="grid size-7 shrink-0 place-items-center rounded-full border border-line-strong text-control-s tabular-nums"
          >
            {index + 1}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-title-s">{step.title}</p>
            <p className="mt-0.5 text-body-m text-pretty text-fg-2">
              {step.detail}
            </p>
            {stepPicture(step)}
          </div>
        </li>
      ))}
    </ol>
  )
}

const instructions = {
  ios: stepList(STEPS.ios),
  'in-app-ios': stepList(STEPS['in-app-ios']),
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
      <Button type="button" onClick={copy} variant="secondary" size="lg">
        {COPY.copyLink}
      </Button>
      <p role="status" className="text-body-m text-fg-2">
        {copied ? COPY.copied : ''}
      </p>
    </div>
  )
}

/** The steps, for this sheet and the invite's (`app-invite.tsx`). */
export function AppleSteps({ path, href }: { path: StepsPath; href: string }) {
  return (
    <div className="flex flex-col gap-6">
      {path === 'in-app-ios' && <CopyLink href={href} />}
      {instructions[path]}
    </div>
  )
}

export default function AppleInstall({
  href,
  path,
  onClose,
}: {
  href: string
  path: StepsPath
  onClose: () => void
}) {
  return (
    <InstallSheet
      open={!!href}
      onClose={onClose}
      title={COPY.title}
      description={STEPS_LEAD[path]}
    >
      <AppleSteps path={path} href={href} />
    </InstallSheet>
  )
}
