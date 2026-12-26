import type { PushStatus } from '@filmes/engine'
import { SHELL } from './came-from'
import { AppLink } from './ds/button'
import { Icon } from './ds/icons'
import { FRAME } from './ds/page-title'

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
          {SHELL.pushBanner(status.pending, status.failures)}{' '}
          <AppLink
            href="/operacoes#envio"
            className="font-semibold text-brand-ink underline underline-offset-3"
          >
            {SHELL.pushBannerLink}
          </AppLink>
        </span>
      </p>
    </div>
  )
}
