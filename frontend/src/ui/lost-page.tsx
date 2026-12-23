import { ShadcnButton as Button } from './shadcn/button'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { buttonClass } from './ds/button-class'
import { PAGE_TITLE } from './ds/page-title'

// The frame of a page for an address that leads nowhere (`outside-shell.tsx`'s 404) and the error of a page that
// failed to open, apart from the shells so that the open pages (`open-page.tsx`) draw the error in theirs (#2710).
// Every page loads them and hardly one draws them: not compiled, they are half the size.

const FAILED = {
  title: 'Esta página não abriu',
  lead: 'Algo deu errado do nosso lado, e o erro ficou registrado. Tente de novo, ou volte ao início.',
  retry: 'Tentar de novo',
  home: 'Ir para o início',
} as const

/** A lost page's title, line and ways out. */
export function Page({
  title,
  lead,
  children,
}: {
  title: string
  lead: string
  children: ReactNode
}) {
  'use no memo'
  return (
    <main className="mx-auto flex w-full max-w-page flex-col gap-6 px-4 py-8">
      <div className="flex flex-col gap-1">
        <h1 className={PAGE_TITLE}>{title}</h1>
        <p className="max-w-[60ch] text-pretty text-body-m text-fg-2">{lead}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </main>
  )
}

/** A page that failed to open: Tentar de novo loads it again (`onRetry`),
 * and the way home. */
export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  'use no memo'
  return (
    <Page title={FAILED.title} lead={FAILED.lead}>
      <Button type="button" onClick={onRetry}>
        {FAILED.retry}
      </Button>
      <Link to="/" className={buttonClass({ variant: 'secondary' })}>
        {FAILED.home}
      </Link>
    </Page>
  )
}
