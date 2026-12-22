import type { ReactNode } from 'react'
import { SiteFooter } from '../feed'
import { BrandBar } from '../outside-shell'
import { LinkHeader } from '../session-link'
import { LINK, LINK_KEY, LINK_SESSION } from './guest-samples.fixture'

/** The frame `/participar` gives the guest's pages (`routes/participar.tsx`):
 * the light bar, the column with who she is on the link, and the footer.
 * `picked={false}`: before she says who she is, or with no link at all. */
export function GuestFrame({
  picked = true,
  children,
}: {
  picked?: boolean
  children: ReactNode
}) {
  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip bg-canvas font-ui text-fg">
      <BrandBar column="max-w-page" />
      <main className="mx-auto flex w-full max-w-page flex-col gap-6 px-4 pt-6 pb-10">
        {picked && (
          <LinkHeader
            person={LINK.selected!}
            notYou={`/participar?sessao=${LINK_SESSION}&chave=${LINK_KEY}`}
            cartaz={`/sessoes/${LINK_SESSION}`}
          />
        )}
        {children}
      </main>
      <SiteFooter />
    </div>
  )
}
