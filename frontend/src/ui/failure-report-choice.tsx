import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import type { FailureReportChoice, PushStatus } from '@filmes/engine'
import { SETTINGS } from '@filmes/finder/settings'
import { saveFailureReportChoice } from '#/content/failure-reports'
import { ownerQuery, type ownerView } from '#/content/owner'
import { ACCOUNT_PAGE } from '#/content/paths'
import { PRIVACY_PATH } from '#/content/terms'
import { AppLink, Button } from './ds/button'
import { Icon } from './ds/icons'
import { Alert } from './ds/notice'
import { FRAME } from './ds/page-title'
import { Panel } from './ds/panel'
import { Switch } from './shadcn/switch'

// What a Conta sees of the Relatórios de falha (#2925): the strip under the tabs, once, for a Conta of before the
// policy that announced them, and the switch on Conta. The strip counts as seen when it is on the screen of a page
// in front, not when it was sent; no automatic report leaves before that. It stays until she closes it or goes to
// the switch.

const SWITCH_SPOT = 'relatorios'
const LINK = 'text-brand-ink underline underline-offset-3'

/** Says once that the strip was on the screen. */
function useShown(state: 'new' | 'shown') {
  const strip = useRef<HTMLElement>(null)
  useEffect(() => {
    const element = strip.current
    if (state !== 'new' || !element) return
    // A tab behind draws no frame, so it sees nothing cross.
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      seen.disconnect()
      void saveFailureReportChoice({ data: { notice: 'shown' } }).catch(
        () => undefined,
      )
    })
    seen.observe(element)
    return () => seen.disconnect()
  }, [state])
  return strip
}

export function FailureNoticeStrip({
  state,
  frame,
}: {
  state: 'new' | 'shown'
  /** The page's column. */
  frame: string
}) {
  const strip = useShown(state)
  const [closed, setClosed] = useState(false)
  const queryClient = useQueryClient()
  if (closed) return null
  const close = () => {
    setClosed(true)
    // The next page takes the Dono from here, before the server answers.
    queryClient.setQueryData<ReturnType<typeof ownerView>>(
      ownerQuery.queryKey,
      (owner) => owner && { ...owner, failureNotice: undefined },
    )
    void saveFailureReportChoice({ data: { notice: 'closed' } }).catch(
      () => undefined,
    )
  }
  return (
    <section
      ref={strip}
      aria-label="Mudança na Política de privacidade"
      className="border-b border-line bg-sunken font-ui text-fg"
    >
      <div
        className={`mx-auto flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-body-m ${frame}`}
      >
        <p className="min-w-0 flex-[1_1_18rem] text-pretty">
          A{' '}
          <AppLink href={PRIVACY_PATH} className={LINK}>
            Política de privacidade
          </AppLink>{' '}
          mudou: quando algo falha, o Finder manda um relatório para a gente
          consertar, com o título e o arquivo que você via.
        </p>
        <div className="flex items-center gap-4">
          <AppLink
            href={`${ACCOUNT_PAGE}#${SWITCH_SPOT}`}
            onClick={close}
            className={`inline-flex min-h-11 items-center font-semibold ${LINK}`}
          >
            {SETTINGS.reports.see}
          </AppLink>
          <Button variant="secondary" onClick={close}>
            {SETTINGS.reports.seen}
          </Button>
        </div>
      </div>
    </section>
  )
}

/** The switch, on Conta; `initial` is null when the engine could not say
 * how it stands. */
export function FailureReportSwitch({
  initial,
}: {
  initial: FailureReportChoice | null
}) {
  const [on, setOn] = useState(initial?.automatic)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const change = (automatic: boolean) => {
    setBusy(true)
    setFailed(false)
    saveFailureReportChoice({ data: { automatic } })
      .then(
        () => setOn(automatic),
        () => setFailed(true),
      )
      .finally(() => setBusy(false))
  }
  return (
    <Panel
      id={SWITCH_SPOT}
      title={SETTINGS.reports.title}
      lead={SETTINGS.reports.lead}
    >
      {on === undefined ? (
        <Alert>Não deu para ler esta escolha agora. Recarregue a página.</Alert>
      ) : (
        <div className="flex items-center gap-3">
          <Switch
            aria-label={SETTINGS.reports.switch}
            checked={on}
            disabled={busy}
            onCheckedChange={change}
          />
          <p role="status" className="text-body-m text-fg-2">
            {on ? SETTINGS.reports.on : SETTINGS.reports.off}
          </p>
        </div>
      )}
      {failed && <Alert>{SETTINGS.reports.failed}</Alert>}
      <AppLink href={PRIVACY_PATH} className={`self-start ${LINK}`}>
        {SETTINGS.reports.more}
      </AppLink>
    </Panel>
  )
}

// The shell's other strip is here for the two to be one small file.

const PUSH_BANNER = {
  text: (pending: number, failures: number) =>
    `O envio dos dados falhou ${failures} vezes seguidas. ${pending === 1 ? '1 commit' : `${pending} commits`} na fila.`,
  link: 'Ver Operações',
}

/** The strip over the page while pushes keep failing (`alert`, after
 * three in a row), for an admin: the sunken tone, the alert mark and the
 * way to Operações. */
export function PushStrip({ status }: { status: PushStatus }) {
  return (
    <div className="border-b border-line bg-sunken font-ui text-fg">
      <p
        role="alert"
        className={`mx-auto flex items-start gap-2 px-gutter py-3 text-body-m ${FRAME}`}
      >
        <Icon name="alert" size={20} className="mt-px shrink-0" />
        <span>
          {PUSH_BANNER.text(status.pending, status.failures)}{' '}
          <AppLink
            href="/operacoes#envio"
            className="font-semibold text-brand-ink underline underline-offset-3"
          >
            {PUSH_BANNER.link}
          </AppLink>
        </span>
      </p>
    </div>
  )
}
